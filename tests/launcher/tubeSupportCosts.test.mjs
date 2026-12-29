import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {suspensionCableEstimate,tubeSupportCosts} from '../../src/launcher/tubeSupportCosts.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'

test('ring support quarters fan hardware and divides station-keeping power by ten',()=>{
  const base={tubeMass:240,baselineFanMass:200,baselineFanCapitalCost:50000}
  const unsupported=tubeSupportCosts(base)
  assert.equal(unsupported.fanMass,200);assert.equal(unsupported.totalMass,440)
  assert.equal(unsupported.fanCapitalCost,50000);assert.equal(unsupported.powerFactor,1)
  const supported=tubeSupportCosts({...base,cables:{supportedFraction:1,mass:12,cost:264}})
  assert.equal(supported.fanMass,50);assert.equal(supported.totalMass,302)
  assert.equal(supported.fanCapitalCost,12500);assert.ok(Math.abs(supported.powerFactor-.1)<1e-12)
  assert.equal(supported.cableCost,264)
  const half=tubeSupportCosts({...base,cables:{supportedFraction:.5,mass:6,cost:132}})
  assert.equal(half.fanMass,125);assert.equal(half.powerFactor,.55)
})

test('carbon fiber mass integrates real fork area and length and ignores visual settings',()=>{
  const params=new ParameterStore(createParameterDefinitions()).derived
  const tubeCurve={getLength:()=>100,getPointAt:u=>new Vector3(1000,u*100,0),getNormalAt:()=>new Vector3(1,0,0)}
  const ringCurves=[{getPointAt:u=>new Vector3(1100,u*100,0)}]
  const station={distance:50,start:0,end:100,count:4,levels:2}
  const input={params,tubeCurve,tubeRadius:0,plan:{tubeLength:100,ringLength:100,ringCurves,
    supported:[{station,ringPosition:.5}]}}
  const cables=suspensionCableEstimate(input)
  assert.equal(cables.supportedFraction,.5)
  assert.ok(cables.volume>Math.PI*.1**2*100)
  assert.equal(cables.mass,cables.volume*1790)
  assert.equal(cables.cost,cables.mass*22)
  params.launcherVisualRadiusScale.value=100;params.launcherVisualLengthScale.value=100
  assert.deepEqual(suspensionCableEstimate(input),cables)
  params.launcherSuspensionTetherRadius.value=.2
  assert.ok(Math.abs(suspensionCableEstimate(input).mass/cables.mass-4)<1e-10)
  assert.equal(suspensionCableEstimate({...input,plan:{...input.plan,supported:[]}}).mass,0)
})
