import test from 'node:test'
import assert from 'node:assert/strict'
import { magneticPressure, grapplerPoleLayout, grapplerMagneticForces } from '../../src/launcher/grapplerMagnetics.js'

const MU0 = 4 * Math.PI * 1e-7
const near = (actual, expected, tolerance = 1e-11) => assert.ok(
  Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`)
const design = { innerRadius: 0.4, outerRadius: 0.5, radialGap: 0.01,
  innerPoleAreaFraction: 0.5, lead: 8, referenceRadius: 0.45 }
const evaluate = (layout = grapplerPoleLayout(design), overrides = {}) => grapplerMagneticForces({
  layout, contactLength: 0.3, lead: design.lead, fluxDensity: 1.52, permeability: MU0, ...overrides })

// Numerical surface integration provides an independent check of the analytic helper.
function integrate(fn, start, end) {
  const intervals = 2000, step = (end - start) / intervals
  let sum = fn(start) + fn(end)
  for (let index = 1; index < intervals; index++) sum += fn(start + index * step) * (index % 2 ? 4 : 2)
  return sum * step / 3
}

test('one tesla produces 397887.36 Pa on total pole-face area, including the required one-half', () => {
  near(magneticPressure(1, MU0), 397887.35772973835)
  near(magneticPressure(0, MU0), 0)
})

test('two equal pole faces reproduce Schweitzer equation 5 using a SINGLE pole area', () => {
  const layout = grapplerPoleLayout({ ...design, radialGap: 0, lead: 0 })
  const result = evaluate(layout, { contactLength: 1, lead: 0, fluxDensity: 1 })
  near(result.innerPole.area, 0.05)
  near(result.outerPole.area, 0.05)
  near(result.normalForce, 39788.73577297384)
  near(result.normalForce, result.innerPole.area / MU0)
})

test('equal true pole areas require unequal radial widths on a low-lead screw', () => {
  const layout = grapplerPoleLayout({ ...design, radialGap: 0, lead: 0 })
  near(layout.innerPole.outerRadius, Math.sqrt((0.4 ** 2 + 0.5 ** 2) / 2))
  assert.ok(layout.innerPole.width > layout.outerPole.width)
  const result = evaluate(layout, { lead: 0 })
  near(result.innerPole.area, result.outerPole.area)
})

test('specified pole area fraction excludes the insulating radial gap', () => {
  const layout = grapplerPoleLayout({ ...design, innerPoleAreaFraction: 0.3 })
  near(layout.outerPole.innerRadius - layout.innerPole.outerRadius, 0.01)
  near(layout.innerPole.innerRadius, design.innerRadius)
  near(layout.outerPole.outerRadius, design.outerRadius)
  const result = evaluate(layout)
  near(result.innerPole.area / result.contactArea, 0.3)
  assert.ok(result.contactArea < 0.3 * (design.outerRadius - design.innerRadius))
})

test('series poles carry equal flux and the smaller pole sets the flux-density limit', () => {
  const layout = grapplerPoleLayout({ ...design, innerPoleAreaFraction: 0.3 })
  const result = evaluate(layout)
  near(result.innerPole.fluxDensity, 1.52)
  near(result.outerPole.fluxDensity, 1.52 * 0.3 / 0.7)
  near(result.innerPole.fluxDensity * result.innerPole.area, result.flux)
  near(result.outerPole.fluxDensity * result.outerPole.area, result.flux)
  near(result.outerPole.pressure / result.innerPole.pressure, (0.3 / 0.7) ** 2)
})

test('analytic forces agree with normal-pressure integration over each helical face', () => {
  const lead = 0.2, contactLength = 0.7
  const layout = grapplerPoleLayout({ ...design, lead })
  const result = evaluate(layout, { lead, contactLength })
  const referenceScale = Math.hypot(lead, layout.referenceRadius)
  for (const pole of [result.innerPole, result.outerPole]) {
    const areaDensity = r => contactLength * Math.hypot(lead, r) / referenceScale
    near(pole.area, integrate(areaDensity, pole.innerRadius, pole.outerRadius))
    near(pole.axialForce, integrate(r => pole.pressure * r / Math.hypot(lead, r) * areaDensity(r), pole.innerRadius, pole.outerRadius))
    near(pole.tangentialForce, integrate(r => pole.pressure * lead / Math.hypot(lead, r) * areaDensity(r), pole.innerRadius, pole.outerRadius))
    near(pole.torque, integrate(r => pole.pressure * lead * r / Math.hypot(lead, r) * areaDensity(r), pole.innerRadius, pole.outerRadius))
  }
})

test('outer equal-area pole contributes more torque and both pole torques obey power balance', () => {
  const result = evaluate()
  assert.ok(result.outerPole.torque > result.innerPole.torque)
  near(result.torque, result.innerPole.torque + result.outerPole.torque)
  near(result.torque, design.lead * result.axialForce)
  near(result.innerPole.torque, design.lead * result.innerPole.axialForce)
  near(result.outerPole.torque, design.lead * result.outerPole.axialForce)
  near(result.effectiveTorqueRadius, result.torque / result.tangentialForce)
  // At an arbitrary operating speed and angular rate, shaft power equals axial power.
  const omega = 100, speed = design.lead * omega
  near(result.torque * omega, result.axialForce * speed)
})

test('operating lead changes forces without moving the physical pole boundaries', () => {
  const layout = grapplerPoleLayout(design), original = structuredClone(layout)
  const designResult = evaluate(layout)
  const slowResult = evaluate(layout, { lead: 0.02 })
  assert.deepEqual(layout, original)
  assert.equal(designResult.innerPole.innerRadius, slowResult.innerPole.innerRadius)
  assert.equal(designResult.innerPole.outerRadius, slowResult.innerPole.outerRadius)
  assert.ok(Math.abs(slowResult.innerPole.area - slowResult.outerPole.area) > 1e-5)
  near(slowResult.torque, 0.02 * slowResult.axialForce)
})

test('force and torque scale with field squared and active contact length', () => {
  const result = evaluate(), doubleField = evaluate(undefined, { fluxDensity: 3.04 })
  const tripleLength = evaluate(undefined, { contactLength: 0.9 })
  for (const key of ['normalForce', 'axialForce', 'tangentialForce', 'torque']) {
    near(doubleField[key], 4 * result[key])
    near(tripleLength[key], 3 * result[key])
  }
  near(doubleField.flux, 2 * result.flux)
  near(tripleLength.flux, 3 * result.flux)
  near(tripleLength.contactArea, 3 * result.contactArea)
})

test('zero lead and zero field have finite limits without spurious torque', () => {
  const stopped = evaluate(undefined, { lead: 0 })
  near(stopped.torque, 0)
  near(stopped.tangentialForce, 0)
  near(stopped.axialForce, stopped.normalForce)
  assert.ok(stopped.normalForce > 0)
  assert.ok(Number.isFinite(stopped.effectiveTorqueRadius))
  const unpowered = evaluate(undefined, { fluxDensity: 0 })
  for (const key of ['flux', 'normalForce', 'axialForce', 'tangentialForce', 'torque']) near(unpowered[key], 0)
  near(unpowered.effectiveTorqueRadius, evaluate().effectiveTorqueRadius)
})

test('invalid pressure, layout and operating inputs are rejected', () => {
  for (const [field, permeability] of [[-1, MU0], [Infinity, MU0], [NaN, MU0], [1, 0], [1, -1], [1, Infinity]]) {
    assert.throws(() => magneticPressure(field, permeability), RangeError)
  }
  for (const overrides of [{ innerRadius: 0 }, { outerRadius: 0.4 }, { radialGap: -0.01 },
    { radialGap: 0.1 }, { innerPoleAreaFraction: 0 }, { innerPoleAreaFraction: 1 },
    { lead: -1 }, { lead: Infinity }, { referenceRadius: 0.3 }, { referenceRadius: 0.6 }]) {
    assert.throws(() => grapplerPoleLayout({ ...design, ...overrides }), RangeError)
  }
  for (const overrides of [{ contactLength: 0 }, { contactLength: -1 }, { contactLength: Infinity },
    { lead: -1 }, { lead: Infinity }, { fluxDensity: -1 }, { permeability: 0 }]) {
    assert.throws(() => evaluate(undefined, overrides), RangeError)
  }
  const overlap = grapplerPoleLayout(design)
  overlap.innerPole.outerRadius = overlap.outerPole.outerRadius
  assert.throws(() => evaluate(overlap), RangeError)
})
