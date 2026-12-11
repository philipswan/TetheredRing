import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { applyPreset } from '../../src/presets/presets.js'
import { applyNewZealandShotSettings } from '../../src/shots/NewZealandShotSettings.js'

test('New Zealand preset starts after five seconds without vehicle crew', () => {
  const params = createParameterDefinitions()
  applyPreset('newZealandLauncher', params, {})
  assert.equal(params.launcherStartDelayInSeconds.value, 5)
  assert.equal(params.showLaunchVehicleCrew.value, false)
})

test('recovered New Zealand shots cannot restore or animate the old delay and crew settings', () => {
  const camera = { keyframes: [{ time: 3 }] }, simulation = { animationState: { frozenTimeSinceStart: 1 } }
  const shot = { preset: 'newZealandLauncher', parameters: { launcherStartDelayInSeconds: 25, showLaunchVehicleCrew: true, showClouds: false },
    parameterTracks: { launcherStartDelayInSeconds: [{ time: 0, value: 25 }], showLaunchVehicleCrew: [{ time: 5, value: true }], ringFinalAltitude: [{ time: 0, value: 32000 }] }, camera, simulation }
  assert.equal(applyNewZealandShotSettings(shot), true)
  assert.equal(shot.parameters.launcherStartDelayInSeconds, 5)
  assert.equal(shot.parameters.showLaunchVehicleCrew, false)
  assert.equal(Object.hasOwn(shot.parameterTracks, 'launcherStartDelayInSeconds'), false)
  assert.equal(Object.hasOwn(shot.parameterTracks, 'showLaunchVehicleCrew'), false)
  assert.deepEqual(shot.parameterTracks.ringFinalAltitude, [{ time: 0, value: 32000 }])
  assert.equal(shot.parameters.showClouds, false)
  assert.equal(shot.camera, camera)
  assert.equal(shot.simulation, simulation)
  assert.equal(applyNewZealandShotSettings(shot), false)
})

test('missing shot settings are filled and other presets keep their own choices', () => {
  const shot = { preset: 'newZealandLauncher' }
  assert.equal(applyNewZealandShotSettings(shot), true)
  assert.deepEqual(shot.parameters, { launcherStartDelayInSeconds: 5, showLaunchVehicleCrew: false })
  const other = { preset: 'default', parameters: { launcherStartDelayInSeconds: 25, showLaunchVehicleCrew: true } }
  const original = structuredClone(other)
  assert.equal(applyNewZealandShotSettings(other), false)
  assert.deepEqual(other, original)
})
