import {separateNutRecovery,designNutRecovery} from './separateNutRecovery.js'
import { getPlanetSpec } from '../physics/planets.js'
import { geodeticToECEF } from '../physics/geodesy.js'
import { adaptiveNutFrontReach, virtualAdaptiveNut } from './AdaptiveNut.js'
import { designRamp, screwStateAtDistance, screwStateAtTime } from './rampMotion.js'
import { jerkLimitedBrakingProfile, nutElectromagneticHandoff } from './trackBraking.js'
import { faceHandoffEnvelope } from './grapplerFaceHandoff.js'
import { screwThreadLayout, threadTime, threadSpeed } from './launcherPhysics.js'
import { stashingRampStation } from './stashingFacility.js'

// A local engineering view needs the production time law and pose planners, without building
// the planet, elevated tube or rocket trajectory. The nominal ramp uses the configured site's
// ellipsoid radius and altitude rise; planetary rotation and terrain-driven siting are omitted.
// This view owns virtualAdaptiveNut's static planners, just as the exclusive launcher view does.
export function createGrapplerLaunchPlayback(params) {
  const p = key => params[key].value
  const planet = getPlanetSpec(p('planetName'))
  const initialVelocity = Math.max(1, p('launcherMassDriver1InitialVelocity'))
  const entryVelocity = Math.max(initialVelocity, p('launcherMassDriver2InitialVelocity'))
  const exitVelocity = Math.max(entryVelocity, p('launcherMassDriverExitVelocity'))
  const acceleration = Math.max(0.1, (exitVelocity ** 2 - initialVelocity ** 2) / 2e7,
    p('launchVehicleMassDriverForwardAcceleration'))
  const effectiveParams = { ...params,
    launcherMassDriver1InitialVelocity: { ...params.launcherMassDriver1InitialVelocity, value: initialVelocity },
    launchVehicleMassDriverForwardAcceleration: { ...params.launchVehicleMassDriverForwardAcceleration, value: acceleration },
  }
  const horizontalTime = (exitVelocity - initialVelocity) / acceleration
  const horizontalLength = (exitVelocity ** 2 - initialVelocity ** 2) / (2 * acceleration)
  const screwStartDistance = (entryVelocity ** 2 - initialVelocity ** 2) / (2 * acceleration)
  const feederTime = Math.max(0, p('launcherFeederRailLength')) / initialVelocity
  const site = geodeticToECEF(p('launcherRampEndLatitude'), p('launcherRampEndLongitude'),
    p('launcherMassDriverAltitude'), planet.ellipsoid)
  const radius = Math.hypot(site.x, site.y, site.z)
  const exitAltitude = Math.max(p('launcherMassDriverAltitude'),
    Math.min(p('launcherRampExitAltitude'), p('launcherEvacuatedTubeExitAltitude')))
  const ramp = designRamp({ radius,
    exitRadius: radius + exitAltitude - p('launcherMassDriverAltitude'), entrySpeed: exitVelocity,
    forwardAcceleration: acceleration,
    upwardAcceleration: p('launcherRampDesignMode') === 0 ? p('launchVehicleRampUpwardAcceleration')
      : exitVelocity ** 2 / Math.max(1, p('launcherRampTurningRadius')) + planet.gravitationalParameter / radius ** 2,
    transitionSeconds: p('launchVehicleAccelerationTransitionTime'),
    upwardJerk: p('launcherMassDriverUpwardJerk'), mu: planet.gravitationalParameter })
  const recovery=separateNutRecovery(effectiveParams)?designNutRecovery(effectiveParams,ramp,planet.gravitationalParameter,[0,0,0]):null
  const frontReach = adaptiveNutFrontReach(effectiveParams)
  const halfBodyLength = p('adaptiveNutBodyLength') / 2 * p('launchSystemForwardScaleFactor')
  const stopClearance = p('adaptiveNutStopClearance')
  const station = planet.name === 'Moon' ? null : Math.min(stashingRampStation(ramp),
    ramp.length - (frontReach - halfBodyLength) - stopClearance)
  const stopOrigin = station === null ? ramp.length - frontReach - stopClearance : station - halfBodyLength
  const braking = recovery?.braking ?? jerkLimitedBrakingProfile({ initialSpeed: ramp.detach.v,
    stopDistance: stopOrigin - ramp.detach.s, jerk: p('adaptiveNutDecelerationJerk'),
    radiusAt: s => ramp.atDistance(ramp.detach.s + s).r, mu: planet.gravitationalParameter })
  const handoff = nutElectromagneticHandoff(braking, p('adaptiveNutElectromagneticBrakingEntrySpeed'))
  const brakingStartTime = horizontalTime + ramp.detach.t
  const samples = ramp.samples.filter(sample => sample.t <= ramp.detach.t).map(sample => ({
    t: horizontalTime + sample.t, s: horizontalLength + sample.s, v: sample.v, a: sample.vd,
  }))
  for (const sample of braking.samples.slice(1)) samples.push({ ...sample,
    t: brakingStartTime + sample.t, s: horizontalLength + ramp.detach.s + sample.s })
  const motion = { samples, horizontalLength, horizontalTime, initialVelocity, acceleration,
    brakingStartTime, brakingStartDistance: horizontalLength + ramp.detach.s,
    screwEndTime: brakingStartTime + handoff.time,
    screwEndDistance: horizontalLength + ramp.detach.s + handoff.distance,
    screwEndSpeed: handoff.speed, brakingDeceleration: braking.deceleration,
    duration: brakingStartTime + braking.duration,
    faceHandoff: faceHandoffEnvelope(ramp, braking, horizontalTime, acceleration) }
  const screwLength = motion.screwEndDistance - screwStartDistance
  const acceleratingLength = horizontalLength - screwStartDistance + ramp.detach.s
  const brakingLength = Math.max(0, handoff.distance)
  const roughLength = Math.max(0.1, p('launcherMassDriverScrewRoughLength'))
  const segmentCount = Math.min(1e6, Math.max(2,
    Math.ceil(acceleratingLength / roughLength) + Math.ceil(brakingLength / roughLength)))
  const segmentLength = screwLength / segmentCount
  const threadLayout = screwThreadLayout(effectiveParams, segmentLength, screwStartDistance)
  threadLayout.motion = motion
  const horizontalStartsAt = threadLayout.startsAt
  const equivalentDistance = distance => p('adaptiveNutBodyLength') / 2 +
    (screwStateAtDistance(motion, distance).v ** 2 - initialVelocity ** 2) / (2 * acceleration)
  threadLayout.startsAt = distance => distance <= horizontalLength ? horizontalStartsAt(distance)
    : horizontalStartsAt(equivalentDistance(screwStartDistance +
      Math.floor((distance - screwStartDistance) / segmentLength) * segmentLength))
  threadLayout.flightsAt = distance => {
    const equivalent = distance <= horizontalLength ? distance : equivalentDistance(distance)
    return equivalent >= threadLayout.threadStartDistance ? threadLayout.startsAt(distance) : 0
  }
  const nut = virtualAdaptiveNut
  nut.motion = motion
  nut.threadLayout = threadLayout
  nut.screwStartDistance = screwStartDistance
  nut.update(effectiveParams, screwLength)
  const count = nut.adaptiveNutNumGrapplers
  if (!(count > 0)) throw new Error('Grappler playback requires at least one grappler slot.')
  const spacing = p('adaptiveNutGrapplerLength') / count
  const first = (p('adaptiveNutBodyLength') - p('adaptiveNutGrapplerLength')) / 2
  const root = p('launcherMassDriverScrewShaftOuterRadius'), tip = p('launcherMassDriverScrewThreadRadius')
  const inner = root + p('adaptiveNutShaftToGrapplerPad'), padRadius = (inner + tip) / 2
  const phaseAt = distance => 2 * Math.PI * nut.screwRevolutionsPerSecond *
    threadTime(distance, initialVelocity, p('adaptiveNutBodyLength') / 2, acceleration, motion)
  const speedAt = distance => Math.abs(threadSpeed(distance, initialVelocity,
    p('adaptiveNutBodyLength') / 2, acceleration, motion))
  const trainMass = ['launcherAdaptiveNutMass', 'launchSledMass', 'launchVehicleEmptyMass',
    'launchVehiclePayloadMass', 'launchVehiclePropellantMass'].reduce((sum, key) => sum + p(key), 0)
  let poseCache

  function atTime(requestedTime, requestedSlot = 0) {
    if (!Number.isFinite(requestedTime)) throw new Error('Playback time must be finite.')
    if (!Number.isInteger(requestedSlot) || requestedSlot < 0 || requestedSlot >= count) {
      throw new RangeError(`Grappler slot must be an integer from 0 to ${count - 1}.`)
    }
    const time = Math.max(0, Math.min(motion.duration, requestedTime))
    const state = screwStateAtTime(motion, time)
    const globalTime = feederTime + time
    const preparing = state.s < screwStartDistance
    const poseDistance = preparing ? screwStartDistance : state.s
    const poseSpeed = preparing ? screwStateAtDistance(motion, poseDistance).v : state.v
    const onScrews = !preparing && state.s < motion.screwEndDistance &&
      threadLayout.flightsAt(state.s + nut.initialDistance) > 0
    // All displayed slots use the same planner snapshot. Evaluate the whole nut
    // once per timestamp, rather than once for every visible slot.
    if (poseCache?.time !== time) {
      const poses = nut.grapplerStateAt(poseDistance, (globalTime * nut.screwRevolutionsPerSecond) % 1,
        globalTime, 0, onScrews || preparing, poseSpeed)
      if (preparing) poses.grapplerPoses.forEach(pose => { pose.attached = false })
      poseCache = { time, poses }
    }
    const { poses } = poseCache
    const phase = time >= motion.duration ? 'stopped' : preparing ? 'preparation'
      : time >= motion.screwEndTime ? 'electromagnetic'
        : time >= brakingStartTime ? 'deceleration' : 'acceleration'
    const forwardForce = phase === 'stopped' || phase === 'electromagnetic' ? 0
      : time >= brakingStartTime ? -p('launcherAdaptiveNutMass') * braking.brakingAt(time - brakingStartTime)
        : trainMass * (time <= horizontalTime ? acceleration : ramp.atTime(time - horizontalTime).forward)
    const engagedSlots = poses.grapplerPoses.filter((pose, index) => pose.attached &&
      poses.grapplerFaceMix[index] === (forwardForce < 0 ? 1 : 0)).length
    const offset = poses.grapplerOffset[requestedSlot]
    const slotDistance = first + (requestedSlot + 0.5) * spacing
    const centre = state.s + offset.y
    const start = Math.max(screwStartDistance, centre - 1)
    const end = Math.min(motion.screwEndDistance, centre + 1)
    const screwWindow = end > start ? { start, end, centre: (start + end) / 2, length: end - start } : null
    const nominalSpan = spacing * (1 - p('adaptiveNutBetweenGrapplerFactor'))
    const contactCentre = poseDistance + slotDistance
    let arcLength = 0
    for (let rib = 1; rib <= 8; rib++) {
      const a = contactCentre + nominalSpan * ((rib - 1) / 8 - 0.5), b = a + nominalSpan / 8
      arcLength += Math.hypot(b - a, padRadius * (phaseAt(b) - phaseAt(a)))
    }
    const contact = { root, tip, inner, radius: padRadius, centre: contactCentre,
      span: arcLength > 0 ? nominalSpan * spacing / arcLength : 0, phaseAt, speedAt }
    return { time, globalTime, speed: phase === 'stopped' ? 0 : state.v, distance: state.s,
      poseDistance, poseSpeed, phase, forwardForce, engagedSlots, slotIndex: requestedSlot,
      slotDistance, offset, pose: poses.grapplerPoses[requestedSlot],
      faceMix: poses.grapplerFaceMix[requestedSlot], threadPitch: poses.grapplerThreadPitch[requestedSlot],
      threadStarts: poses.grapplerThreadStarts[requestedSlot], screwWindow, contact, poses }
  }
  return { motion, threadLayout, screwStartDistance, feederTime, endTime: motion.duration,
    ramp, recovery, braking, handoff, params: effectiveParams, nut, atTime }
}
