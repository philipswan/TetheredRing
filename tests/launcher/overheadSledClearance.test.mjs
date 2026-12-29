import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {applyPreset} from '../../src/presets/presets.js'
import {launchSledLayout,createLaunchSledBody} from '../../src/launcher/LaunchSledGeometry.js'
import {upperRailOffset,rampTunnelEnvelope} from '../../src/launcher/separateNutRecovery.js'
import {massDriverRailModel} from '../../src/launcher/MassDriverRail.js'
import {LineSuperCurve3} from '../../src/curves/LineSuperCurve3.js'
import {SuperCurvePath} from '../../src/curves/SuperCurvePath.js'
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`)
const configured=preset=>{const store=new ParameterStore(createParameterDefinitions());applyPreset(preset,store.definitions,{});store.derive();return store}

test('overhead sled reaches the acceleration bore clearance and enlarges the ramp bore',()=>{
 for(const preset of ['bracketEngineering','newZealandLauncher']) {
  const store=configured(preset),p=store.derived,compact={...p};delete compact.launchSledUpperRailOffset
  const before=launchSledLayout(compact),after=launchSledLayout(p),ramp=rampTunnelEnvelope(p)
  assert.ok(upperRailOffset(p)>upperRailOffset(compact)+.5)
  assert.ok(after.top-after.bottom>before.top-before.bottom+.5)
  const currentRail=upperRailOffset(p),groundRadius=p.launcherMassDriverTubeInnerRadius.value
  store.set('launcherUpperSledTubeClearance',.5);store.derive()
  assert.ok(currentRail-upperRailOffset(store.derived)>.25)
  assert.equal(store.derived.launcherMassDriverTubeInnerRadius.value,groundRadius)
  store.set('launcherUpperSledTubeClearance',.25);store.derive()
  assert.equal(after.thickness,before.thickness);assert.deepEqual(after.finSlot,before.finSlot)
  assert.ok(ramp.radius>rampTunnelEnvelope(compact).radius+.2)
  assert.equal(p.elevatedEvacuatedTubeInnerRadius.value,p.launcherMassDriverTubeInnerRadius.value)
  // Check the actual production sled mesh, including the inverted overhead body.
  const body=createLaunchSledBody(p),point=new Vector3();let maxRadius=0
  body.position.set(p.launchSledSidewaysOffset.value,0,p.launchSledUpwardsOffset.value)
  body.updateMatrixWorld(true)
  body.traverse(o=>{if(o.geometry){const a=o.geometry.attributes.position
   for(let i=0;i<a.count;i++){point.fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld);maxRadius=Math.max(maxRadius,Math.hypot(point.x,point.z))}
  }})
  near(p.launcherMassDriverTubeInnerRadius.value-p.launcherMassDriverBracketRibWidth.value-maxRadius,p.launcherUpperSledTubeClearance.value)
  body.traverse(o=>{o.geometry?.dispose();o.material?.dispose()})
 }
})

test('roof fitting is stable across derives, exaggeration, and architecture switches',()=>{
 const store=configured('bracketEngineering')
 const snapshot=()=>[store.derived.launcherMassDriverTubeInnerRadius.value,store.derived.elevatedEvacuatedTubeInnerRadius.value,upperRailOffset(store.derived),rampTunnelEnvelope(store.derived).radius]
 const initial=snapshot()
 for(const exaggeration of [1,50,100,1]){store.set('visualExaggerationX',exaggeration);store.derive();assert.deepEqual(snapshot(),initial)}
 store.set('launcherArchitecture',0);store.derive()
 assert.equal(store.derived.launchSledUpperRailOffset,undefined)
 assert.equal(store.derived.elevatedEvacuatedTubeInnerRadius.value,store.get('elevatedEvacuatedTubeInnerRadius'))
 store.set('launcherArchitecture',1);store.derive();assert.deepEqual(snapshot(),initial)
})

test('production upper rail meshes keep one height through acceleration, ramp, and EET',()=>{
 const store=configured('bracketEngineering'),p=store.derived,path=new SuperCurvePath()
 for(const [i,name] of ['massDriver2Curve','launchRampCurve1','launchSledBrakingCurve'].entries()){
  const c=new LineSuperCurve3(new Vector3(0,i*100,0),new Vector3(0,(i+1)*100,0),new Vector3(0,0,1));c.name=name;path.add(c)
 }
 path.updateArcLengths();p.numVirtualMassDriverRails.value=3
 for(const scale of [1,50]){
  p.launcherVisualRadiusScale.value=scale
  const factory=new massDriverRailModel(p)
  for(let i=0;i<3;i++){
   const mesh=factory.createModel(path,i);mesh.geometry.computeBoundingBox()
   const b=mesh.geometry.boundingBox,rail=upperRailOffset(p),half=p.launcherMassDriverRailHeight.value/2
   near(b.min.z/scale,rail-half);near(b.max.z/scale,rail+half)
   mesh.geometry.dispose()
  }
  factory.massDriverRailMaterials.forEach(m=>m.dispose())
 }
})
