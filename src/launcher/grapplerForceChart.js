import { grapplerContactForce } from './grapplerStrength.js'
import { engineeringFlightProfile } from './grapplerEngineeringProfile.js'
import { screwProfileFaceAngle } from './screwFlightProfile.js'
import { screwStateAtDistance } from './rampMotion.js'

// The chart and live readout describe every pad carrying the screw load.
// A view may draw arrows for a subset without changing the mean.
export function meanLoadedPadForce(params, sample, { profile, visitSlot } = {}) {
  const mean = { total: 0, x: 0, y: 0, z: 0, loadedPads: 0 }
  if (!sample?.forwardForce) return mean
  const loadedFace = sample.forwardForce < 0 ? 1 : 0
  const { grapplerPoses, grapplerFaceMix, grapplerOffset, grapplerThreadPitch } = sample.poses
  const engagedSlots = grapplerPoses.reduce((total, pose, index) => total +
    (pose.attached && grapplerFaceMix[index] === loadedFace ? 1 : 0), 0)
  if (!engagedSlots) return mean
  profile ??= engineeringFlightProfile(params)
  mean.loadedPads = 4 * engagedSlots
  const p = key => params[key].value
  const radius = (p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad') +
    p('launcherMassDriverScrewThreadRadius')) / 2
  const omega = 2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond')
  const forwardForce = sample.forwardForce / mean.loadedPads
  const faceAngleAt = r => screwProfileFaceAngle(profile, r,
    sample.poseSpeed / (omega * profile.tip), loadedFace === 1 ? 1 : -1)
  for (let slot = 0; slot < grapplerPoses.length; slot++) {
    const pose = grapplerPoses[slot], mix = grapplerFaceMix[slot]
    if (!pose.attached || mix !== loadedFace) continue
    const lift = pose.lift * p('adaptiveNutGrapplerPadLiftAwayDistance')
    const liftTheta = lift === 0 ? 0 : -(2 * mix - 1) * lift / grapplerOffset[slot].r *
      Math.sin(Math.atan(grapplerThreadPitch[slot]))
    const contact = { forwardForce, speed: sample.poseSpeed, radius, angle: pose.alpha + liftTheta, faceAngleAt }
    const force = grapplerContactForce(params, contact)
    // All four pads in a slot have equal component magnitudes by symmetry.
    mean.total += force.length() / engagedSlots
    mean.x += Math.abs(force.x) / engagedSlots
    mean.y += Math.abs(force.y) / engagedSlots
    mean.z += Math.abs(force.z) / engagedSlots
    visitSlot?.(slot, contact)
  }
  return mean
}

export function sampleGrapplerForceChart(params, launch, { steps = 512 } = {}) {
  const start = 0, end = launch.endTime, brakingStart = launch.motion.brakingStartTime
  if (!Number.isInteger(steps) || steps < 2) throw new RangeError('The force chart requires at least two sampling intervals.')
  if (![brakingStart, end].every(Number.isFinite) || brakingStart < start || brakingStart > end) {
    throw new RangeError('The force chart requires finite, ordered launch, braking and stop times.')
  }
  const profile = engineeringFlightProfile(params)
  const times = new Set([start, end])
  const add = time => {
    if (Number.isFinite(time) && time >= start && time <= end) times.add(time)
  }
  const boundary = time => {
    add(time - 1e-7)
    add(time)
    add(time + 1e-7)
  }
  for (let index = 1; index < steps; index++) add(start + (end - start) * index / steps)
  // Retain braking detail when adding the much longer acceleration interval.
  for (let index = 1; index < steps; index++) add(brakingStart + (end - brakingStart) * index / steps)
  boundary(launch.motion.horizontalTime)
  boundary(brakingStart)
  if (Number.isFinite(launch.screwStartDistance)) {
    boundary(screwStateAtDistance(launch.motion, launch.screwStartDistance).t)
  }
  // Preserve the abrupt end of screw loading instead of interpolating a long
  // diagonal from the last screw sample into the electromagnetic braking tail.
  boundary(launch.motion.screwEndTime)
  const handoff = launch.nut?.facePlan?.(0)
  for (const group of handoff?.groups ?? []) {
    boundary(group.start - launch.feederTime)
    boundary(group.end - launch.feederTime)
  }
  const points = [...times].sort((a, b) => a - b).map(time => {
    const sample = time >= launch.motion.screwEndTime || time === end ? null : launch.atTime(time)
    return { time, ...meanLoadedPadForce(params, sample, { profile }) }
  })
  return { start, end, units: 'N', points }
}
