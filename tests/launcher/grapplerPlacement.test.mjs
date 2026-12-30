import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SledGrapplerPlacementInfo } from '../../src/launcher/SledGrapplerGeometry.js'
import { GrapplerLatticePlan } from '../../src/launcher/grapplerLattice.js'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import {
  grapplerPose, grapplerSequencingModes, originalGrapplerPose,
  originalConstantRateSwitchoverSignal,grapplerRepositionTiming,gripTimeBoundary,gripCycleAllowed,
} from '../../src/launcher/grapplerPlacement.js'

const duration = 0.6
const close = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`)
const infoAt = (rate, away, n = 8) => ({
  engageable: true,
  rotationRate: rate,
  rotationAway: away,
  maxRotationAway: 0.5 / n,
  launchSledGrapplerMaxRangeOfMotion: 0.5,
  offset: { θ: 2 * Math.PI * away },
})
const pose = (info) => grapplerPose(grapplerSequencingModes.OriginalConstantRate, {
  info, switchoverTime: duration, padLiftPortion: 0.1, padTwistPortion: 0.1,
})

test('minimum grip time is strict and the decision changes only at a cycle boundary', () => {
  const exact = gripTimeBoundary(() => ({ holdingTime: 1 }), 0, 10, false, 1)
  assert.equal(exact.always, false)
  for (const braking of [false, true]) for (const direction of [-1, 1]) {
    // The forecast crosses one second at t=5, halfway through the cycle [4,6].
    const contactTurns = t => direction * .125 * (t - 5)
    const boundary = gripTimeBoundary(t => ({
      holdingTime: 1 + (braking ? 5 - t : t - 5) / 10, halfDuration: .2,
      limit: .125, start: .1, turns: contactTurns(t), direction,
    }), 0, 10, braking, 1)
    const allowed = t => {
      const turns = contactTurns(t)
      return gripCycleAllowed(boundary, braking, t, { contactTurns },
        { limit: .125, away: turns - .25 * Math.round(turns / .25) })
    }
    for (const t of [4.01, 4.99, 5.01, 5.99, 6.01, 6.9, 5.5, 4.5]) {
      assert.equal(allowed(t), t < 6 ? braking : !braking)
    }
  }
})

test('lift and untwist take their action times independently of flight count and grip cycle duration', () => {
  for (const n of [2, 4, 8]) {
    // Both ends and the middle: opposite drift directions and widely different drift magnitudes.
    for (const rate of [-0.08, -0.02, -0.001, 0.001, 0.02, 0.08]) {
      const speed = Math.abs(rate), limit = 0.5 / n
      for (const side of [-1, 1]) {
        const timing=grapplerRepositionTiming(infoAt(rate,0,n),duration)
        close(timing.cycleTime,2*limit/speed)
        close(timing.halfDuration*timing.liftPortion,.03)
        close(timing.halfDuration*timing.twistPortion,.03)
        close(originalConstantRateSwitchoverSignal(infoAt(rate,side*timing.start,n),duration),0)
        for(const [elapsed,lift,neutral] of [[.015,.5,0],[.03,1,0],[.045,1,.5],[.06,1,1]]){
          const actual=pose(infoAt(rate,side*(timing.start+elapsed*speed),n))
          close(actual.lift,lift,1e-8);close(actual.neutral,neutral,1e-8)
          assert.equal(actual.attached,false)
        }
      }
    }
  }
})

test('the signal reverses symmetrically after handover without using a schedule', () => {
  const rate = 0.05, limit = 0.5 / 8, b = duration / 2
  for (const t of [0, 0.03, 0.1, 0.2, b]) {
    const before = infoAt(rate, limit - rate * t)
    const after = infoAt(rate, -limit + rate * t)
    close(originalConstantRateSwitchoverSignal(before, duration), originalConstantRateSwitchoverSignal(after, duration))
    if (t === 0) {
      close(pose(before).alpha, 0)
      close(pose(after).alpha, 0)
    }
  }
})

test('offset pad faces shift the hop without a pause or a change of swing speed', () => {
  const range = .125, speed = 2 * Math.PI * range / (.8 * duration / 2)
  for (const rate of [-.2, -.001, .001, .2]) for (const bias of [-.014, .014]) {
    const stateAt = seconds => {
      // The underlying thread wraps before or after the actual pad handover.
      const raw = range - bias + rate * seconds
      const info = infoAt(rate, raw - .25 * Math.round(raw / .25), 4)
      info.launchSledGrapplerMaxRangeOfMotion = range
      info.offset.θ += 2 * Math.PI * bias
      return info
    }
    const timing = grapplerRepositionTiming(stateAt(0), duration)
    close(timing.holdingTime + 2 * timing.halfDuration, timing.cycleTime)
    for (const sign of [-1, 1]) {
      assert.ok(pose(stateAt(sign * (timing.halfDuration + .001))).attached)
      for (const fraction of [0, .001, .25, .5, .75, 1]) {
        const t = sign * fraction * (timing.halfDuration - .06)
        const pad = pose(stateAt(t))
        close(pad.alpha, -Math.sign(rate) * t * speed, 1e-8)
        assert.equal(pad.attached, false)
      }
    }
  }
})

test('unengageable or too-fast grapplers stay retracted rather than shortening the hop', () => {
  for (const rate of [2, -2, 10]) {
    const p = pose(infoAt(rate, 0))
    assert.deepEqual(p, { lift: 1, raise: 1, neutral: 1, alpha: 0, attached: false })
  }
  assert.deepEqual(pose({ ...infoAt(0.01, 0), engageable: false }),
    { lift: 1, raise: 1, neutral: 1, alpha: 0, attached: false })
})

test('stationary grapplers remain attached within their mechanical range', () => {
  assert.equal(pose(infoAt(0, 0.02)).attached, true)
  const info = { ...infoAt(0, 0.04), launchSledGrapplerMaxRangeOfMotion: 0.03 }
  assert.equal(pose(info).attached, false)
})

test('a tighter mechanical range starts the switchover earlier', () => {
  const info = { ...infoAt(0.01, 0.03), launchSledGrapplerMaxRangeOfMotion: 0.03 }
  assert.ok(originalConstantRateSwitchoverSignal(info, duration)>0)
  for(let j=0;j<=100;j++){
    const away=-info.maxRotationAway+2*info.maxRotationAway*j/100
    const state={...infoAt(.01,away),launchSledGrapplerMaxRangeOfMotion:.03}
    assert.ok(Math.abs(pose(state).alpha)<=.03*2*Math.PI+1e-9)
  }
})

test('the unchanged Original mode still uses its supplied position-based signal', () => {
  const info = { ...infoAt(0.08, 0.04), switchoverSignal: 0.15 }
  assert.deepEqual(grapplerPose(grapplerSequencingModes.Original, {
    info, padLiftPortion: 0.1, padTwistPortion: 0.1,
  }), originalGrapplerPose(info, 0.1, 0.1))
})

test('the saved scheduled mode delegates to the incoming lattice plan, including its output object', () => {
  assert.equal(grapplerSequencingModes.Scheduled, 'scheduled')
  const definitions = createParameterDefinitions()
  assert.equal(definitions.adaptiveNutGrapplerSequencingMode.value, grapplerSequencingModes.Original)
  assert.deepEqual(definitions.adaptiveNutGrapplerSequencingMode.options, grapplerSequencingModes)
  const sampleAt = (t) => Array.from({ length: 4 }, (_, i) => ({
    phase: 0.3 + 0.02 * i + 0.01 * t, rate: 0.01 / 8, n: 8, engageable: true,
  }))
  const plan = new GrapplerLatticePlan(sampleAt, 10, {
    holdLimit: 0.125, switchoverTime: duration, fastestDrift: 0.8 / duration,
  })
  for (const deltaT of [0, 1, 5, 2, 9]) {
    const info = { threadStarts: 8, phase: () => sampleAt(deltaT)[1].phase, rotationRate: 0.01 / 8 }
    const out = {}
    const actual = grapplerPose(grapplerSequencingModes.Scheduled, { plan, info, i: 1, deltaT }, out)
    assert.equal(actual, out)
    assert.deepEqual(actual, plan.pose(1, deltaT, info))
  }
})

test('accelerating screw geometry supplies the timing threshold for aft, middle and forward pads', () => {
  const rates = []
  for (const distance of [0, 10, 19]) {
    const info = new SledGrapplerPlacementInfo(1, 2, 0.2, 8, 20, 50, 100, 0, 100000, 20, 20)
    info.nutSpeed = Math.sqrt(100 ** 2 + 2 * 50 * 100000)
    info.generatePlacementInfo(distance, 0.1)
    assert.equal(info.engageable, true)
    rates.push(info.rotationRate)
    const timing=grapplerRepositionTiming(info,duration)
    const start = timing.start
    assert.ok(start > 0 && start < info.launchSledGrapplerMaxRangeOfMotion)
    for (const progress of [0, 0.1, 0.5, 1]) {
      const target = start + Math.abs(info.rotationRate)*timing.halfDuration*progress
      info.additionalRotation += target - grapplerRepositionTiming(info, duration).away
      info.generatePlacementInfo(distance, 0.1)
      close(originalConstantRateSwitchoverSignal(info, duration), progress, 1e-6)
    }
  }
  assert.ok(rates[2] > rates[1] && rates[1] > rates[0])
})
