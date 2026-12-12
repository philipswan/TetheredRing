import * as THREE from 'three'
import {quaternionFromFrame} from '../curves/SuperCurve.js'
import {RampSuperCurve3} from '../curves/RampSuperCurve3.js'
import {inlineNutStorageLayout,inlineNutStorageState} from './inlineNutStorageLayout.js'
import {resetLauncherVisualScale,applyLauncherVisualScale,visuallyScaleLauncherPoint,launchTrainVisualPivot} from './launcherVisuals.js'

export class InlineNutStorage {
  constructor({params,Class,parent,path,motionCurve}) {
    this.params=params;this.Class=Class;this.path=path;this.refFrame=Class.refFrames[0]
    this.stopTime=path.getDuration();this.motionCurve=motionCurve
    this.layout=inlineNutStorageLayout(params);this.capacity=this.layout.capacity
    const object=new Class(0)
    this.stopFrame=object.frameAt(this.refFrame,this.stopTime)
    this.localCentre=this.stopFrame.centre.clone().sub(this.stopFrame.f.point).applyQuaternion(this.stopFrame.orientation.clone().invert())
    this.prefixDistance=path.getLength()-motionCurve.getLength()
    this.curve=new RampSuperCurve3({...motionCurve.profile,length:motionCurve.getLength()+this.layout.displayLength},motionCurve.start,motionCurve.axis)
    this.curve.name='adaptiveNutStorageCurve'
    this.entries=new Map()
    this.root=new THREE.Group();this.root.name='inlineAdaptiveNutStorage'
    this.root.position.copy(this.stopFrame.f.point);this.root.userData.highlight='massDriver'
    parent.add(this.root)
  }

  frameAt(launchIndex,time,lastLaunch=Infinity) {
    if(this.params.launcherStagedLaunches?.value>0&&launchIndex>=Math.min(this.params.launcherStagedLaunches.value,this.Class.numObjects))return null
    const state=inlineNutStorageState({time,launchIndex,stopTime:this.stopTime,spacing:this.Class.tInc,
      pitch:this.layout.pitch,capacity:this.capacity,
      firstLaunch:1-Math.max(1,Math.round(this.params.launcherPrepopulatedLaunches?.value??0)),
      stride:(this.params.launcherStagedLaunches?.value>0||this.params.launcherPrepopulatedLaunches?.value>0)?1:Math.max(1,this.Class.launchStride??1),
      speed:this.params.adaptiveNutStowingSpeed?.value??2,lastLaunch})
    if(!state) return null
    const distance=this.motionCurve.getLength()+state.distance*(this.layout.displayPitch/this.layout.pitch)
    // Shot-camera queries and model placement use the same fixed storage curve.
    const u=distance/this.curve.getLength()
    const a=this.curve.profile.atDistance(distance)
    const point=this.curve.toWorld(a.px,a.py,a.pz)
    const forward=this.curve.toWorld(a.vx,a.vy,a.vz).normalize()
    const upward=point.clone().addScaledVector(forward,-point.dot(forward)).normalize()
    const orientation=quaternionFromFrame(forward,upward)
    // Grapplers remain in their stopped, disengaged pose while indexing on the
    // electromagnetic storage rail; do not extrapolate screw geometry downstream.
    const f={...this.stopFrame.f,curve:this.curve,point,forward,upward,distance:this.motionCurve.getLength(),d:u,i:u,byT:false,egress:false,fallingBack:false,
      res:{...this.stopFrame.f.res,relevantCurveStartDistance:this.prefixDistance}}
    return {f,position:point.clone(),centre:this.localCentre.clone().applyQuaternion(orientation).add(point),forward,upward,
      rightward:new THREE.Vector3().crossVectors(forward,upward),orientation}
  }

  displayedFrameAt(launchIndex,time,lastLaunch=Infinity) {
    const frame=this.frameAt(launchIndex,time,lastLaunch)
    if(!frame) return null
    return {position:visuallyScaleLauncherPoint(frame.centre,launchTrainVisualPivot(frame,this.Class.vehicleCentreOffset),frame.orientation,this.Class.visualScale),
      forward:frame.forward,upward:frame.upward,rightward:frame.rightward}
  }

  update({time,firstLaunch=0,lastLaunch,visible=true}) {
    this.root.visible=visible&&this.Class.isVisible
    const stride=(this.params.launcherStagedLaunches?.value>0||this.params.launcherPrepopulatedLaunches?.value>0)?1:Math.max(1,this.Class.launchStride??1)
    const wanted=new Set()
    if(visible&&this.Class.isVisible) for(let slot=0;slot<this.capacity;slot++) {
      const k=firstLaunch+slot*stride
      const frame=this.frameAt(k,time,lastLaunch)
      if(!frame) continue
      wanted.add(k)
      let entry=this.entries.get(k)
      if(!entry) {
        const object=new this.Class(k),model=this.Class.acquireModel(object,this.refFrame)
        if(!model) continue
        object.clampedDeltaT=()=>this.stopTime
        object.frameAt=()=>object.parkingFrame
        entry={object,model};this.entries.set(k,entry);this.root.add(model)
      }
      entry.object.parkingFrame=frame
      resetLauncherVisualScale(entry.model)
      entry.object.placeAndOrientModel(entry.model,this.refFrame)
      applyLauncherVisualScale(entry.model,this.Class.visualScale,launchTrainVisualPivot(frame,this.Class.vehicleCentreOffset))
      entry.model.position.sub(this.root.position)
    }
    for(const [k,entry] of this.entries) if(!wanted.has(k)) {
      this.release(entry);this.entries.delete(k)
    }
  }

  release({model}) {
    resetLauncherVisualScale(model);model.removeFromParent();this.Class.releaseModel(model)
  }

  dispose() {
    for(const entry of this.entries.values())this.release(entry)
    this.entries.clear();this.root.removeFromParent()
  }
}
