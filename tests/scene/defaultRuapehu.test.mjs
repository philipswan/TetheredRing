import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { getPlanetSpec } from '../../src/physics/planets.js'
import { ecefToGeodetic } from '../../src/physics/geodesy.js'
import { tetheredRingSystem } from '../../src/ring/tetheredRingSystem.js'

for (const preset of ['default', 'newZealandLauncher']) test(`${preset} ring places its launcher exit just east of Ruapehu on WGS84`, () => {
  const definitions = createParameterDefinitions(), scene = {}
  applyPreset(preset, definitions, scene)
  const store = new ParameterStore(definitions), planet = getPlanetSpec('Earth')
  const ring = new tetheredRingSystem(store.derived, {}, planet, scene.getRingSpecs()[0], 0, false, '')
  const point = ring.mainRingCurve.getPoint(store.get('evacuatedTubeEntrancePositionAroundRing'))
    .applyQuaternion(ring.ringToPlanetQuaternion)
  const exit = ecefToGeodetic(point.x, point.y, point.z, planet.ellipsoid)
  assert.ok(Math.abs(exit.lat - (-39.281)) < 0.00001, `exit latitude ${exit.lat}`)
  assert.ok(Math.abs(exit.lon - 175.575) < 0.00001, `exit longitude ${exit.lon}`)
  assert.equal(store.get('launcherLocationMode'), 0, 'launcher stays attached to the ring')
})
