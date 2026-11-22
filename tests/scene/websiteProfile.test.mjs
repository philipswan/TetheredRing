import test from 'node:test'
import assert from 'node:assert/strict'
import {applyWebsiteProfile} from '../../src/presets/websiteProfile.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'

test('website defaults constrain a regional preset without removing its simulation or scene data', () => {
  const params = createParameterDefinitions()
  const scene = {maxCachedTiles: 2200, maxTileGpuBytes: 1536 * 1024 * 1024, maxConcurrentTileLoads: 16,
    locationInterests: [{name: 'Hawaii', lat: 19.6, lon: -155.4}]}
  const oldVehicleCount = params.numVirtualLaunchVehicles.value
  applyWebsiteProfile(params, scene)
  assert.equal(scene.maxCachedTiles, 256)
  assert.equal(scene.maxTileGpuBytes, 256 * 1024 * 1024)
  assert.equal(scene.maxConcurrentTileLoads, 4)
  assert.equal(scene.locationInterests[0].name, 'Hawaii')
  assert.equal(params.numVirtualLaunchVehicles.value, oldVehicleCount)
  assert.equal(params.showStarshipIFT6Telemetry.value, false)
  assert.equal(params.showClouds.value, false)
  assert.deepEqual(scene.planet2Assets, ['earth', 'hawaii', 'chimborazo'])
})

test('website assets follow the selected body and respect smaller existing budgets', () => {
  const params = createParameterDefinitions(), scene = {maxCachedTiles: 100, maxTileGpuBytes: 1000000}
  params.planetName.value = 'Moon'
  applyWebsiteProfile(params, scene)
  assert.equal(scene.maxCachedTiles, 100)
  assert.equal(scene.maxTileGpuBytes, 1000000)
  assert.deepEqual(scene.planet2Assets, ['moon', 'moon_tranquillitatis', 'moon_korolev'])
})
