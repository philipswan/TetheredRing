import { Vector3 } from 'three'
import { designRamp } from './rampMotion.js'
import { geodeticToECEF } from '../physics/geodesy.js'
import { getPlanetSpec } from '../physics/planets.js'

const polarAxis = new Vector3(0, 1, 0)
export function orbitalInvariants(position, velocity, mu) {
  const r = position.length(), h = new Vector3().crossVectors(position, velocity)
  const energy = velocity.lengthSq() / 2 - mu / r
  const a = -mu / (2 * energy)
  const eccentricityVector = new Vector3().crossVectors(velocity, h).divideScalar(mu).sub(position.clone().divideScalar(r))
  const eccentricity = eccentricityVector.length(), apogeeRadius = a * (1 + eccentricity)
  const angularMomentum = h.length()
  return { energy, h: angularMomentum, axis: h.normalize(), a, eccentricity, eccentricityVector,
    apogeeRadius, apogeeSpeed: angularMomentum / apogeeRadius }
}

// Reproduce the production ramp's rotating-planet siting while solving launch
// speed and upward acceleration from the desired apogee energy and momentum.
export function evaluateSpaceportRamp(params, entrySpeed, upwardAcceleration) {
  const p = name => params[name].value, planet = getPlanetSpec(p('planetName'))
  const mu = planet.gravitationalParameter, omega = 2 * Math.PI / planet.lengthOfSiderealDay
  const xyz = geodeticToECEF(p('launcherRampEndLatitude'), p('launcherRampEndLongitude'), p('launcherRampExitAltitude'), planet.ellipsoid)
  const site = new Vector3(xyz.x, xyz.y, xyz.z), referenceRadius = site.length() - p('launcherRampExitAltitude')
  const exit = site.clone().applyAxisAngle(polarAxis, 100000 / referenceRadius)
  const axis = new Vector3().crossVectors(site, exit.sub(site)).normalize()
  const base = geodeticToECEF(p('launcherRampEndLatitude'), p('launcherRampEndLongitude'), p('launcherMassDriverAltitude'), planet.ellipsoid)
  const radius = Math.hypot(base.x, base.y, base.z)
  const options = { radius, exitRadius: radius + p('launcherRampExitAltitude') - p('launcherMassDriverAltitude'),
    entrySpeed, forwardAcceleration: p('launchVehicleMassDriverForwardAcceleration'), upwardAcceleration,
    transitionSeconds: p('launchVehicleAccelerationTransitionTime'), upwardJerk: p('launcherMassDriverUpwardJerk'), mu }
  let profile = designRamp(options)
  const entry = site.clone().normalize().applyAxisAngle(axis, -profile.downrangeAngle)
  const spin = polarAxis.clone().multiplyScalar(omega)
  options.omega = axis.dot(spin)
  options.radius = referenceRadius + p('launcherMassDriverAltitude')
  options.exitRadius = site.length()
  for (let i = 0; i < 5; i++) {
    const tangent = new Vector3().crossVectors(axis, entry)
    options.rotation = [spin.dot(entry), spin.dot(tangent), spin.dot(axis)]
    profile = designRamp(options)
    const end = profile.samples.at(-1)
    const direction = entry.clone().multiplyScalar(end.px).addScaledVector(tangent, end.py).addScaledVector(axis, end.pz).normalize()
    // Avoid importing scene or renderer state into the engineering solve.
    const correctionAxis = new Vector3().crossVectors(direction, site.clone().normalize())
    const angle = direction.angleTo(site)
    if (correctionAxis.lengthSq() > 1e-24) {
      correctionAxis.normalize(); entry.applyAxisAngle(correctionAxis, angle); axis.applyAxisAngle(correctionAxis, angle)
    }
    if (angle < 1e-11) break
  }
  const tangent = new Vector3().crossVectors(axis, entry), end = profile.samples.at(-1)
  const position = entry.clone().multiplyScalar(end.px).addScaledVector(tangent, end.py).addScaledVector(axis, end.pz)
  const velocity = entry.clone().multiplyScalar(end.vx).addScaledVector(tangent, end.vy).addScaledVector(axis, end.vz)
    .add(new Vector3().crossVectors(spin, position))
  return { position, velocity, referenceRadius, profile, planet, ...orbitalInvariants(position, velocity, mu) }
}

let sizingCache = null
export function solveSpaceportSizing(params) {
  const keys = ['planetName', 'launcherRampEndLatitude', 'launcherRampEndLongitude', 'launcherRampExitAltitude',
    'launcherMassDriverAltitude', 'launchVehicleMassDriverForwardAcceleration', 'launchVehicleAccelerationTransitionTime',
    'launcherMassDriverUpwardJerk', 'spaceportApogeeAltitude', 'spaceportVelocityDeficit']
  const key = JSON.stringify(keys.map(k => params[k].value))
  if (sizingCache?.key === key) return sizingCache.result
  const p = name => params[name].value, planet = getPlanetSpec(p('planetName')), mu = planet.gravitationalParameter
  const xyz = geodeticToECEF(p('launcherRampEndLatitude'), p('launcherRampEndLongitude'), p('launcherRampExitAltitude'), planet.ellipsoid)
  const referenceRadius = Math.hypot(xyz.x, xyz.y, xyz.z) - p('launcherRampExitAltitude')
  const apogeeRadius = referenceRadius + p('spaceportApogeeAltitude')
  const circularSpeed = Math.sqrt(mu / apogeeRadius), apogeeSpeed = circularSpeed - p('spaceportVelocityDeficit')
  if (!(apogeeSpeed > 0)) throw new Error('Spaceport velocity deficit must be less than circular orbital speed.')
  const targetEnergy = apogeeSpeed ** 2 / 2 - mu / apogeeRadius, targetH = apogeeRadius * apogeeSpeed
  const r = referenceRadius + p('launcherMassDriverAltitude')
  let speed = Math.sqrt(2 * (targetEnergy + mu / r)) - 2 * Math.PI / planet.lengthOfSiderealDay * r
  let upward = 100
  const error = state => [(state.energy - targetEnergy) / 1e6, (state.h - targetH) / 1e9]
  let solved
  for (let i = 0; i < 14; i++) {
    solved = evaluateSpaceportRamp(params, speed, upward)
    const e = error(solved), norm = Math.hypot(...e)
    if (norm < 1e-10) break
    const ds = error(evaluateSpaceportRamp(params, speed + 1, upward))
    const du = error(evaluateSpaceportRamp(params, speed, upward + 0.1))
    const a = ds[0] - e[0], b = (du[0] - e[0]) / 0.1
    const c = ds[1] - e[1], d = (du[1] - e[1]) / 0.1, determinant = a * d - b * c
    const stepSpeed = (-e[0] * d + b * e[1]) / determinant
    const stepUp = (-a * e[1] + c * e[0]) / determinant
    let accepted = false
    for (let fraction = 1; fraction >= 1 / 64; fraction /= 2) {
      const nextSpeed = speed + fraction * stepSpeed, nextUp = upward + fraction * stepUp
      if (!(nextSpeed > 100 && nextUp > 1 && nextUp < 2000)) continue
      try {
        if (Math.hypot(...error(evaluateSpaceportRamp(params, nextSpeed, nextUp))) < norm) {
          speed = nextSpeed; upward = nextUp; accepted = true; break
        }
      } catch { /* shorter trial steps can still fit the ramp */ }
    }
    if (!accepted) throw new Error('Spaceport launch sizing did not converge to the requested apogee.')
  }
  if (Math.abs(solved.apogeeRadius - apogeeRadius) > 0.1 || Math.abs(solved.h / solved.apogeeRadius - apogeeSpeed) > 0.01) {
    throw new Error('Spaceport sizing failed its apogee or velocity check.')
  }
  const result = { entrySpeed: speed, upwardAcceleration: upward, apogeeRadius, circularSpeed, apogeeSpeed, referenceRadius }
  sizingCache = { key, result }
  return result
}

// Bound the whole displayed sled along the curved track. Its heading follows
// planet-relative vehicle velocity, so allow its maximum yaw from the orbital
// track tangent as well as its width, height and asymmetric longitudinal offset.
function sledTrackClearances(bounds, radius, entrySpeed, axis, omega) {
  if (!bounds || ![bounds.min.x, bounds.min.y, bounds.min.z,
    bounds.max.x, bounds.max.y, bounds.max.z].every(Number.isFinite) || radius + bounds.min.z <= 0) {
    throw new Error('Track fitting requires valid displayed sled bounds.')
  }
  const cosine = Math.max(-1, Math.min(1, axis.dot(polarAxis)))
  const crossSpeed = Math.abs(omega) * radius * Math.sqrt(1 - cosine * cosine)
  const yaw = Math.atan2(crossSpeed, entrySpeed - omega * radius * cosine)
  // These are signed offsets from the flight reference point. At physical
  // scale the entire sled is ahead of that point, so its rear offset is
  // negative: the reference must travel past the track end to place the body
  // at the end. Clamping it to zero leaves a sled-length-dependent gap.
  let front = -Infinity, rear = -Infinity
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) {
    for (const sign of [1, -1]) {
      const angle = Math.max(-yaw, Math.min(yaw, Math.atan2(sign * x, sign * y)))
      const projection = sign * y * Math.cos(angle) + sign * x * Math.sin(angle)
      if (sign === 1) front = Math.max(front, projection)
      else rear = Math.max(rear, projection)
    }
  }
  return { front: radius * Math.atan2(front, radius + (front >= 0 ? bounds.min.z : bounds.max.z)),
    rear: radius * Math.atan2(rear, radius + (rear >= 0 ? bounds.min.z : bounds.max.z)) }
}

export function createSpaceportMission({ position, velocity, mu, omega, deficit, stationLength, acceleration, spacecraftMass, sledMass, fitTrack = false, sledBounds, physicalSledBounds, fitTrackBlend = 1 }) {
  const orbit = orbitalInvariants(position, velocity, mu), e = orbit.eccentricity
  const periapsis = orbit.eccentricityVector.clone().normalize(), side = new Vector3().crossVectors(orbit.axis, periapsis)
  const trueAnomaly = Math.atan2(position.dot(side), position.dot(periapsis))
  const initialE = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(trueAnomaly / 2), Math.sqrt(1 + e) * Math.cos(trueAnomaly / 2))
  const initialM = initialE - e * Math.sin(initialE), n = Math.sqrt(mu / orbit.a ** 3)
  const apogeeTime = (Math.PI - initialM) / n
  const radius = orbit.apogeeRadius, circularSpeed = Math.sqrt(mu / radius), entrySpeed = orbit.h / radius
  const deltaV = circularSpeed - entrySpeed
  if (Math.abs(deltaV - deficit) > 0.1) throw new Error('Spaceport launch does not meet the requested velocity deficit.')
  if (![spacecraftMass, sledMass].every(Number.isFinite) || spacecraftMass < 0 || sledMass <= 0) {
    throw new Error('Spaceport capture requires nonnegative spacecraft mass and positive sled mass.')
  }
  const coupledMass = spacecraftMass + sledMass
  const accelerationRatio = coupledMass / sledMass
  const clearances = fitTrack ? sledTrackClearances(sledBounds, radius, entrySpeed, orbit.axis, omega)
    : { front: 0, rear: 0 }
  const targetCaptureAcceleration = acceleration
  let physicalStationLength = stationLength
  if (fitTrack && physicalSledBounds) {
    if (!(acceleration > 0)) throw new Error('Capture acceleration must be positive.')
    const physical = sledTrackClearances(physicalSledBounds, radius, entrySpeed, orbit.axis, omega)
    physicalStationLength = deltaV ** 2 / (2 * acceleration) * (1 + 1 / accelerationRatio)
      + physical.front + physical.rear
    const blend = Math.max(0, Math.min(1, fitTrackBlend))
    stationLength = physicalStationLength + (stationLength - physicalStationLength) * blend
  }
  const travelDistance = stationLength - clearances.front - clearances.rear
  if (!(travelDistance > 0)) throw new Error('The spaceport is shorter than the displayed capture sled.')
  if (fitTrack) acceleration = deltaV ** 2 / (2 * travelDistance) * (1 + 1 / accelerationRatio)
  const captureDuration = deltaV / acceleration
  const captureDistance = deltaV ** 2 / (2 * acceleration)
  if (!(acceleration > 0 && captureDistance < stationLength)) throw new Error('The station capture track is too short for its acceleration.')
  const captureForce = coupledMass * acceleration
  // The same grapplers apply the same tangential force in either direction;
  // before rendezvous only the empty sled is accelerated.
  const sledAcceleration = captureForce / sledMass
  const sledAccelerationDuration = deltaV / sledAcceleration
  const sledAccelerationDistance = deltaV ** 2 / (2 * sledAcceleration)
  if (sledAccelerationDistance + captureDistance > stationLength) {
    throw new Error('The station track is too short for sled speed matching and coupled capture.')
  }
  // Centre the coupled run where possible. Reserve enough track in front of
  // rendezvous for the force-limited run-up, rather than changing its force.
  const endMargin = fitTrack ? clearances.front + sledAccelerationDistance
    : Math.max((stationLength - captureDistance) / 2, sledAccelerationDistance)
  const sledStartDistance = fitTrack ? clearances.front : endMargin - sledAccelerationDistance
  const trailingMargin = stationLength - endMargin - captureDistance
  // Infinite station mass: neither acceleration phase changes its orbit.
  const sledAccelerationStartTime = apogeeTime - sledAccelerationDuration
  const apogeeDirection = periapsis.clone().negate()
  const circularState = (angle, speed) => {
    const radial = apogeeDirection.clone().applyAxisAngle(orbit.axis, angle)
    return { position: radial.clone().multiplyScalar(radius), velocity: new Vector3().crossVectors(orbit.axis, radial).multiplyScalar(speed) }
  }
  const inertialAt = time => {
    if (time >= apogeeTime) {
      const t = time - apogeeTime, burn = Math.min(t, captureDuration)
      const distance = entrySpeed * burn + 0.5 * acceleration * burn ** 2 + Math.max(0, t - burn) * circularSpeed
      return { ...circularState(distance / radius, entrySpeed + acceleration * burn), captured: true }
    }
    return ballisticInertialAt(time)
  }
  // The unassisted Kepler orbit is also used to draw the missed-capture return.
  const ballisticInertialAt = time => {
    const M = initialM + n * time
    let E = M
    for (let i = 0; i < 14; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E))
    const cos = Math.cos(E), sin = Math.sin(E), factor = Math.sqrt(1 - e * e)
    const p = periapsis.clone().multiplyScalar(orbit.a * (cos - e)).addScaledVector(side, orbit.a * factor * sin)
    const rate = n / (1 - e * cos)
    const v = periapsis.clone().multiplyScalar(-orbit.a * sin * rate).addScaledVector(side, orbit.a * factor * cos * rate)
    return { position: p, velocity: v, captured: false }
  }
  const toPlanet = (state, time) => {
    const p = state.position.clone().applyAxisAngle(polarAxis, -omega * time)
    const v = state.velocity.clone().sub(new Vector3().crossVectors(polarAxis.clone().multiplyScalar(omega), state.position))
      .applyAxisAngle(polarAxis, -omega * time)
    return { ...state, position: p, velocity: v }
  }
  const sledStateAt = time => {
    const t = time - apogeeTime
    if (t >= 0) {
      const burn = Math.min(t, captureDuration)
      return { ...toPlanet(inertialAt(time), time), coupled: true,
        phase: t < captureDuration ? 'capturing' : 'docked',
        stationDistance: endMargin + deltaV * burn - 0.5 * acceleration * burn ** 2,
        relativeVelocity: Math.min(0, -deltaV + acceleration * burn),
        tangentialAcceleration: t < captureDuration ? acceleration : 0,
        movingMass: coupledMass, tangentialForce: t < captureDuration ? captureForce : 0 }
    }
    const elapsed = Math.max(0, Math.min(sledAccelerationDuration, time - sledAccelerationStartTime))
    const stationDistance = sledStartDistance + 0.5 * sledAcceleration * elapsed ** 2
    const relativeVelocity = -sledAcceleration * elapsed
    const leadingAngle = circularSpeed / radius * t + endMargin / radius
    const state = circularState(leadingAngle - stationDistance / radius, circularSpeed + relativeVelocity)
    return { ...toPlanet(state, time), coupled: false,
      phase: time < sledAccelerationStartTime ? 'ready' : 'speedMatching', stationDistance,
      relativeVelocity, tangentialAcceleration: time >= sledAccelerationStartTime ? -sledAcceleration : 0,
      movingMass: sledMass, tangentialForce: time >= sledAccelerationStartTime ? -captureForce : 0 }
  }
  return { ...orbit, radius, circularSpeed, entrySpeed, deltaV, apogeeTime, captureDuration, captureDistance, stationLength, endMargin,
    spacecraftMass, sledMass, coupledMass, captureForce, captureAcceleration: acceleration, trailingMargin,
    fitTrack, fitTrackBlend, physicalStationLength, targetCaptureAcceleration, accelerationRatio, travelDistance, sledFrontClearance: clearances.front, sledRearClearance: clearances.rear,
    sledAcceleration, sledAccelerationDuration, sledAccelerationDistance, sledStartDistance, sledAccelerationStartTime, sledStateAt,
    duration: apogeeTime + captureDuration + 60,
    ballisticStateAt: time => toPlanet(ballisticInertialAt(time), time),
    ballisticReturnTime: surfaceRadius => {
      if (!(surfaceRadius >= orbit.a * (1 - e) && surfaceRadius < radius)) return null
      let lo = apogeeTime, hi = (2 * Math.PI - initialM) / n
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2
        if (ballisticInertialAt(mid).position.length() > surfaceRadius) lo = mid; else hi = mid
      }
      return (lo + hi) / 2
    },
    inertialAt, stateAt: time => toPlanet(inertialAt(time), time),
    stationAt: time => {
      const angle = circularSpeed / radius * (time - apogeeTime) + endMargin / radius
      const leading = toPlanet(circularState(angle, circularSpeed), time)
      const centre = toPlanet(circularState(angle - stationLength / (2 * radius), circularSpeed), time)
      const captureStart = toPlanet(circularState(angle - endMargin / radius, circularSpeed), time)
      return { leading, centre, captureStart, axis: orbit.axis.clone().applyAxisAngle(polarAxis, -omega * time) }
    } }
}
