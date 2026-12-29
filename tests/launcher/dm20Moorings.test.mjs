import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {mooringBranches} from '../../src/launcher/catenary.js'
import {DM20,submergedCircleArea,sizeDM20Fan,planTubeMoorings,estimateDM20Moorings} from '../../src/launcher/dm20Moorings.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {geodeticToECEF} from '../../src/physics/geodesy.js'
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`)

test('DM20 reference reproduces published spliced strength, mass, and nominal diameter',()=>{
  const area=.24/970
  near(area*DM20.strength,322000)
  near(Math.sqrt(4*area/(Math.PI*DM20.packing)),.02)
})
test('buoyancy uses displaced outer volume and circular partial immersion',()=>{
  near(submergedCircleArea(5,-5),Math.PI*25)
  near(submergedCircleArea(5,0),Math.PI*25/2)
  assert.equal(submergedCircleArea(5,5),0)
})
test('single vertical line matches closed form including its own buoyancy and 2x engineering factor',()=>{
  const length=5000,load=1e6,factor=2
  const result=sizeDM20Fan({anchor:new Vector3(),attachments:[new Vector3(0,0,length)],loads:[load],up:new Vector3(0,0,1)})
  const stress=DM20.strength/factor,c=stress/((DM20.density-1025)*9.81)
  const expectedArea=load/stress*Math.exp(-length/c)
  const expectedVolume=load/stress*c*(1-Math.exp(-length/c))
  near(result.branches[0].area,expectedArea)
  near(result.mass,expectedVolume*DM20.density,1e-5)
  near(result.branches[0].breakingCapacity/result.branches[0].tension,2)
})
test('DM20 sizing delegates fork geometry to the existing mooring function and uses the ring area rule',()=>{
  const anchor=new Vector3(0,0,6371000),up=new Vector3(0,0,1)
  const attachments=[-150,-50,50,150].map(y=>new Vector3(1000,y,6372000))
  const result=sizeDM20Fan({anchor,attachments,loads:[1e6,1e6,1e6,1e6],up})
  assert.equal(result.branches.length,7)
  near(result.tubeUplift,4e6)
  const existing=mooringBranches.call({shape:2,cableRadius:1,toLocal:(p,target)=>target.copy(p).sub(anchor),
    constantStress:{allowableStress:DM20.strength/2,effectiveDensity:DM20.density-1025,gravity:9.81}},
    attachments.reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(attachments.length),anchor,attachments)
  for(let i=0;i<result.branches.length;i++){
    const branch=result.branches[i]
    near(branch.breakingCapacity/branch.tension,2)
    assert.deepEqual(branch.points,existing[i].points.map(p=>p.clone().add(anchor).toArray()))
    if(branch.parent!==null)assert.deepEqual(branch.from,result.branches[branch.parent].to)
  }
  const deeper=sizeDM20Fan({anchor:new Vector3(0,0,6370000),attachments,loads:[1e6,1e6,1e6,1e6],up})
  assert.ok(deeper.totalLength>result.totalLength&&deeper.mass>result.mass)
})
test('anchor plan queries actual laterally offset bathymetry and prices mass only at approved $55/kg',async()=>{
  const params=createParameterDefinitions();params.launcherMooringMaterial.value='dm20';params.launcherSubmergedTubeMassRatio.value=0;const ellipsoid={a:6378137,f:1/298.257223563}
  params.launcherMassDriverMooringSpacing.value=1000;params.launcherMassDriverMooringForkLevels.value=2
  const position=lon=>{const p=geodeticToECEF(0,lon,-100,ellipsoid);return [p.x,p.y,p.z]}
  const route={lengthMeters:1000,samples:[0,1000].map(s=>({distanceMeters:s,positionMeters:position(s/111320),alt:-100,
    terrainElevationMeters:-1100,outerRadiusMeters:5.012,radiusMeters:5}))}
  const calls=[]
  const plan=await planTubeMoorings(route,params,{ellipsoid,hasOcean:true},async(lat,lon)=>{
    calls.push([lat,lon]);return {heightMeters:lat>0?-1200:-1800}
  })
  assert.equal(calls.length,plan.stations.length*2);assert.ok(calls[0][0]*calls[1][0]<0)
  assert.notEqual(plan.stations[0].anchors[0].terrainElevationMeters,plan.stations[0].anchors[1].terrainElevationMeters)
  const estimate=estimateDM20Moorings(plan,params,()=>5000)
  assert.ok(estimate.anchorCost>0)
  near(estimate.anchorCost,estimate.stations.reduce((sum,s)=>sum+s.anchorCost,0))
  for(const station of estimate.stations)for(let i=0;i<station.anchors.length;i++) {
    const cost=station.anchorEstimates[i]
    near(cost.depth,-station.anchors[i].terrainElevationMeters)
    near(cost.tension,station.fans[i].anchorTension)
    assert.equal(cost.engineeringFactor,params.launcherMooringEngineeringFactor.value)
  }

  assert.equal(estimate.anchorCount,plan.stations.length*2);assert.ok(estimate.netUplift>0&&estimate.mass>0)
  near(estimate.cost,estimate.mass*55)
  const supported=estimateDM20Moorings(plan,params,()=>5000,{supportedSpans:[{submerged:true,distance:500,span:1000}]})
  assert.equal(supported.mass,0);assert.equal(supported.cost,0);assert.equal(supported.anchorCount,0)
  const unloaded=estimateDM20Moorings(plan,params,()=>1000)
  assert.ok(unloaded.netUplift>estimate.netUplift&&unloaded.mass>estimate.mass)
  const missing=await planTubeMoorings(route,params,{ellipsoid,hasOcean:true},async()=>null)
  assert.equal(missing.stations.length,0);assert.ok(missing.unusableLength>0)
})

test('carbon fibre with a reinforced outer wall retains the specified mass ratio',async()=>{
  const params=createParameterDefinitions(),ellipsoid={a:6378137,f:1/298.257223563}
  params.launcherMassDriverMooringForkLevels.value=2
  const route={lengthMeters:1000,samples:[0,1000].map(s=>{
    const p=geodeticToECEF(0,s/111320,-100,ellipsoid)
    return {distanceMeters:s,positionMeters:[p.x,p.y,p.z],alt:-100,terrainElevationMeters:-3100,outerRadiusMeters:4.512,radiusMeters:4.5}
  })}
  const plan=await planTubeMoorings(route,params,{ellipsoid,hasOcean:true},async()=>({heightMeters:-3100}))
  params.launcherSubmergedTubeMassRatio.value=0
  const bare=estimateDM20Moorings(plan,params,()=>5000)
  params.launcherSubmergedTubeMassRatio.value=.9
  const ballasted=estimateDM20Moorings(plan,params,()=>5000)
  assert.equal(ballasted.material,'carbonFiber')
  near(ballasted.cost/ballasted.mass,22)
  near(ballasted.loadedNetUplift/ballasted.grossBuoyancy,.1)
  assert.ok(ballasted.netUplift>ballasted.loadedNetUplift)
  assert.ok(ballasted.mass<bare.mass)
  assert.ok(ballasted.ballastMass>0)
})
