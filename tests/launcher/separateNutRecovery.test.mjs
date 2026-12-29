import {LineSuperCurve3} from '../../src/curves/LineSuperCurve3.js'
import {massDriverRailModel} from '../../src/launcher/MassDriverRail.js'
import {capsuleSection,capsuleContour,createForkTubeGeometry,forkPinch} from '../../src/launcher/forkTubeGeometry.js'
import {Quaternion} from 'three'
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {applyPreset} from '../../src/presets/presets.js'
import {designRamp} from '../../src/launcher/rampMotion.js'
import {RampSuperCurve3} from '../../src/curves/RampSuperCurve3.js'
import {SuperCurvePath} from '../../src/curves/SuperCurvePath.js'
import {recoveryForce, designNutRecovery, designTubeFork, upperRailOffset, forceLimitedRecoveryBraking,rampTunnelEnvelope,recoveryTunnelEnvelope} from '../../src/launcher/separateNutRecovery.js'
import {nutRecoveryCosts} from '../../src/launcher/nutRecoveryCosts.js'
import {attachForkTubeProfile} from '../../src/launcher/nutRecoveryInfrastructure.js'
import {launchSledLayout,createLaunchSledBody} from '../../src/launcher/LaunchSledGeometry.js'

const params = new ParameterStore(createParameterDefinitions()).derived
const mu = 3.986e14
const ramp = designRamp({radius:6371000,exitRadius:6375000,entrySpeed:2000,forwardAcceleration:50,upwardAcceleration:80,mu})
const recovery = designNutRecovery(params,ramp,mu,[0,0,0])
const axis = new Vector3(0,0,1), start = new Vector3(1,0,0)
const mainCurve = new RampSuperCurve3(ramp,start,axis)
mainCurve.name='launchRampCurve1'
const nutCurve = new RampSuperCurve3(recovery.profile,start,axis)
const fork = designTubeFork(params,mainCurve,nutCurve)

test('New Zealand selects overhead sled architecture and other presets reset it',()=>{
  const p=createParameterDefinitions()
  applyPreset('newZealandLauncher',p,{})
  assert.equal(p.launcherArchitecture.value,1)
  applyPreset('default',p,{})
  assert.equal(p.launcherArchitecture.value,0)
})

test('unloaded peak braking force equals loaded peak launch force',()=>{
  const result=recoveryForce(params), a=params.launchVehicleMassDriverForwardAcceleration.value
  const loadedMass=['launcherAdaptiveNutMass','launchSledMass','launchVehicleEmptyMass','launchVehiclePayloadMass','launchVehiclePropellantMass'].reduce((m,k)=>m+params[k].value,0)
  assert.equal(result.deceleration,loadedMass*a/params.launcherAdaptiveNutMass.value)
  assert.equal(result.recoveryForce,result.driveForce)
  assert.equal(recovery.braking.deceleration,result.deceleration)
  const peak=Math.max(...recovery.braking.samples.map(s=>recovery.braking.brakingAt(s.t)))
  assert.ok(Math.abs(peak*params.launcherAdaptiveNutMass.value-result.driveForce)<1e-6)
  assert.ok(recovery.braking.samples.every((s,i,a)=>i===0||s.t>a[i-1].t))
  assert.ok(Math.abs(recovery.braking.tTos(recovery.braking.duration)-params.adaptiveNutStowingSpeed.value)<1e-6)
  assert.ok(Math.abs(recovery.braking.tTod(recovery.braking.duration)-recovery.braking.stopDistance)<1e-8)
  assert.equal(recovery.braking.brakingAt(0),0)
  assert.equal(recovery.braking.endSpeed,params.adaptiveNutStowingSpeed.value)
})

test('recovery follows the ramp to zero drive, crests below its former ramp and finishes level',()=>{
  for(const s of [0,ramp.detach.s*0.5,ramp.detach.s]) {
    assert.ok(mainCurve.getPointAt(s/mainCurve.getLength()).distanceTo(nutCurve.getPointAt(s/nutCurve.getLength()))<1e-7)
  }
  const join=ramp.detach.s
  assert.ok(mainCurve.getTangentAt(join/mainCurve.getLength()).dot(nutCurve.getTangentAt(join/nutCurve.getLength()))>0.999999)
  assert.ok(recovery.braking.stopDistance>recovery.turnLength)
  const points=recovery.geometry.samples
  assert.ok(Math.max(...points.map(a=>a.r))>points[0].r)
  assert.ok(points.at(-1).r<points[0].r)
  const end=nutCurve.getPointAt(1).normalize()
  assert.ok(Math.abs(end.dot(nutCurve.getTangentAt(1)))<1e-7)
})

test('shared tube follows average route, doubles height at split and narrows only the vehicle tube',()=>{
  const mid=(fork.start+fork.end)/2, station=fork.at(mid)
  assert.ok(station.centre.distanceTo(station.a.clone().add(station.b).multiplyScalar(0.5))<1e-8)
  assert.ok(Math.abs((2*fork.radius+fork.at(fork.end).separation)/(2*fork.radius)-2)<1e-7)
  assert.ok(fork.rampRadius<fork.radius)
  const path=new SuperCurvePath();path.add(mainCurve);path.updateArcLengths()
  attachForkTubeProfile(path,fork)
  assert.ok(path.tubeProfileAt(mid/path.getLength()).centre.distanceTo(station.centre)<1e-8)
  assert.equal(path.tubeProfileAt(1).radius,params.elevatedEvacuatedTubeInnerRadius.value)
})

test('additional excavation, shell and track costs add once and shrink ramp tunnel cost',()=>{
  const l={tubeFork:fork,nutRecovery:recovery,adaptiveNutBrakingDeceleration:recovery.braking.deceleration,
    launcherRampLength:ramp.length,launcherMassDriver1Length:1000,launcherMassDriver2Length:10000,launchRampCurve:[nutCurve,mainCurve]}
  const c=nutRecoveryCosts(params,l,0.1), s=c.specs
  assert.ok(s.adaptiveNutRecoveryTunnelCost.value>0)
  assert.ok(s.launcherAdditionalTrackCost.value>0)
  assert.ok(!('launcherForkChamberCost' in s))
  assert.ok(s.launcherRampTunnelSavings.value>0)
  assert.ok(Math.abs(c.total-(s.adaptiveNutRecoveryTunnelCost.value+s.adaptiveNutRecoveryTubeCost.value+s.launcherRecoveryTrackCost.value))<0.00001)
  assert.ok(c.rampWallVolume>0&&c.rampLinerVolume>0)
  assert.equal(nutRecoveryCosts(params,{tubeFork:null},0.1),null)
  l.queueInfrastructure={physicalTubeLength:0,curve:{getLength:()=>100000}}
  assert.equal(nutRecoveryCosts(params,l,0.1).total,c.total,'display-only entrance extension does not change engineering costs')
})

test('overhead sled mirrors its compact fin-clearing rail pocket',()=>{
  const p=structuredClone(params)
  p.launcherArchitecture.value=1
  const after=launchSledLayout(p), body=createLaunchSledBody(p)
  assert.equal(after.centreZ,2*after.vehicleZ-(after.top+after.bottom)/2)
  assert.equal(body.children[0].scale.z,-1)
  assert.ok(upperRailOffset(p)<2*p.launchVehicleUpwardsOffset.value-p.launchRailUpwardsOffset.value)
})

test('capsule keeps fixed width and true semicircles with straight joining walls',()=>{
  const radius=3,separation=6,section=capsuleSection(radius,separation),contour=capsuleContour(radius,separation)
  assert.equal(section.width,6);assert.equal(section.height,12)
  assert.equal(section.area,Math.PI*9+36);assert.equal(section.perimeter,6*Math.PI+12)
  assert.equal(Math.max(...contour.map(p=>p[0])),radius)
  assert.equal(Math.min(...contour.map(p=>p[0])),-radius)
  assert.ok(Math.abs(Math.max(...contour.map(p=>p[1]))-(radius+separation/2))<1e-9)
  for(const [x,z] of contour) {
    if(Math.abs(z)>=separation/2) assert.ok(Math.abs(Math.hypot(x,z-(z>=0?separation/2:-separation/2))-radius)<1e-9)
    else assert.equal(Math.abs(x),radius)
  }
  const stations=[0,10,20].map((y,i)=>({centre:new Vector3(0,y,0),up:new Vector3(0,0,1),split:new Vector3(0,0,i),
    radius,separation:i*3,along:y/20}))
  const geometry=createForkTubeGeometry(stations,{origin:new Vector3(),orientation:new Quaternion()})
  assert.ok([...geometry.attributes.position.array,...geometry.attributes.normal.array].every(Number.isFinite))
  const normal=new Vector3().fromBufferAttribute(geometry.attributes.normal,0)
  assert.ok(normal.x>0,'outer wall normals point outward')
  geometry.dispose()
})

test('Y-junction sidewalls pinch into two tangent circular outlets without a chamber',()=>{
  const radius=3,separation=2*radius,pinch=forkPinch(radius,separation)
  assert.equal(pinch,1)
  const contour=capsuleContour(radius,separation,12,pinch)
  const crotch=contour.filter(([x,z])=>Math.abs(z)<1e-8&&Math.abs(x)<1e-8)
  assert.equal(crotch.length,2)
  for(const [x,z] of contour) assert.ok(Math.abs(Math.hypot(x,z-(z>=0?radius:-radius))-radius)<1e-8)
  assert.equal(forkPinch(radius,radius),0)
})

test('equal-force braking never silently reduces the required peak to satisfy jerk',()=>{
  assert.throws(()=>forceLimitedRecoveryBraking({speed:100,deceleration:1000,jerk:1,mu:0,rotation:[0,0,0],
    stateAt:()=>({px:6371000,py:0,pz:0,vx:0,vy:1,vz:0})}),/configured jerk/)
  const lighter=structuredClone(params)
  lighter.launcherAdaptiveNutMass.value/=2
  const result=recoveryForce(lighter)
  assert.equal(result.recoveryForce,result.driveForce)
  assert.ok(result.deceleration>recoveryForce(params).deceleration)
})

test('equal-force braking on level track preserves the prescribed peak and impulse',()=>{
  const speed=1000,deceleration=100,jerk=2400
  const profile=forceLimitedRecoveryBraking({speed,deceleration,jerk,mu:0,rotation:[0,0,0],
    stateAt:()=>({px:6371000,py:0,pz:0,vx:0,vy:1,vz:0})})
  assert.equal(profile.deceleration,deceleration)
  assert.ok(profile.samples.every((s,i,a)=>i===0||s.t>a[i-1].t))
  assert.ok(Math.abs(profile.duration-(speed/deceleration+2*deceleration/jerk))<1e-6)
  assert.ok(Math.abs(profile.stopDistance-speed*profile.duration/2)<0.001)
})


test('marine location does not delay equal-force recovery braking',()=>{
  const minimumCoastDistance=recovery.braking.stopDistance*1.5
  const delayed=designNutRecovery(params,ramp,mu,[0,0,0],{minimumCoastDistance,marineStartDistance:ramp.detach.s+minimumCoastDistance-100})
  assert.equal(delayed.brakingStartDistance,recovery.brakingStartDistance)
  assert.equal(delayed.length,recovery.length)
  assert.equal(delayed.braking.brakingAt(delayed.braking.coastTime*.9),0)
  assert.equal(delayed.deceleration,recovery.deceleration)
  const curve=new RampSuperCurve3(delayed.profile,start,axis)
  const branch=designTubeFork(params,mainCurve,curve,delayed)
  assert.ok(branch.recoveryTunnelRadius<=branch.radius)
  assert.equal(branch.recoveryRadiusAt(branch.recoveryCouplingStart),branch.recoveryTunnelRadius)
  assert.equal(branch.recoveryRadiusAt(branch.recoveryCouplingEnd),branch.radius)
  const before=branch.recoveryRadiusAt(branch.recoveryCouplingStart-1)
  assert.equal(before,branch.recoveryTunnelRadius)
})


test('compact circular tunnel envelopes preserve half-metre clearance around existing hardware',()=>{
  const rampBore=rampTunnelEnvelope(params),nutBore=recoveryTunnelEnvelope(params)
  assert.ok(rampBore.radius<params.launcherMassDriverTubeInnerRadius.value)
  assert.ok(nutBore.radius<params.launcherMassDriverTubeInnerRadius.value)
  assert.ok(Number.isFinite(rampBore.centre)&&Number.isFinite(nutBore.centre))
  const clearance=params.launcherTunnelClearance.value,reach=params.launcherMassDriverScrewThreadRadius.value+params.adaptiveNutGrapplerMagnetThickness.value+params.adaptiveNutGrapplerPadLiftAwayDistance.value
  for(const side of [-1,1])for(const dx of [-reach,reach])for(const dz of [-reach,reach]) {
    const radius=Math.hypot(side*params.launcherMassDriverScrewSidewaysOffset.value+dx,params.launcherMassDriverScrewUpwardsOffset.value+dz-nutBore.centre)
    const rib=nutBore.radius*params.launcherMassDriverBracketRibWidth.value/params.launcherMassDriverTubeInnerRadius.value
    assert.ok(nutBore.radius-rib-radius>=clearance-1e-8)
  }
  assert.equal(fork.rampCentreOffsetAt(fork.end),0)
  assert.equal(fork.rampCentreOffsetAt(mainCurve.getLength()),0)
})


test('display exaggeration extends the common Y until its displayed circular branches separate',()=>{
  const displayed=designTubeFork(params,mainCurve,nutCurve,recovery,10)
  assert.equal(displayed.start,fork.start)
  assert.ok(displayed.end>fork.end)
  assert.ok(Math.abs(displayed.at(displayed.end).separation-20*fork.radius)<1e-7)
  assert.equal(displayed.rampRadius,fork.rampRadius)
  assert.equal(designTubeFork(params,mainCurve,nutCurve,recovery).end,fork.end)
})

test('Hawaii preset creates an overhead rail mesh rather than the shared bottom rail', () => {
  const p=createParameterDefinitions()
  applyPreset('toMarsHawaii',p,{})
  assert.equal(p.launcherArchitecture.value,1)
  const curve=new LineSuperCurve3(new Vector3(6371000,0,0),new Vector3(6371000,100,0),new Vector3(1,0,0))
  curve.name='launchSledBrakingCurve'
  p.numVirtualMassDriverRails.value=1
  for(const scale of [1,50]) {
    p.launcherVisualRadiusScale.value=scale
    const factory=new massDriverRailModel(p),mesh=factory.createModel(curve,0)
    mesh.position.copy(curve.getPointAt(.5));mesh.quaternion.copy(curve.getQuaternionAt(.5));mesh.updateMatrixWorld()
    const vertices=mesh.geometry.attributes.position
    let min=Infinity
    for(let i=0;i<vertices.count;i++) {
      const vertex=new Vector3().fromBufferAttribute(vertices,i).applyMatrix4(mesh.matrixWorld)
      min=Math.min(min,vertex.sub(curve.getPointAt(.5)).dot(curve.getNormalAt(.5)))
    }
    assert.ok(min>0,'every rail vertex is above the centreline in world coordinates')
    mesh.geometry.dispose()
  }
})

test('bracket engineering enables production tube and rail geometry', () => {
  const p=createParameterDefinitions()
  applyPreset('bracketEngineering',p,{})
  assert.equal(p.showMassDriverTube.value,true)
  assert.equal(p.showMassDriverRail.value,true)
  assert.equal(p.showMassDriverBrackets.value,true)
})
