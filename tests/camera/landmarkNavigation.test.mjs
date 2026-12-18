import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Group} from 'three'
import {createLandmarkFlight} from '../../src/camera/landmarkFlight.js'
import {launcherLandmarks} from '../../src/camera/launcherLandmarks.js'
const radius=6371000
const start={position:[radius+100,0,0],target:[radius,0,0],up:[0,0,1],orbitUp:[0,0,1],fov:45}
const destination={point:new Vector3(radius*Math.cos(.01),radius*Math.sin(.01),0),extent:100}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)

test('flight preserves the departure pose, reaches the exact landmark, and uses the reference facility framing',()=>{
  const at=createLandmarkFlight(start,destination)
  assert.deepEqual(at(0),start)
  assert.deepEqual(at(1).target,destination.point.toArray())
  near(new Vector3().fromArray(at(1).position).distanceTo(destination.point),Math.hypot(1068.648756,428.538816,-268.906595))
  assert.equal(at(.5).fov,45)
})

test('long flights pull back for context and follow the globe instead of cutting through it',()=>{
  const at=createLandmarkFlight(start,destination)
  const middle=at(.5),focus=new Vector3().fromArray(middle.target)
  near(focus.length(),radius)
  assert.ok(new Vector3().fromArray(middle.position).distanceTo(focus)>1000)
  for(let i=0;i<=100;i++)assert.ok(at(i/100).position.every(Number.isFinite))
})

test('coincident and opposite destinations remain finite',()=>{
  for(const point of [new Vector3(...start.target),new Vector3(-radius,0,0)]) {
    const at=createLandmarkFlight(start,{point,extent:50})
    for(let i=0;i<=10;i++)for(const key of ['position','target','up'])assert.ok(at(i/10)[key].every(Number.isFinite))
  }
})

test('landmarks follow architecture, storage changes, and parent transforms',()=>{
  const planetCoordSys=new Group();planetCoordSys.position.set(100,0,0)
  const curve={getPointAt:u=>new Vector3(radius,u*100,0),getTangentAt:()=>new Vector3(0,1,0),getLength:()=>100}
  const root=new Group();root.position.set(radius,10,0);planetCoordSys.add(root)
  const l={launchRampCurve:[curve,curve],massDriver2Curve:curve,queueInfrastructure:{curve},stashingFacility:{root},evacuatedTubeCurve:curve,launchSledBrakingCurve:curve}
  const app={launchSystem:l,planetCoordSys,d:{}}
  const list=launcherLandmarks(app)
  assert.ok(!list.some(p=>p.id==='fork'))
  assert.ok(list.some(p=>p.label==='Acceleration screws start'))
  assert.ok(list.some(p=>p.label==='Launch train staging facility'))
  assert.ok(!list.some(p=>p.id==='acceleration-middle'))
  assert.equal(list.find(p=>p.id==='sled-storage').point.x,radius+100)
  l.tubeFork={start:10,end:30,at:s=>({centre:new Vector3(radius,s,0)})}
  l.inlineNutStorage={curve};root.position.y=20
  const next=launcherLandmarks(app)
  assert.equal(next.find(p=>p.id==='fork').point.y,20)
  assert.equal(next.find(p=>p.id==='sled-storage').point.y,20)
  assert.ok(next.some(p=>p.id==='nut-storage'))
  assert.equal(new Set(next.map(p=>p.id)).size,next.length)
  assert.deepEqual(launcherLandmarks({launchSystem:null}),[])
})
