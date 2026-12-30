import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {applyPreset} from '../../src/presets/presets.js'
import {createGrapplerLaunchPlayback} from '../../src/launcher/grapplerLaunchPlayback.js'
import { alignGripCycle, grapplerHopFlights, grapplerRepositionTiming } from '../../src/launcher/grapplerPlacement.js'
import {meanLoadedPadForce, sampleGrapplerForceChart} from '../../src/launcher/grapplerForceChart.js'
import {planGrapplerSlides} from '../../src/launcher/grapplerAxialTravel.js'

test('carriages skip a flight only when adjacent flights are too close for the mounts', () => {
  const frequency = 8 * 169
  for (const [minimum, stride] of [[.13, 1], [.16, 2]]) {
    const plan = planGrapplerSlides({nominal:.36,minimum,flightFrequency:frequency,entrySpeed:200,
      acceleration:80,slots:705,maxSpeed:2,holdTime:2,transitionTime:30,driveTime:135,minimumGripTime:1})
    assert.equal(plan.interval, stride / frequency)
    assert.ok(Math.abs(plan.at(200).spacing - stride * 200 / frequency) < 1e-12)
    assert.ok(plan.at(200).spacing >= minimum)
  }
})

test('axial sliders pack the first loaded slots at screw entry and restore nominal spacing', () => {
  const definitions = createParameterDefinitions()
  applyPreset('grapplerEngineering', definitions, {})
  assert.equal(definitions.adaptiveNutGrapplerAxialTravel.value, true)
  definitions.adaptiveNutGrapplerAxialTravel.value = false
  const fixed = createGrapplerLaunchPlayback(new ParameterStore(definitions).derived)
  const entry = 1.875001
  const baseline = fixed.atTime(entry)
  const nominal = baseline.poses.spacing
  definitions.adaptiveNutGrapplerAxialTravel.value = true
  definitions.adaptiveNutGrapplerMaxSlideSpeed.value = 1.5
  definitions.adaptiveNutGrapplerMaxGapSpeed.value = .06
  const sliding = createGrapplerLaunchPlayback(new ParameterStore(definitions).derived)
  const packed = sliding.atTime(entry)
  assert.ok(packed.poses.spacing < nominal)
  assert.ok(packed.engagedSlots > baseline.engagedSlots)
  const slots = packed.poses.grapplerPoses.flatMap((pose, index) => pose.attached ? [index] : [])
  assert.equal(slots.at(-1) - slots[0] + 1, slots.length)
  assert.ok(slots.length < sliding.nut.adaptiveNutNumGrapplers)
  assert.ok(slots.every(i => Math.abs(packed.poses.grapplerPoses[i].alpha) < .001))
  for (const t of [entry, 1.97176333333334, 3.8]) {
    const {grapplerPoses} = sliding.atTime(t).poses
    const center = Math.floor(grapplerPoses.length / 2)
    for (let i = center - 7; i <= center + 7; i++) {
      assert.ok(grapplerPoses[i].attached, `slot ${i + 1} at ${t}s`)
      assert.ok(Math.abs(grapplerPoses[i].alpha) < .001, `slot ${i + 1} off top dead center at ${t}s`)
    }
  }
  for (const t of [1.5, 1.6, entry, 2, 4, 4.5, 5]) {
    const {slotDistances} = sliding.atTime(t).poses
    for (let i = 1; i < slotDistances.length; i++) {
      assert.ok(slotDistances[i] - slotDistances[i - 1] >= sliding.nut.carriageMinSpacing - 1e-9)
    }
  }
  assert.ok(Math.abs(sliding.atTime(110).poses.spacing - nominal) < 1e-12)
  assert.deepEqual(sliding.atTime(entry).poses.grapplerPoses, packed.poses.grapplerPoses)
})

test('linked 1 cm/s actuators share the entry load while the pads start circling', () => {
  const p = createParameterDefinitions()
  applyPreset('grapplerEngineering', p, {})
  p.adaptiveNutGrapplerMaxGapSpeed.value = .01
  const launch = createGrapplerLaunchPlayback(new ParameterStore(p).derived)
  const entry = (launch.nut.screwEntrySpeed - launch.motion.initialVelocity) / launch.motion.acceleration
  const initial = launch.atTime(entry)
  const gripping = initial.poses.grapplerPoses.flatMap((pose, i) => pose.attached ? [i] : [])
  assert.equal(gripping.length, 7)
  let previous = initial, fastest = 0
  for (let t = entry + 1/60; t < launch.motion.horizontalTime; t += t < 6 ? 1/60 : .5) {
    const sample = launch.atTime(t)
    if (t <= entry + launch.nut.minimumGripTime) {
      assert.ok(gripping.every(i => sample.poses.grapplerPoses[i].attached))
    }
    assert.ok(sample.engagedSlots > 0)
    const positions = sample.poses.slotDistances
    for (let i = 0; i < positions.length; i++) {
      if (i) {
        const gap = positions[i] - positions[i-1]
        const priorGap = previous.poses.slotDistances[i] - previous.poses.slotDistances[i-1]
        assert.ok(gap >= launch.nut.carriageMinSpacing - 1e-8)
        assert.ok(Math.abs(gap - priorGap) <= .01 * (t - previous.time) + 1e-9)
      }
      fastest = Math.max(fastest, Math.abs(positions[i] - previous.poses.slotDistances[i]) / (t - previous.time))
    }
    previous = sample
  }
  assert.ok(fastest > .01 && fastest <= launch.nut.slideSettings.maxSpeed)
  assert.equal(previous.poses.spacing, launch.nut.adaptiveNutGrapplerLength / launch.nut.adaptiveNutNumGrapplers)
  assert.deepEqual(launch.atTime(entry).poses.slotDistances, initial.poses.slotDistances)
})

test('linked slider limits hold in both directions and entry stays below the high-speed pad load', () => {
  const p = createParameterDefinitions()
  applyPreset('grapplerEngineering', p, {})
  const params = new ParameterStore(p).derived
  const launch = createGrapplerLaunchPlayback(params)
  const cap = params.adaptiveNutGrapplerMaxSlideSpeed.value
  const gapCap = params.adaptiveNutGrapplerMaxGapSpeed.value
  const highSpeed = launch.motion.horizontalTime * .8
  let previous, outward = 0, inward = 0, earlyPeak = 0, highPeak = 0
  const times = [1.5, 1.875, 3.75, 5.475, launch.motion.horizontalTime - 1e-6]
  for (let t = 2; t < launch.motion.horizontalTime; t += t < 12 ? .125 : .5) times.push(t)
  for (const t of [...new Set(times)].sort((a,b) => a-b)) {
    const sample = launch.atTime(t)
    const positions = sample.poses.slotDistances
    let previousSpeed
    for (let i = 0; i < positions.length; i++) {
      if (i) assert.ok(positions[i]-positions[i-1] >= launch.nut.carriageMinSpacing - 1e-8)
      if (!previous) continue
      const speed = (positions[i]-previous.poses.slotDistances[i])/(t-previous.time)
      if (i) assert.ok(Math.abs(speed - previousSpeed) <= gapCap + 1e-8)
      previousSpeed = speed
      assert.ok(Math.abs(speed) <= cap+1e-8, `slider ${i} at ${t}s: ${speed} m/s`)
      if (i > positions.length/2) {
        outward = Math.max(outward, speed)
        inward = Math.min(inward, speed)
      }
    }
    previous = sample
    if (!sample.forwardForce) continue
    const force = meanLoadedPadForce(params, sample)
    assert.ok(force.loadedPads > 0)
    if (t < highSpeed) earlyPeak = Math.max(earlyPeak, force.total)
    else highPeak = Math.max(highPeak, force.total)
  }
  assert.ok(outward > 0 && inward < 0)
  assert.ok(earlyPeak > 0 && earlyPeak <= highPeak, `${earlyPeak} > ${highPeak}`)
})

test('a parked pad waits for the shared sequence only within its grip budget', () => {
  for (const direction of [-1, 1]) {
    const info = { threadStarts: 8, revolutionsPerSecond: 169 }
    const choose = stripDrift => {
      const timing = { flights: 2, limit: .125, away: direction * .03 }
      alignGripCycle({ turns: direction * .16, direction, stripDrift }, 1, info, timing, 169)
      return timing.away
    }
    // The next handovers are .09 and .215 turns away. The second
    // joins the other pads on even flights, in either drift direction.
    assert.ok(Math.abs(choose(.21) + direction * .095) < 1e-10)
    assert.ok(Math.abs(choose(.22) - direction * .03) < 1e-10)
  }
})

test('the packed centre joins one physical screw flight during drive and recovery', () => {
  const p = createParameterDefinitions()
  applyPreset('grapplerEngineering', p, {})
  const launch = createGrapplerLaunchPlayback(new ParameterStore(p).derived)
  const {nut} = launch
  // At the reported shot the sparsely spaced pads beyond the first
  // five pairs should have closed up too, even when seeking backwards.
  const shot = 16.27819333333349 // launch time from the saved 41.278 s view
  for (const time of [shot, 100, 160, 110, shot]) {
    const {poses, speed, distance, globalTime, contact} = launch.atTime(time, Math.floor(nut.adaptiveNutNumGrapplers / 2))
    const info = nut.placementInfo(distance, 0, time < launch.motion.brakingStartTime ? -1 : 1)
    info.nutSpeed = speed
    const center = Math.floor(poses.grapplerPoses.length / 2)
    const flights = new Set()
    const radius = time === shot ? 3 : 7
    if (time === shot) {
      for (let i = center - 9; i <= center + 10; i++) {
        const gap = poses.slotDistances[i] - poses.slotDistances[i-1]
        assert.ok(Math.abs(gap - contact.span) < .0001, `slot ${i}: ${gap} vs ${contact.span}`)
      }
    }
    for (let i = center - radius; i <= center + radius; i++) {
      const pose = poses.grapplerPoses[i]
      assert.ok(pose.attached)
      info.generatePlacementInfo(poses.slotDistances[i] - info.grapplerMidOffset, nut.adaptiveNutGrapplerRangeFactor)
      const flight = (info.contactTurns(globalTime) - pose.alpha / (2 * Math.PI)) * info.threadStarts
      assert.ok(Math.abs(flight - Math.round(flight)) < 1e-6)
      flights.add(Math.round(flight))
    }
    assert.equal(flights.size, 1)
  }
})

test('outer pairs close from the centre out across the 59-slot inspection view', () => {
  const p = createParameterDefinitions()
  applyPreset('grapplerEngineering', p, {})
  const launch = createGrapplerLaunchPlayback(new ParameterStore(p).derived)
  const center = Math.floor(launch.nut.adaptiveNutNumGrapplers / 2)
  const shot = 34.50502333333351 // 59.505 s on the shot clock
  const sample = launch.atTime(shot, center)
  const earlier = launch.atTime(shot - 5, center)
  for (const side of [-1, 1]) {
    const gap = (frame, pair) => {
      const a = frame.poses.slotDistances
      const i = center + side * pair
      return side * (a[i] - a[i - side])
    }
    const firstOuter = launch.nut.slidePlan.group + 1
    assert.ok(gap(earlier, firstOuter) < gap(earlier, 29))
    for (let pair = 1; pair <= 29; pair++) {
      assert.ok(Math.abs(gap(sample, pair) - sample.contact.span) < .001, `pair ${side * pair}`)
    }
  }
  assert.deepEqual(launch.atTime(shot, center).poses.slotDistances, sample.poses.slotDistances)
})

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
    const index = sample.slotIndex - (nut.adaptiveNutNumGrapplers - 1) / 2
    const slider = nut.axialSpacing(sample.distance, sample.speed, index)
    const place = () => info.generatePlacementInfo(d, nut.adaptiveNutGrapplerRangeFactor, undefined, slider.velocity, nut.axialTravel)
    place()
    assert.equal(info.threadStarts, 8)
    assert.equal(sample.threadStarts, 8)
    const sign = Math.sign(info.rotationRate)
    const initial = info.contactTurns(0)
    let previous
    for (let j = 0; j <= 8; j++) {
      const turns = sign * j * 3 / 8 - initial
      info.additionalRotation = turns % 1
      place()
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
  p.adaptiveNutGrapplerMaxSlideSpeed.value = 1.5
  p.adaptiveNutGrapplerMaxGapSpeed.value = .06
  const launch = createGrapplerLaunchPlayback(new ParameterStore(p).derived)
  const nut = launch.nut
  const speed = 2 * Math.PI * nut.adaptiveNutGrapplerMaxRangeOfMotion /
    (nut.switchoverTime / 2 * (1 - nut.padLiftPortion - nut.padTwistPortion))
  // Slot 300 completes a hop in each of these one-second windows.
  for (const mid of [31.98, 159.85]) {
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
    p.adaptiveNutGrapplerAxialTravel.value=false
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
