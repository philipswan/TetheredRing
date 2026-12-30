import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { grapplerArmGeometry } from '../../src/launcher/grapplerArmGeometry.js'
import { grapplerInterfaceForce, grapplerContactForce, estimateGrapplerPad, sizeGuidedMember, grapplerMaterial, estimateGrapplerStrength } from '../../src/launcher/grapplerStrength.js'
import { sampleGrapplerLoads, grapplerStrengthReport, productionGrapplerLoadAt } from '../../src/launcher/grapplerLoadSampling.js'
import { virtualAdaptiveNut } from '../../src/launcher/AdaptiveNut.js'
import { designRamp } from '../../src/launcher/rampMotion.js'
import { jerkLimitedBrakingProfile, nutElectromagneticHandoff } from '../../src/launcher/trackBraking.js'
import { faceHandoffEnvelope } from '../../src/launcher/grapplerFaceHandoff.js'
import { GrapplerEstimateError } from '../../src/launcher/GrapplerEstimateError.js'

const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`)
function fixture() {
  const p = createParameterDefinitions()
  p.adaptiveNutAutoSize.value = false
  p.adaptiveNutNumGrapplers.value = 4
  return new ParameterStore(p).derived
}
const contactRadius = p => (p.launcherMassDriverScrewShaftOuterRadius.value + p.adaptiveNutShaftToGrapplerPad.value +
  p.launcherMassDriverScrewThreadRadius.value) / 2
const slots = p => Array.from({ length: p.adaptiveNutNumGrapplers.value }, (_, index) => ({
  index, radius: contactRadius(p), angle: 0, y: index,
}))

test('pad force is away at the top and toward at the bottom on drive; braking reverses both', () => {
  const p = fixture(), radius = contactRadius(p)
  const top = grapplerInterfaceForce(p, { forwardForce: 1000, speed: 5000, radius })
  const bottom = grapplerInterfaceForce(p, { forwardForce: 1000, speed: 5000, radius, row: Math.PI })
  near(top.y, 0)
  near(bottom.y, 0)
  assert.ok(top.x > 0 && bottom.x < 0)
  assert.ok(top.z < 0 && bottom.z > 0, 'both symmetric flight faces include the profile radial load')
  near(top.x, 1000 * 5000 / (2 * Math.PI * p.launcherMassDriverScrewRevolutionsPerSecond.value * radius))
  const brake = grapplerInterfaceForce(p, { forwardForce: -1000, speed: 5000, radius })
  assert.ok(brake.x < 0)
  near(brake.y, 0)
  assert.notEqual(brake.z, 0, 'tapered forward face adds a radial force')
  p.launcherMassDriverScrewThreadTaperRatio.value = 1
  const untapered = grapplerInterfaceForce(p, { forwardForce: -1000, speed: 5000, radius })
  assert.ok(Number.isFinite(untapered.length()))
})

test('mirrored screws cancel transverse loads and all modeled forces stay in X-Z', () => {
  const p = fixture(), radius = contactRadius(p)
  for (const forwardForce of [1000, -1000]) {
    const sum = new Vector3()
    for (const row of [0, Math.PI]) for (const side of [-1, 1]) {
      sum.add(grapplerInterfaceForce(p, { forwardForce, speed: 5000, radius, row, side }))
    }
    near(sum.y, 0)
    near(sum.x, 0)
    near(sum.z, 0)
  }
})

test('3D contact forces include signed forward thrust without changing the X-Z strength estimate', () => {
  const p = fixture(), radius = contactRadius(p)
  for (const forwardForce of [1000, -1000, 0]) {
    const sum = new Vector3()
    for (const row of [0, Math.PI]) for (const side of [-1, 1]) {
      const operatingPoint = { forwardForce, speed: 5000, radius, angle: 0.2, y: 0, row, side }
      const contact = grapplerContactForce(p, operatingPoint)
      const projected = grapplerInterfaceForce(p, operatingPoint)
      const estimate = estimateGrapplerPad(p, operatingPoint)
      near(contact.y, forwardForce)
      near(contact.x, projected.x)
      near(contact.z, projected.z)
      near(contact.length(), Math.hypot(projected.length(), forwardForce))
      assert.deepEqual(estimate.force, projected)
      assert.deepEqual(estimate.contactForce, contact)
      sum.add(contact)
    }
    near(sum.x, 0)
    near(sum.z, 0)
    near(sum.y, 4 * forwardForce)
  }
})

test('arm geometry matches current coplanar pivots and mirrored top/bottom anchors', () => {
  const p = fixture(), radius = contactRadius(p)
  const geometry = grapplerArmGeometry(p, { radius, y: 2, angle: 0 })
  near(geometry.postStart.distanceTo(geometry.postEnd),
    p.adaptiveNutGrapplerBallJointClearance.value + 5 * p.adaptiveNutGrapplerBallJointRadius.value)
  for (const { pivot, base, length } of geometry.arms) {
    near(pivot.y, base.y)
    near(length, pivot.distanceTo(base))
    near(base.x, p.adaptiveNutWidth.value / 2)
  }
  const lifted = grapplerArmGeometry(p, { radius, y: 2.1, anchorY: 2, angle: 0, side: -1, row: Math.PI })
  near(lifted.arms[0].pivot.y, 2.1)
  near(lifted.arms[0].base.y, 2)
  near(lifted.arms[0].base.x, -p.adaptiveNutWidth.value / 2)
})

test('guided members satisfy combined stress and compression buckling; longer arms and safety increase mass', () => {
  const material = grapplerMaterial(fixture())
  const load = { length: 2, axialForce: -1e6, transverseForce: 1e4 }
  const member = sizeGuidedMember(load, material)
  assert.ok(member.stress <= material.yieldStrength / material.safetyFactor * (1 + 1e-10))
  assert.ok(member.bucklingCapacity >= 1e6 * material.safetyFactor * (1 - 1e-10))
  assert.ok(sizeGuidedMember({ ...load, length: 4 }, material).mass > member.mass)
  assert.ok(sizeGuidedMember(load, { ...material, safetyFactor: 4 }).mass > member.mass)
  const tension = sizeGuidedMember({ length: 2, axialForce: 1000, transverseForce: 0 }, material)
  near(tension.area, 1000 * material.safetyFactor / material.yieldStrength)
  assert.throws(() => sizeGuidedMember(load, { ...material, yieldStrength: 0 }), /material/)
})

test('separate phase peaks and installed mass account for four pads per slot and reduced engagement', () => {
  const p = fixture(), engaged = slots(p)
  const samples = [
    { time: 1, forwardForce: 16000, speed: 5000, engaged },
    { time: 2, forwardForce: -32000, speed: 4000, engaged },
  ]
  const report = estimateGrapplerStrength(p, samples)
  const qA = 5000 / (2 * Math.PI * p.launcherMassDriverScrewRevolutionsPerSecond.value * contactRadius(p))
  near(Math.abs(report.phases.acceleration.force.x), 1000 * qA)
  near(report.phases.acceleration.force.y, 0)
  near(report.phases.deceleration.force.y, 0)
  near(report.massPerSlot, 4 * report.massPerPad)
  near(report.totalGrapplerMass, 4 * report.massPerSlot)
  const reduced = estimateGrapplerStrength(p, samples.map(s => ({ ...s, engaged: engaged.slice(0, 2) })))
  near(Math.abs(reduced.phases.acceleration.force.x), 2000 * qA)
  assert.ok(reduced.massPerSlot > report.massPerSlot)
  assert.throws(() => estimateGrapplerStrength(p, [{ ...samples[0], engaged: [] }]), /No engaged/)
})

test('load sampler uses proper drive/braking forces, not inertial speed change, and only loaded-face grips', () => {
  const p = fixture()
  p.launcherAdaptiveNutMass.value = 16
  p.launchSledMass.value = 16
  for (const key of ['launchVehicleEmptyMass', 'launchVehiclePayloadMass', 'launchVehiclePropellantMass']) p[key].value = 0
  const motion = { initialVelocity: 100, acceleration: 10, horizontalTime: 1, horizontalLength: 105,
    brakingStartTime: 2, screwEndTime: 3, duration: 3,
    samples: [{ t: 1, s: 105, v: 110, a: -80 }, { t: 2, s: 215, v: 110, a: -80 }, { t: 3, s: 315, v: 90, a: -80 }] }
  const launcher = { screwMotion: motion, timeWithinFeederRail: 0,
    rampProfile: { atTime: () => ({ forward: 5 }) },
    adaptiveNutBrakingProfile: { brakingAt: () => 20 } }
  const nut = { screwStartDistance: 0, screwRevolutionsPerSecond: 1,
    grapplerStateAt: (s, rotation, time) => ({
      grapplerPoses: slots(p).map(() => ({ attached: true, alpha: 0 })),
      grapplerFaceMix: slots(p).map(() => time >= 2 ? 1 : 0),
      grapplerOffset: slots(p).map(slot => ({ r: slot.radius, y: slot.y })),
    }) }
  const samples = sampleGrapplerLoads(p, launcher, nut, 6)
  near(samples.find(s => s.time === 0).forwardForce, 320)
  near(samples.find(s => s.time === 1.5).forwardForce, 160)
  near(samples.find(s => s.time === 2.5).forwardForce, -320)
  const specs = {}
  grapplerStrengthReport(p, launcher, nut, specs)
  assert.equal(specs.adaptiveNutEstimatedMassPerGrapplerSlot.units, 'kg')
  assert.equal(specs.grapplerAccelerationPeakPadForce.units, 'N')
  assert.ok(specs.grapplerDecelerationPeakPadForce.value > 0)
  assert.ok(!Object.hasOwn(specs, 'grapplerDecelerationPeakPadForwardForce'))
  near(p.launcherAdaptiveNutMass.value, 16)
})

test('real pose snapshots produce X-Z estimates; a trajectory with unsupported loads is rejected', t => {
  const saved = Object.getOwnPropertyDescriptors(virtualAdaptiveNut)
  t.after(() => {
    for (const key of Object.getOwnPropertyNames(virtualAdaptiveNut)) if (!(key in saved)) delete virtualAdaptiveNut[key]
    Object.defineProperties(virtualAdaptiveNut, saved)
  })
  const p = fixture()
  p.adaptiveNutNumGrapplers.value = 64
  p.adaptiveNutShaftToGrapplerPad.value = 0.01
  p.adaptiveNutGrapplerMaxRangeOfMotion.value = 0.5
  const radius = 6371000, mu = 3.986004418e14, initialVelocity = 50, acceleration = 80, speed = 8000
  const ramp = designRamp({ radius, exitRadius: radius + 2900, entrySpeed: speed, forwardAcceleration: acceleration,
    upwardAcceleration: 120, mu, transitionSeconds: 2, upwardJerk: 240 })
  const brake = jerkLimitedBrakingProfile({ initialSpeed: ramp.detach.v, stopDistance: ramp.length - ramp.detach.s - 25,
    radiusAt: s => ramp.atDistance(ramp.detach.s + s).r, mu, jerk: 2400 })
  const tail = nutElectromagneticHandoff(brake, 200)
  const horizontalTime = (speed - initialVelocity) / acceleration
  const horizontalLength = (speed ** 2 - initialVelocity ** 2) / (2 * acceleration)
  const brakingStartTime = horizontalTime + ramp.detach.t
  const samples = ramp.samples.filter(s => s.t <= ramp.detach.t).map(s => ({
    t: horizontalTime + s.t, s: horizontalLength + s.s, v: s.v, a: s.vd,
  }))
  for (const s of brake.samples.slice(1)) samples.push({ ...s, t: brakingStartTime + s.t, s: horizontalLength + ramp.detach.s + s.s })
  const motion = { initialVelocity, acceleration, horizontalTime, horizontalLength, brakingStartTime,
    brakingStartDistance: horizontalLength + ramp.detach.s, brakingDeceleration: brake.deceleration,
    screwEndTime: brakingStartTime + tail.time, screwEndDistance: horizontalLength + ramp.detach.s + tail.distance,
    duration: brakingStartTime + brake.duration, faceHandoff: faceHandoffEnvelope(ramp, brake, horizontalTime, acceleration), samples }
  p.launcherMassDriver1InitialVelocity.value = initialVelocity
  p.launchVehicleMassDriverForwardAcceleration.value = acceleration
  virtualAdaptiveNut.motion = motion
  virtualAdaptiveNut.threadLayout = { motion, startsAt: () => 8, flightsAt: () => 8, threadStartDistance: 0 }
  virtualAdaptiveNut.screwStartDistance = horizontalLength - 1000
  virtualAdaptiveNut.update(p, horizontalLength)
  const launcher = { screwMotion: motion, rampProfile: ramp, adaptiveNutBrakingProfile: brake, timeWithinFeederRail: 0 }
  assert.throws(() => grapplerStrengthReport(p, launcher, virtualAdaptiveNut, {}), GrapplerEstimateError)
  const loads = sampleGrapplerLoads(p, launcher, virtualAdaptiveNut)
  const drive = loads.find(s => s.forwardForce > 0 && s.engaged.length > 0)
  const braking = loads.find(s => s.forwardForce < 0 && s.engaged.length > 0)
  assert.ok(drive && braking)
  const result = estimateGrapplerStrength(p, [drive, braking])
  assert.ok(result.phases.acceleration.force.length() > 0)
  assert.ok(result.phases.deceleration.force.length() > 0)
  near(result.phases.acceleration.force.y, 0)
  near(result.phases.deceleration.force.y, 0)
  assert.ok(result.totalGrapplerMass > 0)
  assert.ok(result.phases.deceleration.time < motion.screwEndTime)
})


test('production chart preserves progressive pad contact without reporting screw loads on the linear motor section', () => {
  const params=fixture(),calls=[]
  const motion={initialVelocity:100,acceleration:10,horizontalTime:10,horizontalLength:1500,
    brakingStartTime:11,screwEndTime:12,screwEndDistance:2000,duration:13,
    samples:[{t:10,s:1500,v:200},{t:13,s:2100,v:0}]}
  const launcher={screwMotion:motion,timeWithinFeederRail:2,rampProfile:{atTime:()=>({forward:5})},
    adaptiveNutBrakingProfile:{brakingAt:()=>20}}
  const nut={screwStartDistance:200,initialDistance:0,screwRevolutionsPerSecond:1,
    threadLayout:{flightsAt:()=>1},grapplerStateAt:(...args)=>{
      calls.push(args);return {grapplerPoses:[{attached:args[4]&&args[0]>=200},{attached:args[4]&&args[0]+300>=200}]}
    }}
  const preparing=productionGrapplerLoadAt(params,launcher,nut,0)
  near(preparing.forwardForce,0)
  near(calls[0][0],preparing.state.s)
  near(preparing.poseSpeed,preparing.state.v)
  assert.equal(preparing.poses.grapplerPoses[0].attached,false)
  assert.equal(preparing.poses.grapplerPoses[1].attached,true)
  const driving=productionGrapplerLoadAt(params,launcher,nut,3)
  assert.ok(driving.forwardForce>0)
  assert.equal(driving.poses.grapplerPoses[0].attached,true)
  near(productionGrapplerLoadAt(params,launcher,nut,12).forwardForce,0)
})
