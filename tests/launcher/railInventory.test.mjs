import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {launcherRailInventory} from '../../src/launcher/railInventory.js'
import {inlineNutStorageLayout} from '../../src/launcher/inlineNutStorageLayout.js'

const p=createParameterDefinitions()
p.launcherFeederRailLength.value=20
const fixture={launcherMassDriver1Length:1000,launcherMassDriver2Length:4000,
  launcherRampLength:1000,adaptiveNutDetachDistance:300,
  launchSledBrakingDeceleration:100,launchSledBrakingCurve:{getLength:()=>6000},launchRampCurve:[{getLength:()=>2000}],
  queueInfrastructure:{physicalTubeLength:40,curve:{getLength:()=>40000}}}

test('shared architecture counts one complete rail through entry, acceleration, ramp and EET',()=>{
  const r=launcherRailInventory(p,fixture,.1)
  assert.equal(r.massDriver.length,5060)
  assert.equal(r.ramp.length,1000);assert.equal(r.eet.length,6000)
  assert.equal(r.recovery.length,0);assert.equal(r.total.length,12060)
  assert.equal(r.lower.length,0)
})

test('separate architecture counts both horizontal rails and allocates each rail metre exactly once',()=>{
  const r=launcherRailInventory(p,{...fixture,tubeFork:{}},.1)
  const storage=inlineNutStorageLayout(p).length
  assert.equal(r.sections.entrance.length,120)
  assert.equal(r.sections.horizontal.length,10000)
  assert.equal(r.sections.horizontal.sled,5000);assert.equal(r.sections.horizontal.nut,5000)
  assert.equal(r.ramp.length,1300);assert.equal(r.eet.length,6000)
  assert.equal(r.recovery.length,1700+storage)
  assert.equal(r.lower.length,7060+storage)
  assert.equal(r.total.length,12060+r.lower.length)
  assert.equal(Object.values(r.sections).reduce((sum,s)=>sum+s.mass,0),r.total.mass)
  const cost=r.massDriver.cost+r.ramp.cost+r.eet.cost+r.recovery.cost
  assert.ok(Math.abs(cost-r.total.cost)<1e-6)
  assert.equal(r.total.mass,(r.total.length-r.eet.length)*.1*p.launcherMassDriverRailMaterialDensity.value+r.eet.mass)
  assert.equal(r.eet.mass,2000*100*1.5/500e6*2810*6000)
  assert.equal(r.total.materialCost,(r.total.mass-r.eet.mass)*p.launcherMassDriverRailMaterialCost.value+r.eet.materialCost)
  assert.equal(r.total.cost,r.total.materialCost)
})

test('rail engineering lengths ignore exaggerated queue geometry and display scale',()=>{
  const launcher={...fixture,tubeFork:{}}
  const a=launcherRailInventory(p,launcher,.1)
  p.launcherVisualLengthScale.value=100;p.launcherVisualRadiusScale.value=100
  launcher.queueInfrastructure={physicalTubeLength:40,curve:{getLength:()=>400000}}
  assert.deepEqual(launcherRailInventory(p,launcher,.1),a)
})

test('EET guideway responds to sled braking load rather than launch rail dimensions and steel price',()=>{
  const original=launcherRailInventory(p,fixture,.1)
  const changed=launcherRailInventory(p,fixture,10)
  assert.deepEqual(changed.eet,original.eet)
  assert.ok(changed.massDriver.mass>original.massDriver.mass)
  const harder=launcherRailInventory(p,{...fixture,launchSledBrakingDeceleration:200},.1)
  assert.equal(harder.eet.mass,2*original.eet.mass)
  assert.equal(harder.eet.cost,2*original.eet.cost)
})
