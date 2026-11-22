import test from 'node:test'
import assert from 'node:assert/strict'
import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { createEngineeringContact, createEngineeringPadGeometry, createProfiledPadGeometry,
  engineeringFlightProfile } from '../../src/launcher/grapplerEngineeringProfile.js'
import { SledGrapplerGeometry, SledGrapplerPlacementInfo } from '../../src/launcher/SledGrapplerGeometry.js'
import { grapplerPadMount, grapplerPadMountAt } from '../../src/launcher/grapplerPadMount.js'

function fixture() {
  const definitions = createParameterDefinitions()
  applyPreset('toMarsHawaii', definitions, {})
  return new ParameterStore(definitions).derived
}
const nearVector = (actual, expected, tolerance = 1e-6) => assert.ok(
  actual.distanceTo(expected) < tolerance, `${actual.toArray()} != ${expected.toArray()}`)

test('analytic mounting frame matches profiled pad geometry across speed, rotation and both flight faces', () => {
  const params = fixture(), p = key => params[key].value
  for (const rps of [1, 169, 200]) {
    params.launcherMassDriverScrewRevolutionsPerSecond.value = rps
    const profile = engineeringFlightProfile(params)
    const inner = profile.root + p('adaptiveNutShaftToGrapplerPad')
    for (const speed of [10, 200, 5500, p('launcherMassDriverExitVelocity')]) for (const faceSide of [-1, 1]) {
      const contact = { root: profile.root, tip: profile.tip, inner, radius: (inner + profile.tip) / 2,
        centre: 12345, span: 0.1, phaseAt: () => 1.234, speedAt: () => speed }
      const { geometry } = createProfiledPadGeometry(profile, contact, p('adaptiveNutGrapplerMagnetThickness'), rps, faceSide)
      try {
        const actual = grapplerPadMount(geometry), analytic = grapplerPadMountAt(params, speed, faceSide)
        nearVector(actual.point, analytic.point)
        nearVector(actual.direction, analytic.direction)
        assert.ok(Math.abs(actual.direction.length() - 1) < 1e-12)
        assert.ok(actual.direction.z > 0)
      }
      finally { geometry.dispose() }
    }
  }
})

test('Hawaii mounting point follows the actual oblique pad edge and returns independent vectors', () => {
  const params = fixture(), speed = params.launcherMassDriverExitVelocity.value
  for (const faceSide of [-1, 1]) {
    const contact = createEngineeringContact(params, speed, 32)
    const { geometry } = createEngineeringPadGeometry(params, contact, faceSide)
    try {
      const actual = grapplerPadMount(geometry)
      const analytic = grapplerPadMountAt(params, contact.speedAt(contact.centre), faceSide)
      nearVector(actual.point, analytic.point)
      nearVector(actual.direction, analytic.direction)
      assert.ok(Math.abs(actual.point.x) > 0.003, 'The mounting point must follow the pad rather than its approximate radius')
      assert.ok(Math.abs(actual.direction.x) > 0.05, 'The mounting shaft follows the oblique width direction')
      actual.point.setScalar(0)
      actual.direction.setScalar(0)
      nearVector(grapplerPadMount(geometry).point, analytic.point)
      nearVector(grapplerPadMount(geometry).direction, analytic.direction)
    }
    finally { geometry.dispose() }
  }
})

test('legacy production pads use the centre rib, without confusing cap vertices or duplicated corners', () => {
  const params = fixture(), p = key => params[key].value
  const speed = 5500, body = p('adaptiveNutBodyLength'), length = p('adaptiveNutGrapplerLength')
  const acceleration = p('launchVehicleMassDriverForwardAcceleration'), initial = p('launcherMassDriver1InitialVelocity')
  const distance = (speed ** 2 - initial ** 2) / (2 * acceleration)
  const slot = (body - length) / 2 + 32 * length / p('adaptiveNutNumGrapplers')
  for (const faceSide of [-1, 1]) {
    const common = [p('launcherMassDriverScrewShaftOuterRadius'), p('launcherMassDriverScrewThreadRadius'),
      p('launcherMassDriverScrewThreadThickness'), 2, p('launcherMassDriverScrewRevolutionsPerSecond'),
      acceleration, initial, body / 2, distance, length, p('adaptiveNutNumGrapplers'),
      p('adaptiveNutGrapplerMagnetThickness'), p('adaptiveNutBetweenGrapplerFactor'),
      p('adaptiveNutShaftToGrapplerPad'), 0]
    const info = new SledGrapplerPlacementInfo(...common, 0.5, 0.5, [0, 0], -Infinity, null, faceSide)
    info.generatePlacementInfo(slot, 0.01)
    const geometry = new SledGrapplerGeometry(...common, slot, info.offset, -Infinity, null, faceSide)
    try {
      assert.equal(geometry.parameters.ringWidth, undefined)
      const position = geometry.getAttribute('position'), at = index => new Vector3().fromBufferAttribute(position, index)
      const inner = at(40).add(at(45)).multiplyScalar(0.5)
      const outer = at(41).add(at(43)).multiplyScalar(0.5)
      const mount = grapplerPadMount(geometry)
      nearVector(mount.point, outer, 1e-12)
      nearVector(mount.direction, outer.clone().sub(inner).normalize(), 1e-12)
      assert.ok(mount.direction.z > 0)
    }
    finally { geometry.dispose() }
  }
})

test('invalid pad geometry or mounting parameters fail explicitly', () => {
  const geometry = new BufferGeometry(), params = fixture()
  assert.throws(() => grapplerPadMount(geometry), /position vertices/)
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(80 * 3), 3))
  assert.throws(() => grapplerPadMount(geometry), /distinct, finite/)
  geometry.parameters = { ringWidth: 4, contactCorners: [0, 8] }
  assert.throws(() => grapplerPadMount(geometry), /centre-rib layout/)
  for (const speed of [NaN, Infinity, -1]) assert.throws(() => grapplerPadMountAt(params, speed, -1), /nonnegative speed/)
  assert.throws(() => grapplerPadMountAt(params, 100, 0), /flight face/)
  geometry.dispose()
})
