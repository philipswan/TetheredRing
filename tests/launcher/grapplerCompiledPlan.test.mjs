import test from 'node:test'
import assert from 'node:assert/strict'
import { GrapplerLatticePlan } from '../../src/launcher/grapplerLattice.js'
import { compileGrapplerPlan, restoreGrapplerPlan } from '../../src/launcher/grapplerCompiledPlan.js'

test('transferred motion preserves production poses at and between grid boundaries', () => {
  const samples = t => Array.from({ length: 4 }, (_, i) => ({
    phase: (0.12 * t + i * 0.08) % 2, rate: 0.06, n: 2, engageable: t > 0.2 && t < 3.8,
  }))
  const plan = new GrapplerLatticePlan(samples, 4, {
    holdLimit: 0.3, switchoverTime: 0.2, fastestDrift: 4, lowSpeed: false,
  })
  const progress = []
  const data = compileGrapplerPlan(plan, 4.5, (label, fraction) => progress.push({ label, fraction }))
  const restored = restoreGrapplerPlan(structuredClone(data))
  for (let i = 0; i < 4; i++) for (let k = 0; k <= 135; k++) {
    assert.deepEqual(restored.motion(i, k), plan.motion(i, k))
    for (const offset of [-0.49, 0, 0.49]) {
      const time = Math.max(0, (k + offset) * plan.grid)
      const g = { threadStarts: 2, phase: () => (0.12 * time + i * 0.08) % 2,
        alpha: 0.1, rotationRate: 0.06 }
      assert.deepEqual(restored.pose(i, time, g), plan.pose(i, time, g))
    }
  }
  assert.equal(progress.at(-1).fraction, 0.9)
})

test('compiled motions preserve parked endpoints and null hop endpoints', () => {
  const plan = new GrapplerLatticePlan(() => [null], 1, {
    holdLimit: 0.2, switchoverTime: 0.2, fastestDrift: 4,
  })
  plan.motion = (i, k) => k < 3 ? { park: true } : k < 8
    ? { hop: [null, 0], start: 3, end: 8 } : k < 12
      ? { hold: 0 } : { hop: [0, null], start: 12, end: 20 }
  const data = compileGrapplerPlan(plan, 1)
  assert.equal(data.slots[0].length, 24, 'identical adjacent motion records are coalesced')
  const restored = restoreGrapplerPlan(data)
  for (let k = 0; k <= 30; k++) assert.deepEqual(restored.motion(0, k), plan.motion(0, k))
})
