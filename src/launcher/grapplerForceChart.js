import { grapplerContactForce } from './grapplerStrength.js'
import { engineeringFlightProfile } from './grapplerEngineeringProfile.js'
import { screwProfileFaceAngle } from './screwFlightProfile.js'
import { screwStateAtDistance } from './rampMotion.js'

/** Mean per-pad force magnitudes for consecutive displayed slots over a launch.
 * Values are newtons, including zero for every detached pad or unloaded face.
 * All installed slots share the load; selecting fewer slots only changes the
 * displayed average. This samples production poses without changing a clock or
 * allocating pad meshes and strength estimates.
 */
export function sampleGrapplerForceChart(params, launch, { firstSlot = 0, nSlots = 1, steps = 512 } = {}) {
  const count = params.adaptiveNutNumGrapplers.value
  const start = 0, end = launch.endTime, brakingStart = launch.motion.brakingStartTime
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(firstSlot) || !Number.isInteger(nSlots) ||
    firstSlot < 0 || nSlots < 1 || firstSlot + nSlots > count) {
    throw new RangeError('The force chart requires consecutive slots inside the installed grappler count.')
  }
  if (!Number.isInteger(steps) || steps < 2) throw new RangeError('The force chart requires at least two sampling intervals.')
  if (![brakingStart, end].every(Number.isFinite) || brakingStart < start || brakingStart > end) {
    throw new RangeError('The force chart requires finite, ordered launch, braking and stop times.')
  }
  const p = key => params[key].value
  const radius = (p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad') +
    p('launcherMassDriverScrewThreadRadius')) / 2
  const omega = 2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond')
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
    const point = { time, total: 0, x: 0, y: 0, z: 0 }
    if (time >= launch.motion.screwEndTime || time === end) return point
    // atTime computes the whole nut once; use its pose arrays for every selected
    // slot instead of requesting and reconstructing a snapshot for each one.
    const sample = launch.atTime(time, firstSlot)
    const loadedFace = sample.forwardForce < 0 ? 1 : 0
    const { grapplerPoses, grapplerFaceMix, grapplerOffset, grapplerThreadPitch } = sample.poses
    const engagedSlots = grapplerPoses.reduce((total, pose, index) => total +
      (pose.attached && grapplerFaceMix[index] === loadedFace ? 1 : 0), 0)
    if (engagedSlots === 0 || sample.forwardForce === 0) return point
    const forwardForce = sample.forwardForce / (4 * engagedSlots)
    const faceAngleAt = r => screwProfileFaceAngle(profile, r,
      sample.poseSpeed / (omega * profile.tip), loadedFace === 1 ? 1 : -1)
    for (let slot = firstSlot; slot < firstSlot + nSlots; slot++) {
      const pose = grapplerPoses[slot], mix = grapplerFaceMix[slot]
      if (!pose.attached || mix !== loadedFace) continue
      const lift = pose.lift * p('adaptiveNutGrapplerPadLiftAwayDistance')
      const liftTheta = lift === 0 ? 0 : -(2 * mix - 1) * lift / grapplerOffset[slot].r *
        Math.sin(Math.atan(grapplerThreadPitch[slot]))
      const force = grapplerContactForce(params, { forwardForce, speed: sample.poseSpeed, radius,
        angle: pose.alpha + liftTheta, faceAngleAt })
      // Left/right mirroring and the opposite row reverse transverse signs.
      // Their four magnitudes match, so one pad represents this slot without
      // allowing vector cancellation or evaluating the same magnitudes four times.
      point.total += force.length() / nSlots
      point.x += Math.abs(force.x) / nSlots
      point.y += Math.abs(force.y) / nSlots
      point.z += Math.abs(force.z) / nSlots
    }
    return point
  })
  return { start, end, units: 'N', firstSlot, nSlots, points }
}
