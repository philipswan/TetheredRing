import test from 'node:test'
import assert from 'node:assert/strict'
import {terrainClearance,terrainProfilesCSV} from '../../src/launcher/launcherTerrainAnalysis.js'
import {terrainConstructionEstimate,tubeSpanSupport} from '../../src/launcher/terrainConstructionCosts.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'

test('clearance uses tube envelope and preserves unknown terrain',()=>{
  assert.equal(terrainClearance(20,5,30).status,'underground')
  assert.equal(terrainClearance(20,5,22).status,'intersects-ground')
  assert.deepEqual(terrainClearance(20,5,10),{status:'above-ground',centreClearanceMeters:10,bottomClearanceMeters:5})
  assert.equal(terrainClearance(20,5,null).status,'unknown')
})

test('tunnel, exposed and missing lengths are allocated once; crossings are interpolated',()=>{
  const params=createParameterDefinitions()
  const samples=[[-5,0],[5,100],[null,200]].map(([clearance,distanceMeters])=>({distanceMeters,
    bottomClearanceMeters:clearance,terrainElevationMeters:clearance===null?null:10-clearance,alt:15}))
  const result=terrainConstructionEstimate({samples},{massPerMeter:1000,radius:5,tunnelRate:100,params})
  assert.equal(result.tunnelLength,50);assert.equal(result.supportedLength,50);assert.equal(result.unknownLength,100)
  assert.equal(result.tunnelCost,5000);assert.ok(result.supportCost>0)
  const clipped=terrainConstructionEstimate({samples},{from:50,to:100,massPerMeter:1000,radius:5,tunnelRate:100,params})
  assert.equal(clipped.tunnelLength,0);assert.equal(clipped.supportedLength,50)
})

test('marine recovery retains moorings without trestles, and land supports use raw steel cost',()=>{
  const params=createParameterDefinitions()
  const samples=[0,100].map(distanceMeters=>({distanceMeters,alt:-10,terrainElevationMeters:-1000,bottomClearanceMeters:985}))
  const result=terrainConstructionEstimate({samples},{massPerMeter:1000,radius:5,tunnelRate:100,params,sectionName:'recovery'})
  assert.equal(result.underwaterLength,100);assert.equal(result.supportCost,0);assert.equal(result.supportMass,0)
  const pier=tubeSpanSupport({height:100,loadPerMeter:10000,spacing:50,costPerKg:1})
  assert.equal(pier.cost,pier.mass)
})

test('terrain output has 1024 aligned rows with ground distance first and reaches the longer ground path',()=>{
  const sample=(groundDistanceMeters,tubeElevationMeters,terrainElevationMeters)=>({groundDistanceMeters,tubeElevationMeters,terrainElevationMeters})
  const csv=terrainProfilesCSV({sampleSpacingMeters:100,routes:[
    {name:'vehicle',samples:[sample(0,10,1),sample(100,30,2)]},
    {name:'adaptive-nut',samples:[sample(0,10,1),sample(200,-10,5)]}]})
  const rows=csv.split('\n').map(row=>row.split(','))
  assert.equal(rows.length,1025)
  assert.deepEqual(rows[0],['Ground Track Distance (m)','Terrain Alt (m)','Launch Tube Alt (m)','Recovery Tube Alt (m)','Launch Tube Cost (USD/m)','Recovery Tube Cost (USD/m)'])
  assert.ok(rows.every(row=>row.length===6))
  for(let i=1;i<rows.length;i++)assert.ok(Math.abs(Number(rows[i][0])-200*(i-1)/1023)<.00051)
  assert.deepEqual(rows[1],['0.000','1.000','10.000','10.000','',''])
  assert.deepEqual(rows.at(-1),['200.000','5.000','','-10.000','',''])
})

test('ground trace also reaches the EET when it extends beyond recovery',()=>{
  const sample=(groundDistanceMeters,tubeElevationMeters,terrainElevationMeters)=>({groundDistanceMeters,tubeElevationMeters,terrainElevationMeters})
  const csv=terrainProfilesCSV({sampleSpacingMeters:100,routes:[
    {name:'vehicle',samples:[sample(0,10,1),sample(200,100,7)]},
    {name:'adaptive-nut',samples:[sample(0,10,1),sample(100,-5,4)]}]})
  assert.deepEqual(csv.split('\n').at(-1).split(','),['200.000','7.000','100.000','','',''])
})


test('terrain export begins 100 km before the ramp with acceleration altitude and cost',()=>{
  const sample=(groundDistanceMeters,tubeElevationMeters,terrainElevationMeters,sectionCostPerMeter)=>({groundDistanceMeters,tubeElevationMeters,terrainElevationMeters,sectionCostPerMeter})
  const profiles={accelerationRoute:{samples:[sample(-200000,10,-100,20),sample(0,30,0,40)]},
    routes:[{name:'vehicle',samples:[sample(0,30,0,40),sample(50000,100,50,60)]},
      {name:'adaptive-nut',samples:[sample(0,30,0,0),sample(80000,-20,5,70)]}]}
  const rows=terrainProfilesCSV(profiles).split('\n').map(r=>r.split(','))
  assert.equal(rows.length,1025)
  assert.deepEqual(rows[1],['-100000.000','-50.000','20.000','','30.000',''])
  assert.deepEqual(rows.at(-1),['80000.000','5.000','','-20.000','','70.000'])
  assert.ok(rows.slice(1).filter(r=>Number(r[0])<0).every(r=>r[3]===''&&r[5]===''))
  assert.equal(terrainProfilesCSV(profiles,{startDistanceMeters:-50000,sampleCount:4}).split('\n').length,5)
})
