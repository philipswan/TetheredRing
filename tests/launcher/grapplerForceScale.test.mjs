import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { grapplerContactForce } from '../../src/launcher/grapplerStrength.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { sampleGrapplerPeakForce } from '../../src/launcher/grapplerForceScale.js'

const near = (actual, expected, tolerance = 1e-10) => assert.ok(
  Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`)
const params = createParameterDefinitions()
const radius = (params.launcherMassDriverScrewShaftOuterRadius.value + params.adaptiveNutShaftToGrapplerPad.value +
  params.launcherMassDriverScrewThreadRadius.value) / 2

function fixture(operatingPoint = () => ({})) {
  const calls = []
  const launch = { endTime: 25, feederTime: 0, screwStartDistance: 0,
    motion: { initialVelocity: 1, acceleration: 1, horizontalTime: 9, horizontalLength: 49.5,
      brakingStartTime: 10, screwEndTime: 20, samples: [] },
    currentTime: 7, selectedSlot: 4, nut: { facePlan: () => null },
    atTime(time) {
      calls.push(time)
      const { forwardForce = 8000, speed = 1000, attached = [true, true, true, true],
        mixes = attached.map(() => forwardForce < 0 ? 1 : 0) } = operatingPoint(time)
      return { forwardForce, speed, poseSpeed: speed, engagedSlots: 0,
        pose: { attached: false }, poses: {
          grapplerPoses: attached.map((attached, index) => ({ attached, alpha: index })),
          grapplerFaceMix: mixes,
        } }
    } }
  return { launch, calls }
}
const expectedForce = (forwardForce, speed, count) => grapplerContactForce(params, {
  forwardForce: forwardForce / (4 * count), speed, radius,
}).length()

test('peak uses full 3D force at the same nominal contact radius as the displayed arrows', () => {
  const { launch } = fixture()
  const result = sampleGrapplerPeakForce(params, launch, { start: 1, end: 8, steps: 4, refinements: 0 })
  const contactForce = grapplerContactForce(params, { forwardForce: 500, speed: 1000, radius })
  near(result.maxForce, contactForce.length())
  assert.ok(result.maxForce > contactForce.clone().setY(0).length())
  assert.equal(result.engagedSlots, 4)
})

test('force normalization follows the shot window and excludes loads outside it', () => {
  const { launch } = fixture(time => ({ forwardForce: time < 10 ? 8000 : -32000 }))
  const drive = sampleGrapplerPeakForce(params, launch, { start: 1, end: 8, steps: 4 })
  const brake = sampleGrapplerPeakForce(params, launch, { start: 12, end: 19, steps: 4 })
  near(drive.maxForce, expectedForce(8000, 1000, 4))
  near(brake.maxForce, expectedForce(-32000, 1000, 4))
  near(brake.maxForce, 4 * drive.maxForce)
  assert.ok(drive.time >= 1 && drive.time <= 8)
  assert.ok(brake.time >= 12 && brake.time <= 19)
})

test('all attached slots on the loaded face share demand even when the selected slot is detached', () => {
  const { launch } = fixture(() => ({ attached: [false, true, true, true], mixes: [0, 0, 1, 0] }))
  const result = sampleGrapplerPeakForce(params, launch, { start: 2, end: 3, steps: 2 })
  near(result.maxForce, expectedForce(8000, 1000, 2))
  assert.equal(result.engagedSlots, 2)
})

test('phase boundaries and one-sided handoff samples retain brief bank-release peaks', () => {
  const { launch } = fixture(time => ({
    attached: time > 12 && time < 12 + 1e-6 ? [true, false, false, false] : [true, true, true, true],
  }))
  launch.nut.facePlan = () => ({ groups: [{ start: 12, end: 12 + 1e-6 }] })
  const result = sampleGrapplerPeakForce(params, launch, { start: 11, end: 13, steps: 2, refinements: 0 })
  near(result.maxForce, expectedForce(8000, 1000, 1))
  assert.ok(result.time > 12 && result.time < 12 + 1e-6)
  const boundary = fixture(time => ({ forwardForce: time === 10 ? -40000 : 8000 }))
  near(sampleGrapplerPeakForce(params, boundary.launch, { start: 9.1, end: 10.9, steps: 3 }).maxForce,
    expectedForce(-40000, 1000, 4))
})

test('empty and electromagnetic windows return zero without advancing or sampling the launch', () => {
  const { launch, calls } = fixture()
  launch.screwStartDistance = 7.5 // The physical screw begins at t=3.
  const before = sampleGrapplerPeakForce(params, launch, { start: 0, end: 2 })
  const after = sampleGrapplerPeakForce(params, launch, { start: 20, end: 25 })
  assert.equal(before.maxForce, 0)
  assert.equal(after.maxForce, 0)
  assert.equal(before.time, null)
  assert.equal(after.sampleCount, 0)
  assert.deepEqual(calls, [])
})

test('sampling does not depend on or change the current frame and selected display slot', () => {
  const { launch } = fixture(time => ({ speed: 1000 + time * 10 }))
  const options = { start: 3, end: 8, steps: 8 }
  const first = sampleGrapplerPeakForce(params, launch, options)
  assert.equal(launch.currentTime, 7)
  launch.currentTime = 24
  launch.selectedSlot = 100
  assert.deepEqual(sampleGrapplerPeakForce(params, launch, options), first)
  assert.equal(launch.currentTime, 24)
  assert.equal(launch.selectedSlot, 100)
})

test('refinement improves a peak between coarse samples while keeping posing work bounded', () => {
  const { launch } = fixture(time => ({ speed: 100 + 1000 * Math.exp(-(((time - 4.3219) / 0.6) ** 2)) }))
  const coarse = sampleGrapplerPeakForce(params, launch, { start: 0, end: 8, steps: 8, refinements: 0 })
  const refined = sampleGrapplerPeakForce(params, launch, { start: 0, end: 8, steps: 8, refinements: 3 })
  assert.ok(refined.maxForce > coarse.maxForce)
  assert.ok(Math.abs(refined.time - 4.3219) < 0.05)
  launch.motion.samples = Array.from({ length: 10000 }, (_, index) => ({ t: index / 500 }))
  const bounded = sampleGrapplerPeakForce(params, launch)
  assert.ok(bounded.sampleCount < 300, `${bounded.sampleCount} pose evaluations`)
})

test('window validation, launch clamping and single-time windows are explicit', () => {
  const { launch } = fixture()
  for (const options of [{ start: 2, end: 1 }, { start: NaN }, { end: Infinity },
    { steps: 1 }, { steps: 2.5 }, { refinements: -1 }, { refinements: 7 }]) {
    assert.throws(() => sampleGrapplerPeakForce(params, launch, options), RangeError)
  }
  const clamped = sampleGrapplerPeakForce(params, launch, { start: -5, end: 30, steps: 2 })
  assert.equal(clamped.start, 0)
  assert.equal(clamped.end, 25)
  const single = sampleGrapplerPeakForce(params, launch, { start: 4, end: 4 })
  assert.equal(single.time, 4)
  assert.equal(single.sampleCount, 1)
  near(single.maxForce, expectedForce(8000, 1000, 4))
})

test('a real Hawaii shot window reproduces its reported peak without changing production poses', () => {
  const definitions = createParameterDefinitions()
  applyPreset('toMarsHawaii', definitions, {})
  const actualParams = new ParameterStore(definitions).derived
  const launch = createGrapplerLaunchPlayback(actualParams)
  const time = launch.motion.horizontalTime - 0.1
  const before = launch.atTime(time, 0)
  const result = sampleGrapplerPeakForce(actualParams, launch, {
    start: launch.motion.horizontalTime - 0.5, end: launch.motion.horizontalTime, steps: 8, refinements: 1,
  })
  const after = launch.atTime(time, 0)
  assert.deepEqual(after.pose, before.pose)
  assert.deepEqual(after.offset, before.offset)
  const peak = launch.atTime(result.time, 0)
  const actualRadius = (actualParams.launcherMassDriverScrewShaftOuterRadius.value +
    actualParams.adaptiveNutShaftToGrapplerPad.value + actualParams.launcherMassDriverScrewThreadRadius.value) / 2
  near(result.maxForce, grapplerContactForce(actualParams, {
    forwardForce: peak.forwardForce / (4 * peak.engagedSlots), speed: peak.poseSpeed, radius: actualRadius,
  }).length())
  assert.ok(result.maxForce > 0)
})
