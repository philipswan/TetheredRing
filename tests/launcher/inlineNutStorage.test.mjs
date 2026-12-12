import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {inlineNutStorageLayout,inlineNutStorageState} from '../../src/launcher/inlineNutStorageLayout.js'
import {InlineNutStorage} from '../../src/launcher/InlineNutStorage.js'
import {RampSuperCurve3} from '../../src/curves/RampSuperCurve3.js'
import {quaternionFromFrame} from '../../src/curves/SuperCurve.js'
import {adaptiveNutBodyEnvelope,launchTrainOffsets} from '../../src/launcher/launchAssemblyLayout.js'

const params=()=>{const p=new ParameterStore(createParameterDefinitions()).derived;p.numLaunchesPerDay.value=2;return p}

test('inline storage sizes physical capacity independently of visual exaggeration',()=>{
  const p=params(),layout=inlineNutStorageLayout(p)
  assert.equal(layout.capacity,2)
  assert.ok(layout.pitch>0&&layout.length>2*layout.pitch)
  p.launcherVisualLengthScale.value=100
  const display=inlineNutStorageLayout(p)
  assert.equal(display.length,layout.length)
  assert.ok(display.displayLength<100*layout.length)
  assert.equal(display.displayLength,2*display.displayPitch+display.displayFront)
  assert.equal(inlineNutStorageLayout(p,7).capacity,7)
})

test('recovery endpoint clears the nut front, excluding the empty vehicle space at every scale',()=>{
  const p=params(),envelope=adaptiveNutBodyEnvelope(p)
  const pivot=launchTrainOffsets(p).vehicleForward+
    (p.launchVehicleBodyLength.value+p.launchVehicleNoseconeLength.value)/2*
    p.launchSystemForwardScaleFactor.value*p.launchVehicleScaleFactor.value
  for(const x of [1,20,100]) {
    p.launcherVisualLengthScale.value=x
    const layout=inlineNutStorageLayout(p)
    const nutFront=layout.capacity*layout.displayPitch+pivot+
      (envelope.front*p.launchSystemForwardScaleFactor.value-pivot)*x
    assert.ok(Math.abs(layout.displayLength-nutFront-p.adaptiveNutStopClearance.value)<1e-8)
  }
})

test('fixed slots fill from the back at stowing speed without pushing parked nuts',()=>{
  const state=(time,launchIndex)=>inlineNutStorageState({time,launchIndex,stopTime:100,spacing:20,pitch:30,capacity:4,speed:2,lastLaunch:8})
  assert.equal(state(100,0),null)
  assert.equal(state(101,0).distance,2)
  assert.equal(state(112,0).distance,24)
  assert.equal(state(120,1),null)
  for(const time of [120.001,122,125,132,145,172,300]) {
    const a=state(time,0),b=state(time,1)
    assert.ok(a.distance-b.distance>=30-1e-9)
    assert.ok(a.speed<=2&&b.speed<=2)
  }
  assert.equal(state(300,0).distance,120)
  assert.equal(state(300,3).distance,30)
  assert.equal(state(300,4),null,'no slot beyond fixed capacity')
  assert.equal(inlineNutStorageState({time:300,launchIndex:1,stopTime:100,spacing:20,pitch:30,capacity:4,stride:3,speed:2}),null,
    'a launch not shown by the simulation never spawns a stored nut')
})

function fixture() {
  const p=params(),radius=6371000
  const profile={length:1000,duration:10,samples:[],atTime:()=>({s:1000,v:0}),atDistance:s=>{
    const a=s/radius;return {s,r:radius,px:radius*Math.cos(a),py:radius*Math.sin(a),pz:0,
      vx:-Math.sin(a),vy:Math.cos(a),vz:0}
  }}
  const curve=new RampSuperCurve3(profile,new THREE.Vector3(1,0,0),new THREE.Vector3(0,0,1))
  curve.name='launchRampCurve0'
  const parent=new THREE.Group(),path={getDuration:()=>10,getLength:()=>1000},released=[],changes=[]
  class Nut {
    static tInc=100;static isVisible=true;static visualScale={radius:1,length:1};static refFrames=[{curve:path}]
    constructor(k){this.launchIndex=k}
    frameAt(){
      const point=curve.getPointAt(1),forward=curve.getTangentAt(1),upward=curve.getNormalAt(1)
      const orientation=quaternionFromFrame(forward,upward)
      return {f:{point,res:{relevantCurveStartDistance:0}},position:point.clone(),centre:point.clone().addScaledVector(forward,5),forward,upward,orientation}
    }
    static acquireModel(){const model=new THREE.Group();model.visible=true;parent.add(model);return model}
    static releaseModel(model){released.push(model)}
    placeAndOrientModel(model){const f=this.frameAt();model.position.copy(f.position);model.quaternion.copy(f.orientation)}
  }
  const storage=new InlineNutStorage({params:p,Class:Nut,parent,path,motionCurve:curve,onCapacityChange:c=>changes.push(c)})
  const update=time=>storage.update({time,spacing:100,lastLaunch:5})
  return {storage,update,parent,released,changes}
}

test('stored nuts retain models, follow the track, use fixed capacity, and rewind deterministically',()=>{
  const {storage,update,parent,released,changes}=fixture()
  update(10);assert.equal(storage.entries.size,0)
  update(22);assert.equal(storage.entries.size,1)
  const first=storage.entries.get(0).model.position.clone()
  update(122);assert.equal(storage.entries.size,2)
  parent.updateMatrixWorld(true)
  for(const [k,entry] of storage.entries) {
    const centre=entry.model.localToWorld(new THREE.Vector3(0,5,0))
    assert.ok(centre.distanceTo(storage.displayedFrameAt(k,122,5).position)<1e-6)
    assert.equal(entry.model.parent,storage.root)
  }
  update(622);assert.equal(storage.entries.size,2);assert.equal(storage.capacity,2)
  assert.deepEqual(changes,[])
  update(22);assert.equal(storage.entries.size,1);assert.equal(storage.capacity,2)
  assert.ok(storage.entries.get(0).model.position.distanceTo(first)<1e-8)
  assert.ok(released.length>=1)
  storage.dispose();assert.equal(storage.entries.size,0);assert.equal(storage.root.parent,null)
})

test('fixed storage dispatch limit retains the final moving nut until its actual handoff',async()=>{
  const {MovingVirtualObject}=await import('../../src/launcher/VirtualObject.js')
  const previous=MovingVirtualObject.inlineStorageLaunchLimit
  try {
    MovingVirtualObject.inlineStorageLaunchLimit=2
    class Nut extends MovingVirtualObject {static numObjects=1;static launchStride=3;static tInc=20}
    assert.deepEqual(Nut.activeLaunchIndices(60,80),[3])
    assert.deepEqual(Nut.activeLaunchIndices(120,80),[3])
    assert.deepEqual(Nut.activeLaunchIndices(150,80),[])
  } finally {MovingVirtualObject.inlineStorageLaunchLimit=previous}
})
