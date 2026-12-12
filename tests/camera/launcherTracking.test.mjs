import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {ObjectTracker} from '../../src/camera/ObjectTracker.js'

test('launch tracking follows the live launch index after reference frames are rebuilt',()=>{
  let simTime=175.7077,base=100
  const parent=new Group();parent.position.set(10,20,30)
  const oldFrame={timeSinceStart:simTime,wedges:[{virtualLaunchVehicles:[{
    launchIndex:0,getFuturePosition:()=>new Vector3(100,0,0),
    getFutureFrame:()=>({forward:new Vector3(0,1,0),upward:new Vector3(0,0,1)})}]}]}
  const launch={scene:parent,refFrames:[oldFrame],activeLaunchIndicesAt:()=>[0],
    movingObjectFrameAt:(name,index,time)=>({position:new Vector3(base+time,0,0),
      forward:new Vector3(0,1,0),upward:new Vector3(0,0,1)})}
  const tracker=new ObjectTracker(()=>({simTime,launchSystem:launch}))
  assert.equal(tracker.findNearest('launchVehicle',new Vector3()),true)
  const initial=tracker.getPosition()
  base=500;simTime=179;launch.refFrames=[{timeSinceStart:simTime,wedges:[]}]
  assert.ok(tracker.getPosition().distanceTo(new Vector3(689,20,30))<1e-8)
  assert.ok(tracker.getPosition().distanceTo(initial)>400)
  assert.ok(tracker.getPosition(2).distanceTo(new Vector3(691,20,30))<1e-8)
  assert.equal(tracker.getFrame().forward.y,1)
})
