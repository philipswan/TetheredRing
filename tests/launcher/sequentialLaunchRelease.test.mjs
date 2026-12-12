import test from 'node:test'
import assert from 'node:assert/strict'
import {sequentialLaunchReleaseTime} from '../../src/launcher/sequentialLaunchRelease.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {inlineNutStorageLayout} from '../../src/launcher/inlineNutStorageLayout.js'
import {planStashingStorage} from '../../src/launcher/stashingFacility.js'
import {Vector3} from 'three'

test('departure release waits for the complete sled return and transfer, nut parking and vehicle exit',()=>{
  const params=createParameterDefinitions(),path=t=>({getDuration:()=>t})
  params.launcherArchitecture.value=1
  const options={params,nutPath:path(100),sledPath:{...path(200),fallBack:{duration:600}},vehiclePath:path(300)}
  let release=sequentialLaunchReleaseTime(options)
  assert.equal(release.sled,815);assert.equal(release.time,815)
  options.vehiclePath=path(900)
  release=sequentialLaunchReleaseTime(options)
  assert.equal(release.time,900)
  options.nutPath=path(1000)
  release=sequentialLaunchReleaseTime(options)
  const layout=inlineNutStorageLayout(params),speed=params.adaptiveNutStowingSpeed.value
  assert.equal(release.nut,1000+layout.capacity*layout.pitch/speed+speed)
  assert.equal(release.time,release.nut)
})

test('sled-only ramp storage has no nut slots or nut receiving envelope',()=>{
  const plan=planStashingStorage({capacity:2,halfSizes:{sled:new Vector3(2,10,2)},
    stopCentres:{sled:new Vector3(0,0,3)},tubeRadius:5})
  assert.deepEqual(Object.keys(plan.slots),['sled'])
  assert.equal(plan.slots.sled.length,2)
  assert.ok(Number.isFinite(plan.size.x)&&plan.size.x>0)
})

test('an overhead rail governs transfer clearance even when it is above the tube',()=>{
  const plan=planStashingStorage({capacity:2,halfSizes:{sled:new Vector3(2,10,2)},
    stopCentres:{sled:new Vector3(0,0,9)},tubeRadius:5,screwTop:-2,railTop:12})
  assert.ok(plan.transferHeights.sled-2>=12.5)
})

test('shared-rail dispatch waits for the nut facility transfer rather than inline nut indexing',()=>{
  const params=createParameterDefinitions()
  const release=sequentialLaunchReleaseTime({params,nutPath:{getDuration:()=>1000},
    sledPath:{getDuration:()=>200,fallBack:{duration:600}},vehiclePath:{getDuration:()=>300}})
  assert.equal(release.nut,1015)
  assert.equal(release.time,1015)
})
