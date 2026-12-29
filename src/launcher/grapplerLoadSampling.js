import { screwStateAtDistance, screwStateAtTime } from './rampMotion.js'
import { estimateGrapplerStrength } from './grapplerStrength.js'
import { GrapplerEstimateError } from './GrapplerEstimateError.js'

// One load/pose source for production engineering and inspection charts.
export function productionGrapplerLoadAt(params,launcher,nut,time) {
  const motion=launcher.screwMotion
  const trainMass = ['launcherAdaptiveNutMass', 'launchSledMass', 'launchVehicleEmptyMass', 'launchVehiclePayloadMass',
    'launchVehiclePropellantMass'].reduce((sum, key) => sum + params[key].value, 0)
  const nutMass = params.launcherAdaptiveNutMass.value
  const state = screwStateAtTime(motion, time)
  const braking = time >= motion.brakingStartTime
  const acceleration = braking ? -launcher.adaptiveNutBrakingProfile.brakingAt(time - motion.brakingStartTime)
    : time <= motion.horizontalTime ? motion.acceleration : launcher.rampProfile.atTime(time - motion.horizontalTime).forward
  const forwardForce = (braking ? nutMass : trainMass) * acceleration
  // Launch zero starts after its feeder transit; screw phase uses the global launch clock.
  const globalTime = time + launcher.timeWithinFeederRail
  const preparing=state.s<(nut.screwStartDistance??0)
  const poseDistance=preparing?nut.screwStartDistance:state.s
  const poseSpeed=preparing?screwStateAtDistance(motion,poseDistance).v:state.v
  const onScrews=!preparing&&(motion.screwEndDistance===undefined||state.s<motion.screwEndDistance)&&
    (nut.threadLayout?.flightsAt(state.s+nut.initialDistance)??1)>0
  const poses = nut.grapplerStateAt(poseDistance, (globalTime * nut.screwRevolutionsPerSecond) % 1,
    globalTime, 0, onScrews||preparing, poseSpeed)
  if(preparing)poses.grapplerPoses.forEach(pose=>{pose.attached=false})
  return {state,braking,forwardForce:preparing||time>=motion.screwEndTime?0:forwardForce,poses,poseSpeed,globalTime}
}

export function sampleGrapplerLoads(params, launcher, nut, steps = 256) {
  const motion = launcher.screwMotion
  if (!motion || !launcher.rampProfile || !launcher.adaptiveNutBrakingProfile) {
    throw new GrapplerEstimateError('Grappler strength estimation requires the solved launch ramp and nut braking profiles.')
  }
  if (!Number.isInteger(steps) || steps < 2) throw new Error('Grappler load sampling requires at least two intervals.')
  const start = screwStateAtDistance(motion, nut.screwStartDistance).t
  const end = motion.screwEndTime
  const times = new Set([start, end, motion.horizontalTime, motion.brakingStartTime])
  // Include solver knots and a fixed grid. This is a sampled peak, not a continuous-time guarantee.
  for (const sample of motion.samples) if (sample.t >= start && sample.t <= end) times.add(sample.t)
  for (let i = 0; i <= steps; i++) times.add(start + (end - start) * i / steps)
  const samples = []
  for (const time of [...times].filter(t => t >= start && t <= end).sort((a, b) => a - b)) {
    const {state,braking,forwardForce,poses}=productionGrapplerLoadAt(params,launcher,nut,time)
    if(forwardForce===0)continue
    const engaged = []
    poses.grapplerPoses.forEach((pose, i) => {
      const mix = poses.grapplerFaceMix[i]
      if (pose.attached && (braking ? mix === 1 : mix === 0)) {
        const offset = poses.grapplerOffset[i]
        engaged.push({ index: i, radius: offset.r, angle: pose.alpha, y: offset.y })
      }
    })
    samples.push({ time, forwardForce, speed: state.v, engaged })
  }
  return samples
}

export function grapplerStrengthReport(params, launcher, nut, specs) {
  delete specs.grapplerAccelerationPeakPadForwardForce
  delete specs.grapplerDecelerationPeakPadForwardForce
  const report = estimateGrapplerStrength(params, sampleGrapplerLoads(params, launcher, nut))
  const metrics = {
    adaptiveNutEstimatedMassPerGrapplerPad: [report.massPerPad, 'kg'],
    adaptiveNutEstimatedMassPerGrapplerSlot: [report.massPerSlot, 'kg'],
    adaptiveNutEstimatedGrapplerHardwareMass: [report.totalGrapplerMass, 'kg'],
    adaptiveNutGrapplerRequiredArmRadius: [Math.max(...report.envelope.flatMap(bank => bank.arms.map(arm => arm.radius))), 'm'],
    adaptiveNutGrapplerRequiredPostRadius: [Math.max(...report.envelope.map(bank => bank.post.radius)), 'm'],
    adaptiveNutGrapplerLoadSampleCount: [report.sampleCount, ''],
  }
  for (const [phase, peak] of Object.entries(report.phases)) {
    if (!peak) throw new GrapplerEstimateError(`No loaded ${phase} samples were available for the grappler estimate.`)
    const prefix = phase === 'acceleration' ? 'grapplerAcceleration' : 'grapplerDeceleration'
    metrics[prefix + 'PeakPadForce'] = [peak.force.length(), 'N']
    metrics[prefix + 'PeakPadRightwardForce'] = [peak.force.x, 'N']
    metrics[prefix + 'PeakPadUpwardForce'] = [peak.force.z, 'N']
    metrics[prefix + 'PeakTime'] = [peak.time, 's']
    metrics[prefix + 'PeakEngagedSlots'] = [peak.engagedSlots, '']
    metrics[prefix + 'PeakSide'] = [peak.side, '']
    metrics[prefix + 'PeakRow'] = [peak.row === 0 ? 1 : -1, '']
    metrics[prefix + 'RequiredArmRadius'] = [Math.max(...peak.arms.map(arm => arm.radius)), 'm']
    metrics[prefix + 'PeakArmBendingMoment'] = [Math.max(...peak.arms.map(arm => arm.bendingMoment)), 'N*m']
  }
  for (const [key, [value, units]] of Object.entries(metrics)) specs[key] = { value, units }
  return { report, metrics }
}
