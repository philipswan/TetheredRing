import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {applyPreset} from '../../src/presets/presets.js'
import {toAFromBLauncherArchitecture} from '../../src/presets/toAFromBLauncherArchitecture.js'
const configuration=(site,destination='auto')=>{
 const p=createParameterDefinitions(),options={};p.bracketEngineeringSite.value=site;p.bracketEngineeringDestination.value=destination
 applyPreset('bracketEngineering',p,options);return {p,options}
}
test('inspection defaults are explicitly Hawaii/Mars and New Zealand/LEO',()=>{
 const hawaii=configuration('hawaii'),nz=configuration('newZealand')
 assert.equal(hawaii.p.launchToPlanet.value,'Mars');assert.equal(nz.p.launchToPlanet.value,'Low Earth Orbit')
 assert.equal(nz.p.launcherMassDriverExitVelocity.value,7640);assert.equal(nz.p.launchVehicleDesiredOrbitalAltitude.value,200000)
 assert.ok(hawaii.options.locationInterests[0].lat>18&&hawaii.options.locationInterests[0].lat<23);assert.equal(nz.options.locationInterests[0].lat,-39.15)
})
test('both site/destination pairs reuse the destination solver without changing the site fit',()=>{
 for(const site of ['hawaii','newZealand'])for(const destination of ['Mars','Low Earth Orbit']){
  const base=configuration(site),selected=configuration(site,destination),p=selected.p
  assert.equal(p.bracketEngineeringSite.value,site);assert.equal(p.bracketEngineeringDestination.value,destination)
  for(const key of ['launcherRampEndLatitude','launcherRampEndLongitude','finalLocationRingCenterLatitude','finalLocationRingCenterLongitude','launchVehicleRampUpwardAcceleration','launchVehicleMassDriverForwardAcceleration','launcherMassDriver2InitialVelocity','launcherEvacuatedTubeExitAltitude'])assert.equal(p[key].value,base.p[key].value,key)
  assert.equal(p.launchToPlanet.value,destination)
  if(base.p.launchToPlanet.value!==destination){
   const expected=Object.fromEntries(Object.entries(base.p).map(([k,v])=>[k,{...v}]))
   toAFromBLauncherArchitecture(expected,p.launcherRampEndLatitude.value,p.launcherRampEndLongitude.value,p.launcherMassDriverAltitude.value,p.launcherRampExitAltitude.value,'Earth',destination)
   assert.equal(p.launcherMassDriverExitVelocity.value,expected.launcherMassDriverExitVelocity.value)
  }
 }
})
test('New Zealand regular preset declares LEO without altering its established speed',()=>{
 const p=createParameterDefinitions();applyPreset('newZealandLauncher',p,{})
 assert.equal(p.launchToPlanet.value,'Low Earth Orbit');assert.equal(p.launcherMassDriverExitVelocity.value,7640)
})
