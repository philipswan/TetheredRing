import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {reinforcedConcreteSection} from '../../src/launcher/submergedTubeWall.js'
import {tubeConcreteInventory} from '../../src/launcher/tubeConcreteInventory.js'
import {createTubeWallGeometry} from '../../src/launcher/tubeWallGeometry.js'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),`${a} != ${b}`)

test('outer wall reaches 95% installed mass / final displaced water mass, preserving the bore',()=>{
 const p=createParameterDefinitions(),input={radius:4.5,baseOuterRadius:4.512,altitude:-150,installedMassPerMeter:8000}
 const w=reinforcedConcreteSection(p,input)
 near(w.loadedInstalledMassPerMeter/w.displacedWaterMassPerMeter,.95)
 near(w.loadedNetUpliftPerMeter/w.displacedWaterMassPerMeter/9.81,.05)
 near(w.netUpliftPerMeter-w.loadedNetUpliftPerMeter,w.trainMassPerMeter*9.81)
 assert.equal(w.innerRadius,4.5);assert.ok(w.outerRadius>4.512)
 near(w.steelMassPerMeter/p.launcherMassDriverTubeMaterial0Density.value/w.volumePerMeter,.02)
 near(w.costPerMeter,w.concreteMassPerMeter*p.costOfConcrete.value+w.steelMassPerMeter*p.launcherMassDriverTubeMaterial0Cost.value)
 const expectedVolume=(.95*1025*Math.PI*4.512**2-8000-w.trainMassPerMeter)/(.98*2400+.02*p.launcherMassDriverTubeMaterial0Density.value-.95*1025)
 near(w.volumePerMeter,expectedVolume)
})
test('partial immersion and capsule sections use the final displaced shape',()=>{
 const p=createParameterDefinitions()
 for(const [altitude,separation,pinch] of [[-.5,0,0],[-20,4,0],[-20,4,.7]]){
  const w=reinforcedConcreteSection(p,{radius:4.5,baseOuterRadius:4.512,altitude,installedMassPerMeter:5000,separation,pinch})
  near(w.loadedInstalledMassPerMeter/w.displacedWaterMassPerMeter,.95)
 }
})
test('no extra jacket is needed above water or when the tube already meets its mass target',()=>{
 const p=createParameterDefinitions()
 for(const [altitude,installedMassPerMeter] of [[100,8000],[-100,100000]]){
 const w=reinforcedConcreteSection(p,{radius:4.5,baseOuterRadius:4.512,altitude,installedMassPerMeter})
 assert.equal(w.thickness,0);assert.equal(w.costPerMeter,0)
 }
})
test('rendered hollow wall has distinct inner and outer surfaces and annular end faces',()=>{
 const stations=[0,100].map(z=>({centre:new Vector3(0,0,z),radius:4.5,outerRadius:6,up:new Vector3(0,1,0),forward:new Vector3(0,0,1),along:z/100}))
 const g=createTubeWallGeometry(stations,{origin:new Vector3(),orientation:new Quaternion(),scale:1})
 const p=g.attributes.position;let inner=false,outer=false
 for(let i=0;i<p.count;i++){const r=Math.hypot(p.getX(i),p.getY(i));inner||=Math.abs(r-4.5)<1e-5;outer||=Math.abs(r-6)<1e-5;assert.ok(r>=4.5-1e-5)}
 assert.ok(inner&&outer&&g.userData.hollowWall);assert.ok(g.index.count>0);g.dispose()
})


test('concrete inventory prices jacket and hemispherical end cap once and excludes buried sections',()=>{
 const p=createParameterDefinitions()
 const route={lengthMeters:100,samples:[0,100].map(distanceMeters=>({distanceMeters,positionMeters:[6371000,0,distanceMeters],alt:-100,terrainElevationMeters:-1000,radiusMeters:4.5,baseOuterRadiusMeters:4.512,outerRadiusMeters:6}))}
 const w=reinforcedConcreteSection(p,{radius:4.5,baseOuterRadius:4.512,altitude:-100,installedMassPerMeter:8000+p.evacuatedTubeInteriorPressure.value/(287.05*p.evacuatedTubeInteriorTemperature.value)*Math.PI*4.5**2})
 const plain=tubeConcreteInventory(route,p,8000),capped=tubeConcreteInventory(route,p,8000,{includeEndCap:true})
 near(plain.volume,w.volumePerMeter*100);near(plain.cost,w.costPerMeter*100)
 near(capped.volume-plain.volume,2*Math.PI/3*(w.outerRadius**3-4.512**3))
 near(capped.cost,capped.concreteMass*p.costOfConcrete.value+capped.steelMass*p.launcherMassDriverTubeMaterial0Cost.value)
 route.samples.forEach(s=>{s.terrainElevationMeters=-50})
 assert.equal(tubeConcreteInventory(route,p,8000).cost,0)
})


test('train weight is local, cached values follow mass edits, and visual scaling does not change ballast',()=>{
 const p=createParameterDefinitions(),input={radius:4.5,baseOuterRadius:4.512,altitude:-150,installedMassPerMeter:8000}
 const original=reinforcedConcreteSection(p,input)
 p.launcherVisualLengthScale={value:100};p.launcherVisualRadiusScale={value:100};p.launchVehicleScaleFactor.value=100
 near(reinforcedConcreteSection(p,input).thickness,original.thickness)
 p.launchVehicleEmptyMass.value*=2
 assert.ok(reinforcedConcreteSection(p,input).thickness<original.thickness)
 const recovery=reinforcedConcreteSection(p,{...input,sectionName:'recovery'})
 near(recovery.trainMass,p.launcherAdaptiveNutMass.value)
 near(original.netUpliftPerMeter-original.loadedNetUpliftPerMeter,original.trainMassPerMeter*9.81)
})
