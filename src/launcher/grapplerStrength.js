import { Vector3 } from 'three'
import { screwFlightMaterial, screwFlightProfile, screwProfileFaceAngle } from './screwFlightProfile.js'
import { grapplerArmGeometry } from './grapplerArmGeometry.js'
import { grapplerPadMountAt } from './grapplerPadMount.js'
import { GrapplerEstimateError } from './GrapplerEstimateError.js'

export function grapplerMaterial(params) {
  const values = {
    density: params.adaptiveNutArmMaterialDensity.value,
    yieldStrength: params.adaptiveNutArmMaterialYieldStrength.value,
    elasticModulus: params.adaptiveNutArmMaterialElasticModulus.value,
    safetyFactor: params.adaptiveNutArmSafetyFactor.value,
  }
  if (Object.values(values).some(v => !Number.isFinite(v) || v <= 0) || values.safetyFactor < 1) {
    throw new Error('Grappler material properties must be positive and the safety factor at least one.')
  }
  return values
}

// Force on the pad in model axes: rightward, forward, upward.
export function grapplerContactForce(params, { forwardForce, speed, radius, angle = 0, side = 1, row = 0, faceAngleAt }) {
  const p = key => params[key].value
  const omega = 2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond')
  if (![forwardForce, speed, radius, angle].every(Number.isFinite) || speed < 0 || radius <= 0 || omega <= 0) {
    throw new Error('Invalid grappler interface operating point: speed, radius and screw rotation must be physical.')
  }
  const pitch = speed / (omega * radius)
  const root = p('launcherMassDriverScrewShaftOuterRadius'), tip = p('launcherMassDriverScrewThreadRadius')
  const h = Math.min(1e-5, (tip - root) / 100)
  if (!(h > 0) || radius <= root || radius >= tip) throw new Error('The grappler contact radius must lie inside the flight span.')
  const profile = faceAngleAt ? null : screwFlightProfile(root, tip, p('launcherMassDriverScrewThreadThickness'),
    p('launcherMassDriverScrewThreadTaperRatio'), p('launcherMassDriverScrewRevolutionsPerSecond'), screwFlightMaterial(params))
  const face = faceAngleAt ?? (r => screwProfileFaceAngle(profile, r, speed / (omega * tip), forwardForce < 0 ? 1 : -1))
  const radial = -pitch * radius * (face(radius + h) - face(radius - h)) / (2 * h)
  const theta = angle + row
  return new Vector3(side * (pitch * Math.cos(theta) + radial * Math.sin(theta)),
    1, -pitch * Math.sin(theta) + radial * Math.cos(theta)).multiplyScalar(forwardForce)
}

// Keep strength sizing restricted to the requested X-Z plane.
export function grapplerInterfaceForce(params, operatingPoint) {
  return grapplerContactForce(params, operatingPoint).setY(0)
}

// Guided, solid circular steel member: combined normal/shear stress and conservative K=1 Euler buckling.
export function sizeGuidedMember({ length, axialForce, transverseForce, compressionForce = Math.max(0, -axialForce) }, material) {
  if (![length, axialForce, transverseForce, compressionForce].every(Number.isFinite) || length <= 0 || transverseForce < 0 || compressionForce < 0) {
    throw new Error('Invalid guided grappler member load or length.')
  }
  const { yieldStrength, elasticModulus, safetyFactor, density } = material
  if (![yieldStrength, elasticModulus, safetyFactor, density].every(v => Number.isFinite(v) && v > 0) || safetyFactor < 1) {
    throw new Error('Invalid grappler member material.')
  }
  const bendingMoment = transverseForce * length
  const stressAt = radius => {
    const area = Math.PI * radius ** 2
    const normal = Math.abs(axialForce) / area + 4 * bendingMoment / (Math.PI * radius ** 3)
    const shear = 4 * transverseForce / (3 * area)
    return Math.hypot(normal, Math.sqrt(3) * shear)
  }
  const bucklingRadius = (4 * safetyFactor * compressionForce * length ** 2 / (Math.PI ** 3 * elasticModulus)) ** 0.25
  let lo = 0, hi = Math.max(0.001, bucklingRadius)
  while (stressAt(hi) > yieldStrength / safetyFactor) hi *= 2
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (stressAt(mid) > yieldStrength / safetyFactor) lo = mid
    else hi = mid
  }
  const radius = Math.max(hi, bucklingRadius)
  const area = Math.PI * radius ** 2
  return { radius, area, length, axialForce, transverseForce, bendingMoment,
    stress: stressAt(radius), bucklingCapacity: Math.PI ** 3 * elasticModulus * radius ** 4 / (4 * length ** 2),
    mass: density * area * length }
}

function grapplerPadLoads(params, operatingPoint) {
  const contactForce = grapplerContactForce(params, operatingPoint)
  const force = contactForce.clone().setY(0)
  const geometry = grapplerArmGeometry(params, { ...operatingPoint, y: operatingPoint.y ?? 0,
    radius: operatingPoint.padRadius ?? operatingPoint.radius,
    padMount: operatingPoint.padMount ?? grapplerPadMountAt(params, operatingPoint.speed,
      operatingPoint.forwardForce < 0 ? 1 : -1) })
  const member = (from, to, load) => {
    const direction = to.clone().sub(from).normalize()
    const axialForce = load.dot(direction)
    const transverseForce = load.clone().addScaledVector(direction, -axialForce).length()
    return { length: from.distanceTo(to), axialForce, transverseForce }
  }
  // Preliminary guided-arm assumption: equal X-Z vector sharing, not a pin-jointed truss solution.
  const arms = geometry.arms.map(({ base, pivot }) => member(base, pivot, force.clone().multiplyScalar(1 / 3)))
  const post = member(geometry.postEnd, geometry.postStart, force)
  return { force, contactForce, geometry, arms, post }
}

export function estimateGrapplerPad(params, operatingPoint) {
  const material = grapplerMaterial(params)
  const loads = grapplerPadLoads(params, operatingPoint)
  const arms = loads.arms.map(load => sizeGuidedMember(load, material))
  const post = sizeGuidedMember(loads.post, material)
  const radius = params.adaptiveNutGrapplerBallJointRadius.value
  const pivotMass = 3 * material.density * 4 / 3 * Math.PI * radius ** 3
  // Full-length rod plus full-length annular housing (outer radius twice rod radius).
  const armMass = arms.reduce((sum, arm) => sum + 4 * arm.mass, 0)
  const padWidth = params.launcherMassDriverScrewThreadRadius.value -
    params.launcherMassDriverScrewShaftOuterRadius.value - params.adaptiveNutShaftToGrapplerPad.value
  const padLength = params.adaptiveNutGrapplerLength.value / params.adaptiveNutNumGrapplers.value *
    (1 - params.adaptiveNutBetweenGrapplerFactor.value)
  if (!(padWidth > 0 && padLength > 0)) throw new Error('Grappler magnetic pad dimensions must be positive.')
  const padMass = material.density * padWidth * padLength * params.adaptiveNutGrapplerMagnetThickness.value
  return { force: loads.force, contactForce: loads.contactForce, geometry: loads.geometry, arms, post, armMass, pivotMass, padMass,
    mass: armMass + post.mass + pivotMass + padMass }
}

// samples: proper screw thrust and actual engaged slot indices on the required face.
// Each slot is FOUR pads (two screws, top/bottom), not one arm or one pad.
export function estimateGrapplerStrength(params, samples) {
  if (params.launcherMassDriverNumScrews.value !== 2) throw new GrapplerEstimateError('The grappler strength model requires the rendered twin-screw design.')
  const count = params.adaptiveNutNumGrapplers.value
  if (!Number.isInteger(count) || count < 1 || !samples.length) throw new GrapplerEstimateError('Grappler strength needs at least one slot and load sample.')
  const phases = { acceleration: null, deceleration: null }
  const emptyLoad = () => ({ length: 0, axialForce: 0, compressionForce: 0, transverseForce: 0 })
  const envelope = Array.from({ length: 4 }, () => ({
    arms: Array.from({ length: 3 }, emptyLoad),
    post: emptyLoad(), pivots: 0, pad: 0,
  }))
  const updateLoad = (bank, load) => {
    bank.length = Math.max(bank.length, load.length)
    bank.axialForce = Math.max(bank.axialForce, Math.abs(load.axialForce))
    bank.compressionForce = Math.max(bank.compressionForce, -load.axialForce)
    bank.transverseForce = Math.max(bank.transverseForce, load.transverseForce)
  }
  for (const sample of samples) {
    const { time, forwardForce, speed, engaged } = sample
    if (![time, forwardForce, speed].every(Number.isFinite)) throw new Error('Invalid grappler load sample.')
    if (forwardForce === 0) continue
    if (!engaged.length) throw new GrapplerEstimateError(`No engaged grapplers support the required screw force at ${time.toFixed(4)} s.`)
    if (engaged.length > count) throw new Error('Engaged grappler count exceeds the installed slot count.')
    const phase = forwardForce > 0 ? 'acceleration' : 'deceleration'
    const padMount = sample.padMount ?? grapplerPadMountAt(params, speed, forwardForce < 0 ? 1 : -1)
    let hardwareIndex
    for (const slot of engaged) {
      hardwareIndex = 0
      for (const row of [0, Math.PI]) for (const side of [-1, 1]) {
        const operatingPoint = { forwardForce: forwardForce / (4 * engaged.length),
          speed, radius: slot.radius, angle: slot.angle, y: slot.y, side, row, faceAngleAt: sample.faceAngleAt,
          padMount: slot.padMount ?? padMount, padTwist: slot.padTwist,
          padMirror: slot.padMirror, padRadius: slot.padRadius, anchorY: slot.anchorY }
        const estimate = grapplerPadLoads(params, operatingPoint)
        const peak = phases[phase]
        if (!peak || estimate.force.length() > peak.force.length()) {
          phases[phase] = { force: estimate.force, operatingPoint, time, speed, engagedSlots: engaged.length, slotIndex: slot.index, row, side }
        }
        const bank = envelope[hardwareIndex++]
        estimate.arms.forEach((arm, i) => updateLoad(bank.arms[i], arm))
        updateLoad(bank.post, estimate.post)
      }
    }
  }
  const material = grapplerMaterial(params), density = material.density
  for (const [phase, peak] of Object.entries(phases)) {
    if (peak) phases[phase] = { ...peak, ...estimateGrapplerPad(params, peak.operatingPoint) }
  }
  const representative = phases.acceleration ?? phases.deceleration
  if (!representative) throw new GrapplerEstimateError('No nonzero screw loads were available for the grappler estimate.')
  for (const bank of envelope) {
    bank.arms = bank.arms.map(load => sizeGuidedMember(load, material))
    bank.post = sizeGuidedMember(bank.post, material)
    bank.pivots = representative.pivotMass
    bank.pad = representative.padMass
  }
  const mass = member => density * Math.PI * member.radius ** 2 * member.length
  const massPerSlot = envelope.reduce((sum, bank) => sum + bank.arms.reduce((a, b) => a + 4 * mass(b), 0) +
    mass(bank.post) + bank.pivots + bank.pad, 0)
  return { phases, envelope, massPerSlot, massPerPad: massPerSlot / 4,
    totalGrapplerMass: count * massPerSlot, sampleCount: samples.length }
}
