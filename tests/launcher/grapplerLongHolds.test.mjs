import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {applyPreset} from '../../src/presets/presets.js'
import {createGrapplerLaunchPlayback} from '../../src/launcher/grapplerLaunchPlayback.js'
import { grapplerHopFlights, grapplerRepositionTiming } from '../../src/launcher/grapplerPlacement.js'
import {sampleGrapplerForceChart} from '../../src/launcher/grapplerForceChart.js'

test('the longest repeatable hop maximizes grip time within the available travel', () => {
  for (const starts of [2, 4, 6, 8, 12, 16]) for (const range of [.0625, .125, .1875, .25]) {
    const flights = grapplerHopFlights(starts, range)
    assert.ok([1, 2, 3].includes(flights))
    if (flights > 1) assert.ok(flights / (2 * starts) <= range)
    if (flights < 3) assert.ok((flights + 1) / (2 * starts) > range)
  }
  assert.equal(grapplerHopFlights(8, .0625), 1)
  assert.equal(grapplerHopFlights(8, .125), 2)
  assert.equal(grapplerHopFlights(8, .1875), 3)
  assert.equal(grapplerHopFlights(12, .125), 3)
})

test('three-flight hops on eight starts stay on physical flights across revolutions in either direction', () => {
  const p = createParameterDefinitions()
  applyPreset('grapplerEngineering', p, {})
  p.adaptiveNutGrapplerMaxRangeOfMotion.value = .1875
  const launch = createGrapplerLaunchPlayback(new ParameterStore(p).derived)
  const { nut } = launch
  for (const t of [30, 160]) {
    const sample = launch.atTime(t, 299)
    const info = nut.placementInfo(sample.distance, 0, t === 30 ? -1 : 1)
    info.nutSpeed = sample.speed
    const d = sample.slotDistance - info.grapplerMidOffset
    info.generatePlacementInfo(d, nut.adaptiveNutGrapplerRangeFactor)
    assert.equal(info.threadStarts, 8)
    assert.equal(sample.threadStarts, 8)
    const sign = Math.sign(info.rotationRate)
    const initial = info.contactTurns(0)
    let previous
    for (let j = 0; j <= 8; j++) {
      const turns = sign * j * 3 / 8 - initial
      info.additionalRotation = turns % 1
      info.generatePlacementInfo(d, nut.adaptiveNutGrapplerRangeFactor)
      const timing = grapplerRepositionTiming(info, nut.switchoverTime, .1, .1, turns)
      assert.equal(timing.flights, 3)
      assert.ok(Math.abs(timing.away) < 1e-9)
      assert.ok(timing.swingStart <= .1875)
      const flight = Math.round((turns + info.contactTurns(0) - timing.away) * info.threadStarts)
      if (previous !== undefined) assert.equal(flight - previous, sign * 3)
      previous = flight
      assert.ok(Math.abs(timing.holdingTime + 2 * timing.halfDuration - timing.cycleTime) < 1e-9)
    }
  }
})

test('a production pad swings through centre without dwelling on both drive and braking hops', () => {
  const p = createParameterDefinitions()
  applyPreset('grapplerEngineering', p, {})
  const launch = createGrapplerLaunchPlayback(new ParameterStore(p).derived)
  const nut = launch.nut
  const speed = 2 * Math.PI * nut.adaptiveNutGrapplerMaxRangeOfMotion /
    (nut.switchoverTime / 2 * (1 - nut.padLiftPortion - nut.padTwistPortion))
  // Slot 300 completes a hop in each of these one-second windows.
  for (const mid of [30, 160]) {
    const poses = Array.from({ length: 61 }, (_, k) => launch.atTime(mid + (k - 30) / 60, 299).pose)
    assert.ok(poses[0].attached && poses.at(-1).attached)
    const swing = poses.filter(pose => pose.neutral === 1)
    assert.ok(swing.length > 1 && swing[0].alpha * swing.at(-1).alpha < 0)
    for (let i = 1; i < swing.length; i++) {
      const actual = (swing[i].alpha - swing[i - 1].alpha) * 60
      assert.ok(Math.abs(actual - Math.sign(swing.at(-1).alpha) * speed) < .05 * speed)
    }
  }
})

test('earlier electromagnetic handoff removes the terminal force spike while retaining the braking profile',()=>{
  const evaluate=entry=>{
    const p=createParameterDefinitions();applyPreset('grapplerEngineering',p,{})
    // Isolate the handoff from the minimum-grip rule, which also raises the entry peak.
    p.adaptiveNutGrapplerMinimumGripTime.value=0
    p.adaptiveNutElectromagneticBrakingEntrySpeed.value=entry
    const d=new ParameterStore(p).derived,launch=createGrapplerLaunchPlayback(d)
    const chart=sampleGrapplerForceChart(d,launch)
    const peak=points=>Math.max(...points.map(p=>p.total))
    return {peak:peak(chart.points),early:peak(chart.points.filter(p=>p.time<10)),
      late:peak(chart.points.filter(p=>p.time>160)),end:launch.motion.screwEndTime,
      duration:launch.motion.duration,deceleration:launch.braking.deceleration}
  }
  const original=evaluate(200),earlier=evaluate(600)
  assert.ok(earlier.late<=earlier.early)
  assert.ok(earlier.peak<original.peak/2)
  assert.ok(earlier.end<original.end)
  assert.equal(earlier.duration,original.duration)
  assert.equal(earlier.deceleration,original.deceleration)
})
