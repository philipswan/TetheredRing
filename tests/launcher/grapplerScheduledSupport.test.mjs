import test from 'node:test'
import assert from 'node:assert/strict'
import { GrapplerLatticePlan } from '../../src/launcher/grapplerLattice.js'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { sampleGrapplerPeakForce } from '../../src/launcher/grapplerForceScale.js'

test('a run that ends off-thread retains earlier grips when no permanent lattice handover exists', () => {
  const plan = new GrapplerLatticePlan(time => Array.from({ length: 4 }, () => ({
    phase: 0.5, rate: 0, n: 2, engageable: time >= 0.2 && time < 16,
  })), 20, { holdLimit: 0.3, switchoverTime: 0.2, fastestDrift: 4 })
  let horizonAttempts = 0
  plan.onProgress = label => { if (label === 'Linking grips') horizonAttempts++ }
  const low = plan.lowSpeed
  assert.equal(horizonAttempts, 1, 'an impossible permanent handover must not retry shorter horizons')
  assert.equal(low.handover, plan.lastStep + 1)
  assert.ok(low.grips.flat().length > 0, 'valid low-speed grips must survive the failed handover search')
  assert.ok(low.guarantee[30] > 0)
  assert.equal(low.guarantee[plan.lastStep], 0, 'support can end when the nut leaves the thread')
  const g = { threadStarts: 2, phase: () => 0.5, alpha: 0, rotationRate: 0 }
  assert.ok(Array.from({ length: 4 }, (_, i) => plan.pose(i, 1, g)).some(pose => pose.attached))
  assert.ok(Array.from({ length: 4 }, (_, i) => plan.pose(i, 20, g)).every(pose => !pose.attached))
  for (let k = 0; k <= plan.lastStep; k++) {
    const attached = Array.from({ length: 4 }, (_, i) => plan.flightAt(i, k)).filter(flight => flight !== null).length
    assert.ok(attached >= low.guarantee[k], `support guarantee exceeded actual grips at step ${k}`)
  }
})

test('Scheduled Hawaii playback carries acceleration loads and releases after screw exit', () => {
  const definitions = createParameterDefinitions()
  applyPreset('toMarsHawaii', definitions, {})
  const store = new ParameterStore(definitions)
  store.set('adaptiveNutAutoSize', false)
  store.set('adaptiveNutGrapplerSequencingMode', 'scheduled')
  store.derive()
  const launch = createGrapplerLaunchPlayback(store.derived)
  for (const time of [20, 60, 100, launch.motion.horizontalTime - 1]) {
    const sample = launch.atTime(time)
    assert.ok(sample.engagedSlots > 0, `Scheduled must carry the drive load at ${time} s`)
    assert.ok(sample.poses.grapplerPoses.some(pose => pose.attached))
  }
  assert.ok(sampleGrapplerPeakForce(store.derived, launch).maxForce > 0)
  const tail = launch.atTime(launch.motion.screwEndTime + 0.1)
  assert.equal(tail.engagedSlots, 0)
  assert.ok(tail.poses.grapplerPoses.every(pose => !pose.attached))
})
