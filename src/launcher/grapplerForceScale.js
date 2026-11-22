import { grapplerContactForce } from './grapplerStrength.js'
import { engineeringFlightProfile } from './grapplerEngineeringProfile.js'
import { screwProfileFaceAngle } from './screwFlightProfile.js'
import { screwStateAtDistance } from './rampMotion.js'

/** Sample the greatest displayed 3D force on one pad in a launch-time window.
 * The result is independent of the current frame, selected slot and display count.
 * All loaded pads share the view's nominal contact radius, so their magnitudes are
 * equal: screw mirroring and the pad's angular position only rotate the vector.
 * This is a bounded sampled peak, not a continuous-time maximum guarantee.
 */
export function sampleGrapplerPeakForce(params, launch, { start = 0, end = launch.endTime,
  steps = 128, refinements = 3 } = {}) {
  if (![start, end, launch.endTime].every(Number.isFinite) || start > end || launch.endTime < 0) {
    throw new RangeError('The force sampling window must have finite, ordered time bounds.')
  }
  if (!Number.isInteger(steps) || steps < 2 || !Number.isInteger(refinements) || refinements < 0 || refinements > 6) {
    throw new RangeError('Force sampling requires at least two intervals and zero to six refinement rounds.')
  }
  start = Math.max(0, Math.min(launch.endTime, start))
  end = Math.max(0, Math.min(launch.endTime, end))
  const result = { maxForce: 0, time: null, start, end, sampleCount: 0, engagedSlots: 0 }
  const motion = launch.motion
  const entryTime = screwStateAtDistance(motion, launch.screwStartDistance).t
  const activeStart = Math.max(start, entryTime), activeEnd = Math.min(end, motion.screwEndTime)
  if (activeStart > activeEnd || start >= motion.screwEndTime) return result
  const p = key => params[key].value
  const radius = (p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad') +
    p('launcherMassDriverScrewThreadRadius')) / 2
  const omega = 2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond')
  const profile = engineeringFlightProfile(params)
  const times = new Set(), evaluated = new Map()
  const add = time => {
    if (Number.isFinite(time) && time >= activeStart && time <= activeEnd) times.add(time)
  }
  // One-sided samples retain peaks immediately after a whole bank releases or lands.
  const boundary = time => {
    add(time)
    add(time - 1e-7)
    add(time + 1e-7)
  }
  add(activeStart); add(activeEnd)
  for (let index = 1; index < steps; index++) add(activeStart + (activeEnd - activeStart) * index / steps)
  // Add a bounded selection of the same knots sampled by sampleGrapplerLoads.
  // Posing every solver knot is costly and still does not exhaust the much faster
  // grip transitions. These seeds improve coverage of the brief braking phase.
  const knots = motion.samples.filter(sample => sample.t >= activeStart && sample.t <= activeEnd)
  const knotCount = Math.min(48, knots.length)
  for (let index = 0; index < knotCount; index++) {
    add(knots[Math.round(index * (knots.length - 1) / Math.max(1, knotCount - 1))].t)
  }
  for (const time of [motion.horizontalTime, motion.brakingStartTime, motion.screwEndTime]) boundary(time)
  const handoff = launch.nut?.facePlan?.(0)
  for (const group of handoff?.groups ?? []) {
    boundary(group.start - launch.feederTime)
    boundary(group.end - launch.feederTime)
  }
  if (launch.braking) {
    const { rampTime, duration } = launch.braking
    for (const time of [rampTime / 2, rampTime, duration - rampTime, duration - rampTime / 2]) {
      boundary(motion.brakingStartTime + time)
    }
  }
  function evaluate(time) {
    if (evaluated.has(time)) return evaluated.get(time)
    const sample = launch.atTime(time, 0)
    const loadedFace = sample.forwardForce < 0 ? 1 : 0
    const engagedSlots = sample.poses.grapplerPoses.reduce((count, pose, index) => count +
      (pose.attached && sample.poses.grapplerFaceMix[index] === loadedFace ? 1 : 0), 0)
    let force = 0
    if (engagedSlots > 0 && sample.forwardForce !== 0) {
      const faceAngleAt = r => screwProfileFaceAngle(profile, r, sample.poseSpeed / (omega * profile.tip),
        loadedFace === 1 ? 1 : -1)
      force = grapplerContactForce(params, { forwardForce: sample.forwardForce / (4 * engagedSlots),
        speed: sample.poseSpeed, radius, faceAngleAt }).length()
    }
    const point = { time, force, engagedSlots }
    evaluated.set(time, point)
    result.sampleCount++
    if (force > result.maxForce) {
      result.maxForce = force
      result.time = time
      result.engagedSlots = engagedSlots
    }
    return point
  }
  for (const time of [...times].sort((a, b) => a - b)) evaluate(time)
  // Refine a few separated maxima, keeping work bounded when shots are edited.
  let width = (activeEnd - activeStart) / steps
  for (let round = 0; round < refinements && width > 1e-8; round++, width /= 4) {
    const seeds = []
    for (const point of [...evaluated.values()].sort((a, b) => b.force - a.force || a.time - b.time)) {
      if (point.force === 0 || seeds.some(seed => Math.abs(seed.time - point.time) < width / 2)) continue
      seeds.push(point)
      if (seeds.length === 3) break
    }
    for (const seed of seeds) for (const fraction of [-1, -0.5, -0.25, 0.25, 0.5, 1]) {
      const time = seed.time + width * fraction
      if (time >= activeStart && time <= activeEnd) evaluate(time)
    }
  }
  return result
}
