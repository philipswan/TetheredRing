import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {submergedRampLoadCheck} from '../../src/launcher/submergedRampLoads.js'
const params=createParameterDefinitions()
const sample=(distanceMeters,ground=-100,alt=-20)=>({distanceMeters,section:'ramp',alt,radiusMeters:5,outerRadiusMeters:5,
  terrainElevationMeters:ground,bottomClearanceMeters:alt-5-ground})
const route={samples:[sample(0),sample(100)]}
test('negative proper normal acceleration is supported by moorings and adds upward reaction',()=>{
  const report=submergedRampLoadCheck(route,{length:100,atDistance:()=>({upward:-20})},params)
  assert.equal(report.length,100);assert.equal(report.safe,true)
  assert.equal(report.minAcceleration,-20);assert.equal(report.maxAcceleration,-20)
  assert.ok(report.additionalUpwardMooringLoadPerMeter>0)
  assert.equal(report.maximumDownwardTubeLoadPerMeter,0)
})
test('positive upward guideway force in a submerged unsupported span fails the check',()=>{
  const report=submergedRampLoadCheck(route,{length:100,atDistance:s=>({upward:s/10-5})},params)
  assert.equal(report.safe,false);assert.equal(report.maxAcceleration,5)
  assert.equal(report.criticalDistance,100)
  assert.ok(report.maximumDownwardTubeLoadPerMeter>0)
})
test('rock-supported and dry ramp spans do not cause a submerged-support failure',()=>{
  const report=submergedRampLoadCheck({samples:[sample(0,10),sample(100,10)]},{length:100,atDistance:()=>({upward:20})},params)
  assert.equal(report.length,0);assert.equal(report.safe,true)
})

test('buoyancy can carry positive train reaction without compression trestles',()=>{
 const buoyant={samples:route.samples.map(s=>({...s,netUpliftPerMeter:1e9}))}
 const report=submergedRampLoadCheck(buoyant,{length:100,atDistance:()=>({upward:20})},params)
 assert.equal(report.safe,true);assert.equal(report.maximumDownwardTubeLoadPerMeter,0)
})
