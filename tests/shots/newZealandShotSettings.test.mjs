import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { applyPreset } from '../../src/presets/presets.js'
import { NEW_ZEALAND_LAUNCHER_SETTINGS, applyNewZealandShotSettings, repairNewZealandVehicleLookAt } from '../../src/shots/NewZealandShotSettings.js'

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
  assert.deepEqual(shot.parameters, {...NEW_ZEALAND_LAUNCHER_SETTINGS})
  const other = { preset: 'default', parameters: { launcherStartDelayInSeconds: 25, showLaunchVehicleCrew: true } }
  const original = structuredClone(other)
  assert.equal(applyNewZealandShotSettings(other), false)
  assert.deepEqual(other, original)
})

test('the reported New Zealand shot repairs its accidental moving look-at offset once',()=>{
  const shot={preset:'newZealandLauncher',name:'New Zealand Launcher Exaggerated',createdAt:'2026-12-10T07:57:28.957Z',
    camera:{keyframes:[{time:0,anchor:{type:'world'},lookAt:{type:'launchVehicle',launchIndex:0,orient:'follow'},
      position:[1,2,3],target:[29.737618645665634,1576.480177560112,4777.643232763779],fov:1.8}]}}
  const original=structuredClone(shot)
  assert.equal(repairNewZealandVehicleLookAt(shot),true)
  assert.deepEqual(shot.camera.keyframes[0].target,[0,0,0])
  assert.deepEqual(shot.camera.keyframes[0].position,original.camera.keyframes[0].position)
  assert.equal(shot.camera.keyframes[0].fov,1.8)
  assert.equal(repairNewZealandVehicleLookAt(shot),false)
  for(const patch of [{name:'Another shot'},{createdAt:'2026-12-11T00:00:00Z'}]) {
    const other={...structuredClone(original),...patch}
    assert.equal(repairNewZealandVehicleLookAt(other),false)
  }
  const edited=structuredClone(original);edited.camera.keyframes[0].target=[1,2,3]
  assert.equal(repairNewZealandVehicleLookAt(edited),false)
})

test('New Zealand halves tube opacity by default but retains explicit shot opacity settings',()=>{
  const params=createParameterDefinitions();applyPreset('newZealandLauncher',params,{})
  assert.equal(params.launcherTubeOpacity.value,0.075)
  const shot={preset:'newZealandLauncher',parameters:{launcherTubeOpacity:0.3}}
  applyNewZealandShotSettings(shot)
  assert.equal(shot.parameters.launcherTubeOpacity,0.3)
})
