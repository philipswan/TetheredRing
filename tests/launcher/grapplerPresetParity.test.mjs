import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {applyPreset} from '../../src/presets/presets.js'

test('production grappler inspection inherits Hawaii physical defaults used by the subsystem',()=>{
 const parameters=id=>{const p=createParameterDefinitions();applyPreset(id,p,{});return new ParameterStore(p).derived}
 const production=parameters('grapplerEngineering'),reference=parameters('toMarsHawaii')
 assert.equal(production.adaptiveNutGrapplerAxialTravel.value,true)
 assert.equal(reference.adaptiveNutGrapplerAxialTravel.value,false)
 for(const key of Object.keys(reference).filter(k=>/^(adaptiveNut|launchVehicle|launchSled|launchSystem|launcher)/.test(k)&&!/CameraRange|ScaleFactor|SlowDownPassageOfTime|GrapplerAxialTravel/.test(k))){
  assert.equal(production[key].value,reference[key].value,key)
 }
 assert.equal(production.launcherArchitecture.value,1)
 assert.equal(production.visualExaggerationX.value,1)
})
