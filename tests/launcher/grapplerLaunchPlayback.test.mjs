import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { screwStateAtTime } from '../../src/launcher/rampMotion.js'
import { threadTime, threadSpeed } from '../../src/launcher/launcherPhysics.js'

const definitions = createParameterDefinitions()
applyPreset('toMarsHawaii', definitions, {})
const params = new ParameterStore(definitions).derived
const playback = createGrapplerLaunchPlayback(params)
const { motion } = playback
const p = key => params[key].value
const near = (actual, expected, tolerance = 1e-7) => assert.ok(
  Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`)
const entryTime = (p('launcherMassDriver2InitialVelocity') - p('launcherMassDriver1InitialVelocity')) /
  p('launchVehicleMassDriverForwardAcceleration')
const count = playback.nut.adaptiveNutNumGrapplers
const middle = Math.floor(count / 2)
const snapshot = sample => ({
  time: sample.time, distance: sample.distance, speed: sample.speed, phase: sample.phase,
  forwardForce: sample.forwardForce, engagedSlots: sample.engagedSlots,
  offsets: sample.poses.grapplerOffset.map(offset => ({ r: offset.r, theta: offset.θ, y: offset.y })),
  poses: sample.poses.grapplerPoses, mix: sample.poses.grapplerFaceMix,
  window: sample.screwWindow,
})

test('Hawaii playback spans both horizontal stages, screw braking and the complete electromagnetic tail', () => {
  assert.ok(entryTime > 0 && entryTime < motion.horizontalTime)
  assert.ok(motion.horizontalTime < motion.brakingStartTime)
  assert.ok(motion.brakingStartTime < motion.screwEndTime)
  assert.ok(motion.screwEndTime < playback.endTime)
  near(playback.endTime, motion.duration)
  near(playback.atTime(0).speed, p('launcherMassDriver1InitialVelocity'))
  near(playback.atTime(entryTime).speed, p('launcherMassDriver2InitialVelocity'))
  near(playback.atTime(motion.horizontalTime).speed, p('launcherMassDriverExitVelocity'))
  near(playback.atTime(motion.screwEndTime).speed, p('adaptiveNutElectromagneticBrakingEntrySpeed'), 1e-5)
  const stopped = playback.atTime(playback.endTime)
  assert.equal(stopped.phase, 'stopped')
  assert.equal(stopped.speed, 0)
  assert.equal(stopped.forwardForce, 0)
  near(stopped.distance, motion.samples.at(-1).s)
})

test('entry preparation uses current motion without claiming magnetic propulsion', () => {
  const sample = playback.atTime(entryTime / 2, middle)
  assert.equal(sample.phase, 'preparation')
  near(sample.poseDistance, sample.distance)
  near(sample.poseSpeed, sample.speed)
  assert.equal(sample.forwardForce,0)
  assert.equal(sample.engagedSlots, 0)
  assert.ok(sample.poses.grapplerPoses.every(pose => !pose.attached))
  near(sample.globalTime, sample.time + playback.feederTime)
})

test('center pad engages on physical entry before the nut rear reaches the screws',()=>{
  const before=playback.atTime(26.233333333333334-25,middle)
  const reported=playback.atTime(26.26666666666667-25,middle)
  assert.equal(before.poses.grapplerPoses[middle].attached,false)
  assert.equal(reported.poses.grapplerPoses[middle].attached,true)
  assert.equal(reported.poses.grapplerPoses[0].attached,false)
  assert.equal(reported.forwardForce,0)
  assert.ok(reported.distance<playback.screwStartDistance)
  const slotDistance=middle*p('adaptiveNutGrapplerLength')/count
  const boundary=playback.screwStartDistance-slotDistance
  const t=(-p('launcherMassDriver1InitialVelocity')+Math.sqrt(p('launcherMassDriver1InitialVelocity')**2+
    2*p('launchVehicleMassDriverForwardAcceleration')*boundary))/p('launchVehicleMassDriverForwardAcceleration')
  const a=playback.atTime(t-1e-6,middle).poses.grapplerPoses[middle]
  const b=playback.atTime(t+1e-6,middle).poses.grapplerPoses[middle]
  assert.equal(a.attached,false);assert.equal(b.attached,true)
  for(const key of ['lift','raise','neutral','alpha'])near(a[key],b[key],1e-4)
})

test('short cycles stay parked through entry and the braking tail, including on rewind', () => {
  assert.equal(p('adaptiveNutGrapplerMinimumGripTime'), 1)
  const parked = { lift: 1, raise: 1, neutral: 1, alpha: 0, attached: false }
  for (const t of [1.286683333, 1.5, 1.875]) {
    const { poses } = playback.atTime(t)
    assert.equal(poses.grapplerPoses[middle].attached, true)
    for (const i of [middle - 1, middle + 1]) assert.deepEqual(poses.grapplerPoses[i], parked)
  }
  // The first eligible handover comes from the other set of four flights.
  // Start moving from park, then stay on that flight for at least a second.
  const starting = playback.atTime(2, middle - 1).pose
  assert.ok(!starting.attached && starting.raise > 0 && starting.alpha !== 0)
  for (const t of [2.6, 3.8334433333332747, 2.6]) {
    const { poses } = playback.atTime(t)
    for (const i of [middle - 1, middle + 1]) {
      assert.equal(poses.grapplerThreadStarts[i], 8)
      const pose = poses.grapplerPoses[i]
      assert.ok(pose.attached)
      const flight = (pose.alpha - poses.grapplerOffset[i].θ) * 8 / (2 * Math.PI)
      near(flight, Math.round(flight))
    }
  }
  // Slot 351 finishes its accepted braking grip, then skips the next cycle.
  for (const t of [170, 170.5, 171, 170.5, 170]) {
    const { pose } = playback.atTime(t, middle - 2)
    if (t === 170) assert.ok(pose.attached)
    else assert.deepEqual(pose, parked)
  }
})

test('drive and brake loads use solved proper acceleration and the correct accelerated mass', () => {
  const drive = playback.atTime(motion.horizontalTime / 2, middle)
  const trainMass = ['launcherAdaptiveNutMass', 'launchSledMass', 'launchVehicleEmptyMass',
    'launchVehiclePayloadMass', 'launchVehiclePropellantMass'].reduce((sum, key) => sum + p(key), 0)
  assert.equal(drive.phase, 'acceleration')
  assert.ok(drive.engagedSlots > 0)
  near(drive.forwardForce, trainMass * motion.acceleration)
  const time = (motion.brakingStartTime + motion.screwEndTime) / 2
  const brake = playback.atTime(time, middle)
  assert.equal(brake.phase, 'deceleration')
  assert.ok(brake.forwardForce < 0 && brake.engagedSlots > 0)
  near(brake.forwardForce, -p('launcherAdaptiveNutMass') * playback.braking.brakingAt(time - motion.brakingStartTime))
  assert.ok(brake.poses.grapplerPoses.some((pose, index) => pose.attached && brake.poses.grapplerFaceMix[index] === 1))
})

test('selected slot exposes exactly the production planner snapshot', () => {
  const time = motion.horizontalTime + 0.7
  const sample = playback.atTime(time, middle)
  const expected = playback.nut.grapplerStateAt(sample.poseDistance,
    (sample.globalTime * p('launcherMassDriverScrewRevolutionsPerSecond')) % 1,
    sample.globalTime, 0, true, sample.poseSpeed)
  assert.deepEqual(sample.pose, expected.grapplerPoses[middle])
  assert.deepEqual(sample.offset, expected.grapplerOffset[middle])
  assert.equal(sample.faceMix, expected.grapplerFaceMix[middle])
  assert.equal(sample.threadPitch, expected.grapplerThreadPitch[middle])
  assert.equal(sample.threadStarts, expected.grapplerThreadStarts[middle])
})

test('the displayed two-metre screw window follows the selected slot and clips at physical ends', () => {
  const time = motion.horizontalTime / 2
  const first = playback.atTime(time, 0), last = playback.atTime(time, count - 1)
  near(first.screwWindow.length, 2)
  near(first.screwWindow.centre, first.distance + first.offset.y)
  assert.ok(last.slotDistance > first.slotDistance)
  assert.ok(last.screwWindow.centre > first.screwWindow.centre)
  near(last.slotDistance - first.slotDistance, (count - 1) * p('adaptiveNutGrapplerLength') / count)
  const entry = playback.atTime(entryTime, 0)
  near(entry.screwWindow.start, playback.screwStartDistance)
  assert.ok(entry.screwWindow.length > 0 && entry.screwWindow.length < 2)
  const handoff = playback.atTime(motion.screwEndTime, 0)
  near(handoff.screwWindow.end, motion.screwEndDistance)
  assert.ok(handoff.screwWindow.length > 0 && handoff.screwWindow.length < 2)
  assert.equal(playback.atTime(playback.endTime, 0).screwWindow, null)
})

test('electromagnetic braking continues after the screws end with the pads parked', () => {
  const sample = playback.atTime((motion.screwEndTime + playback.endTime) / 2, middle)
  assert.equal(sample.phase, 'electromagnetic')
  assert.ok(sample.speed > 0 && sample.speed < motion.screwEndSpeed)
  assert.equal(sample.forwardForce, 0)
  assert.equal(sample.engagedSlots, 0)
  assert.ok(sample.poses.grapplerPoses.every(pose =>
    !pose.attached && pose.lift === 1 && pose.raise === 1 && pose.neutral === 1))
})

test('geometry phase uses the actual braking branch rather than the horizontal inverse of speed', () => {
  const sample = playback.atTime((motion.brakingStartTime + motion.screwEndTime) / 2, middle)
  const distance = sample.contact.centre
  const bodyCentre = p('adaptiveNutBodyLength') / 2
  near(sample.contact.phaseAt(distance), 2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond') *
    threadTime(distance, motion.initialVelocity, bodyCentre, motion.acceleration, motion))
  near(sample.contact.speedAt(distance), Math.abs(threadSpeed(distance,
    motion.initialVelocity, bodyCentre, motion.acceleration, motion)))
  const horizontalInverse = (sample.speed ** 2 - motion.initialVelocity ** 2) / (2 * motion.acceleration)
  assert.ok(Math.abs(sample.distance - horizontalInverse) > 1000)
  assert.ok(sample.contact.span > 0)
})

test('advancing and random seeking reproduce the same production poses on rewind', () => {
  const times = [0, entryTime + 0.2, motion.horizontalTime / 2, motion.horizontalTime + 0.5,
    motion.brakingStartTime + 0.5, motion.screwEndTime + 0.2, playback.endTime]
  const expected = times.map(time => snapshot(playback.atTime(time, middle)))
  for (let index = 1; index < expected.length; index++) assert.ok(expected[index].distance > expected[index - 1].distance)
  for (const index of [6, 0, 4, 2, 5, 1, 3, 0]) {
    assert.deepEqual(snapshot(playback.atTime(times[index], middle)), expected[index])
  }
})

test('time clamps to launch bounds and invalid slot selections fail explicitly', () => {
  assert.deepEqual(snapshot(playback.atTime(-10, 0)), snapshot(playback.atTime(0, 0)))
  assert.deepEqual(snapshot(playback.atTime(playback.endTime + 100, 0)), snapshot(playback.atTime(playback.endTime, 0)))
  for (const time of [NaN, Infinity, -Infinity]) assert.throws(() => playback.atTime(time), /finite/)
  for (const slot of [-1, count, 0.5, NaN, Infinity]) assert.throws(() => playback.atTime(0, slot), RangeError)
  near(playback.atTime(50).distance, screwStateAtTime(motion, 50).s)
})

test('overhead recovery uses the production unloaded equal-force braking model',()=>{
 const definitions=createParameterDefinitions();applyPreset('toMarsHawaii',definitions,{})
 const p=new ParameterStore(definitions).derived
 p.launcherArchitecture.value=1
 const overhead=createGrapplerLaunchPlayback(p)
 const mass=p.launcherAdaptiveNutMass.value
 const loaded=mass+p.launchSledMass.value+p.launchVehicleEmptyMass.value+p.launchVehiclePayloadMass.value+p.launchVehiclePropellantMass.value
 near(overhead.braking.deceleration*mass,loaded*overhead.motion.acceleration,1e-6)
 assert.ok(overhead.recovery,'production recovery route is present')
 const peakTime=overhead.motion.brakingStartTime+overhead.braking.rampTime+overhead.braking.holdTime/2
 near(overhead.atTime(peakTime).forwardForce,-loaded*overhead.motion.acceleration,1e-6)
 p.launcherArchitecture.value=0
 const shared=createGrapplerLaunchPlayback(p)
 assert.equal(shared.recovery,null)
 assert.notEqual(shared.braking.deceleration,overhead.braking.deceleration)
})
