import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { grapplerContactForce } from '../../src/launcher/grapplerStrength.js'
import { engineeringFlightFaceAngle } from '../../src/launcher/grapplerEngineeringProfile.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { screwStateAtDistance } from '../../src/launcher/rampMotion.js'
import { sampleGrapplerForceChart } from '../../src/launcher/grapplerForceChart.js'

const near = (actual, expected, tolerance = 1e-10) => assert.ok(
  Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`)

function fixture(operatingPoint = () => ({})) {
  const params = createParameterDefinitions()
  params.adaptiveNutNumGrapplers.value = 4
  const calls = []
  const launch = { endTime: 25, feederTime: 2, currentTime: 13, selectedSlot: 3,
    clock: { time: 13, paused: true },
    motion: { initialVelocity: 1, acceleration: 1, horizontalTime: 9, horizontalLength: 49.5,
      brakingStartTime: 10, screwEndTime: 20, samples: [] },
    nut: { facePlan: () => ({ groups: [{ start: 14, end: 15 }] }) },
    atTime(time, slot) {
      calls.push({ time, slot })
      const { forwardForce = time < 10 ? 8000 : -8000, attached = [true, true, true, true],
        mixes = attached.map(() => forwardForce < 0 ? 1 : 0),
        angles = [0.2, -0.3, 0.1, -0.1], speed = 1000,
        lift = attached.map(() => 0), threadPitch = attached.map(() => 2) } = operatingPoint(time)
      return { time, forwardForce, poseSpeed: speed, engagedSlots: 0,
        poses: {
          grapplerPoses: attached.map((attached, index) => ({ attached, alpha: angles[index], lift: lift[index] })),
          grapplerFaceMix: mixes,
          grapplerOffset: attached.map(() => ({ r: 0.45 })), grapplerThreadPitch: threadPitch,
        } }
    } }
  return { params, launch, calls }
}

function expectedMean(params, sample, firstSlot, nSlots) {
  const p = key => params[key].value
  const loadedFace = sample.forwardForce < 0 ? 1 : 0
  const radius = (p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad') +
    p('launcherMassDriverScrewThreadRadius')) / 2
  const engaged = sample.poses.grapplerPoses.filter((pose, slot) =>
    pose.attached && sample.poses.grapplerFaceMix[slot] === loadedFace).length
  const expected = { total: 0, x: 0, y: 0, z: 0 }
  for (let slot = firstSlot; slot < firstSlot + nSlots; slot++) {
    const pose = sample.poses.grapplerPoses[slot], mix = sample.poses.grapplerFaceMix[slot]
    const loaded = pose.attached && mix === loadedFace && engaged > 0
    const liftTheta = -(2 * mix - 1) * pose.lift * p('adaptiveNutGrapplerPadLiftAwayDistance') /
      sample.poses.grapplerOffset[slot].r * Math.sin(Math.atan(sample.poses.grapplerThreadPitch[slot]))
    for (const side of [-1, 1]) for (const row of [0, Math.PI]) {
      const force = grapplerContactForce(params, {
        forwardForce: loaded ? sample.forwardForce / (4 * engaged) : 0,
        speed: sample.poseSpeed, radius, angle: pose.alpha + liftTheta, side, row,
        faceAngleAt: r => engineeringFlightFaceAngle(params, r, sample.poseSpeed, mix > 0.5 ? 1 : -1),
      })
      expected.total += force.length() / (4 * nSlots)
      for (const axis of ['x', 'y', 'z']) expected[axis] += Math.abs(force[axis]) / (4 * nSlots)
    }
  }
  return expected
}

test('full-launch chart retains a dense braking grid and exact physical transition boundaries', () => {
  const { params, launch, calls } = fixture()
  launch.screwStartDistance = 4
  const result = sampleGrapplerForceChart(params, launch, { firstSlot: 1, nSlots: 2, steps: 8 })
  assert.deepEqual({ start: result.start, end: result.end, units: result.units, firstSlot: result.firstSlot,
    nSlots: result.nSlots }, { start: 0, end: 25, units: 'N', firstSlot: 1, nSlots: 2 })
  const times = result.points.map(point => point.time)
  assert.equal(times[0], 0)
  assert.equal(times.at(-1), 25)
  assert.deepEqual(times, [...new Set(times)].sort((a, b) => a - b))
  for (const time of [2, 9, 10, 12, 13, 20]) for (const delta of [-1e-7, 0, 1e-7]) {
    assert.ok(times.includes(time + delta), `Missing exact transition ${time + delta}`)
  }
  for (let step = 1; step < 8; step++) {
    assert.ok(times.includes(25 * step / 8), 'Retain the full-launch sampling grid')
    assert.ok(times.includes(10 + 15 * step / 8), 'Retain the original braking sampling resolution')
  }
  assert.ok(result.points.find(point => point.time === 20 - 1e-7).total > 0)
  for (const point of result.points.filter(point => point.time >= 20)) {
    assert.deepEqual(point, { time: point.time, total: 0, x: 0, y: 0, z: 0 })
  }
  assert.equal(calls.length, result.points.filter(point => point.time < 20).length)
  assert.equal(new Set(calls.map(call => call.time)).size, calls.length, 'Only one whole-nut pose evaluation per time')
  assert.ok(calls.every(call => call.slot === 1))
  assert.equal(launch.currentTime, 13)
  assert.equal(launch.selectedSlot, 3)
  assert.deepEqual(launch.clock, { time: 13, paused: true })
})

test('acceleration and braking use their respective loaded faces and preserve per-pad magnitudes', () => {
  const { params, launch } = fixture(time => ({
    forwardForce: time < 10 ? 8000 : -32000,
    mixes: time < 10 ? [0, 0, 1, 0] : [1, 1, 0, 1],
  }))
  const result = sampleGrapplerForceChart(params, launch, { firstSlot: 0, nSlots: 1, steps: 4 })
  const drive = result.points.find(point => point.time === 0)
  const brake = result.points.find(point => point.time === 10)
  assert.ok(drive.total > 0 && brake.total > 0)
  for (const point of [drive, brake]) {
    const expected = expectedMean(params, launch.atTime(point.time), 0, 1)
    for (const axis of ['total', 'x', 'y', 'z']) near(point[axis], expected[axis])
  }
  near(drive.y, 8000 / (4 * 3))
  near(brake.y, 32000 / (4 * 3))
  near(brake.total, 4 * drive.total)
})

test('mean component magnitudes match all four rendered pads and cannot cancel through mirroring', () => {
  const { params, launch } = fixture(() => ({ lift: [0, 0.3, 0, 0], angles: [0.4, -0.2, 0.1, 0] }))
  const result = sampleGrapplerForceChart(params, launch, { firstSlot: 0, nSlots: 3, steps: 2 })
  for (const point of result.points.filter(point => point.time < 20)) {
    const expected = expectedMean(params, launch.atTime(point.time), 0, 3)
    for (const axis of ['total', 'x', 'y', 'z']) near(point[axis], expected[axis])
    assert.ok(point.x > 0 && point.y > 0 && point.z > 0)
    assert.ok(point.total > Math.hypot(point.x, point.z), 'The total force includes the forward component')
  }
})

test('every installed loaded slot shares demand, while detached and wrong-face displayed pads average as zero', () => {
  const { params, launch } = fixture(() => ({ forwardForce: -8000,
    attached: [true, false, true, true], mixes: [1, 1, 0, 1] }))
  const point = sampleGrapplerForceChart(params, launch, { firstSlot: 1, nSlots: 3, steps: 2 }).points[0]
  const expected = expectedMean(params, launch.atTime(point.time), 1, 3)
  for (const axis of ['total', 'x', 'y', 'z']) near(point[axis], expected[axis])
  near(point.y, 8000 / (4 * 2) / 3)
  const detached = sampleGrapplerForceChart(params, launch, { firstSlot: 1, nSlots: 1, steps: 2 }).points[0]
  const wrongFace = sampleGrapplerForceChart(params, launch, { firstSlot: 2, nSlots: 1, steps: 2 }).points[0]
  assert.deepEqual(detached, { time: 0, total: 0, x: 0, y: 0, z: 0 })
  assert.deepEqual(wrongFace, detached)
})

test('no force or no supporting grapplers yields a finite zero chart', () => {
  for (const state of [{ forwardForce: 0 }, { attached: [false, false, false, false] }]) {
    const { params, launch } = fixture(() => state)
    const result = sampleGrapplerForceChart(params, launch, { steps: 2 })
    for (const point of result.points) assert.deepEqual(point, { time: point.time, total: 0, x: 0, y: 0, z: 0 })
  }
})

test('real Hawaii traces include acceleration and braking, match displayed pad means, and retain both zero-load tails', () => {
  const definitions = createParameterDefinitions()
  applyPreset('toMarsHawaii', definitions, {})
  const params = new ParameterStore(definitions).derived
  const launch = createGrapplerLaunchPlayback(params)
  const firstSlot = Math.floor(params.adaptiveNutNumGrapplers.value / 2), nSlots = 3
  const options = { firstSlot, nSlots, steps: 32 }
  const result = sampleGrapplerForceChart(params, launch, options)
  assert.equal(result.start, 0)
  assert.equal(result.end, launch.endTime)
  assert.ok(result.points.some(point => point.time < launch.motion.brakingStartTime && point.total > 0),
    'Plot nonzero attractive force while the entire launch train accelerates')
  assert.ok(result.points.some(point => point.time >= launch.motion.brakingStartTime && point.total > 0),
    'Plot nonzero attractive force while the nut brakes')
  const entry = screwStateAtDistance(launch.motion, launch.screwStartDistance).t
  assert.ok(result.points.some(point => point.time === entry), 'Retain exact physical screw entry')
  for (const point of result.points.filter(point => point.time < entry)) {
    assert.deepEqual(point, { time: point.time, total: 0, x: 0, y: 0, z: 0 })
  }
  for (const point of result.points.filter(point => point.time < launch.motion.screwEndTime)) {
    const expected = expectedMean(params, launch.atTime(point.time, firstSlot), firstSlot, nSlots)
    for (const axis of ['total', 'x', 'y', 'z']) near(point[axis], expected[axis])
  }
  for (const point of result.points.filter(point => point.time >= launch.motion.screwEndTime)) {
    assert.deepEqual(point, { time: point.time, total: 0, x: 0, y: 0, z: 0 })
  }
  assert.deepEqual(sampleGrapplerForceChart(params, launch, options), result, 'Sampling must be deterministic after random seeks')
})

test('invalid slot selections, sample counts and launch or braking ranges fail explicitly', () => {
  const { params, launch } = fixture()
  for (const options of [{ firstSlot: -1 }, { firstSlot: 0.5 }, { firstSlot: 4 }, { nSlots: 0 },
    { nSlots: 5 }, { firstSlot: 3, nSlots: 2 }, { steps: 1 }, { steps: 2.5 }, { steps: Infinity }]) {
    assert.throws(() => sampleGrapplerForceChart(params, launch, options), RangeError)
  }
  for (const start of [NaN, -1, 30]) {
    assert.throws(() => sampleGrapplerForceChart(params,
      { ...launch, motion: { ...launch.motion, brakingStartTime: start } }), RangeError)
  }
  for (const endTime of [NaN, -1, Infinity]) {
    assert.throws(() => sampleGrapplerForceChart(params, { ...launch, endTime }), RangeError)
  }
})
