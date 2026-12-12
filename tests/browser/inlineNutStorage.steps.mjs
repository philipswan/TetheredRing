import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  const report=await page.evaluate(async()=>{
    const {app}=window.tetheredRing
    const {Vector3}=await import('/node_modules/three/build/three.module.js')
    app.shots.pause();app.shots.setViewMode('free');app.camera.stopTracking()
    for(const [key,value] of Object.entries({showEarthsSurface:false,showOcean:false,visualExaggerationX:1,
      launcherStagedLaunches:0,numVirtualLaunchVehicles:1,numVirtualLaunchSleds:1,numVirtualAdaptiveNuts:1,numLaunchesPerDay:4,showStashingFacility:true,showAdaptiveNuts:true}))app.store.set(key,value)
    app.store.derive();app.applyAllParameters()
    const l=app.launchSystem,C=l.movingObjectClass('virtualAdaptiveNuts'),storage=l.inlineNutStorage
    const stop=storage.stopTime,stride=C.launchStride,interval=stride*C.tInc,capacity=storage.capacity
    const tubeId=l.nutRecoveryInfrastructure.id,tubeLength=storage.curve.length
    const point=storage.root.position.clone(),forward=l.launchRampCurve[0].getTangentAt(1)
    const up=point.clone().normalize(),right=new Vector3().crossVectors(forward,up).normalize()
    const target=app.planetCoordSys.localToWorld(point.clone().addScaledVector(forward,storage.layout.length/2))
    app.camera.controls.target.copy(target)
    app.camera3d.position.copy(target).addScaledVector(right,storage.layout.pitch*6).addScaledVector(up,storage.layout.pitch)
    app.camera3d.up.copy(up);app.camera3d.fov=45;app.camera3d.updateProjectionMatrix();app.camera.controls.update()
    const seek=relative=>{const t=C.launcherStartDelayInSeconds+(stop+relative)/C.slowDownPassageOfTime;app.shots.jumpToSimTime(t);app.step(0)}
    seek(-0.01)
    const before=l.movingObjectFrameAt('virtualAdaptiveNuts',0,app.clock.time).position
    seek(0.01)
    const after=l.movingObjectFrameAt('virtualAdaptiveNuts',0,app.clock.time).position
    const handoffCount=(C.activeObjects.get(0)?.model?1:0)+(storage.entries.has(0)?1:0)
    seek(5)
    const first=storage.entries.get(0).model.position.clone()
    const distanceAtFive=storage.frameAt(0,C.adjustedTime(app.clock.time)).f.point.distanceTo(point)
    seek(Math.min(20,interval/2))
    const earlyCount=storage.entries.size
    seek(interval+1)
    const secondCount=storage.entries.size,identities=[...storage.entries.keys()]
    seek((capacity+3)*interval+storage.layout.length/2+20)
    const fullCount=storage.entries.size,fixed=storage.capacity===capacity&&storage.curve.length===tubeLength&&l.nutRecoveryInfrastructure.id===tubeId
    const firstTarget=storage.frameAt(0,C.adjustedTime(app.clock.time)).f.point.distanceTo(point)
    const lastTarget=storage.frameAt((capacity-1)*stride,C.adjustedTime(app.clock.time)).f.point.distanceTo(point)
    const noExtraLaunches=C.activeObjects.size===0
    seek(5)
    const rewind=storage.entries.size===1&&storage.entries.get(0).model.position.distanceTo(first)<1e-6
    seek((capacity-1)*interval+storage.layout.length/2+20);app.render()
    return {noRampFacility:!!l.stashingFacility&&!l.stashingFacility.components.nut,handoffSpeed:l.adaptiveNutBrakingProfile.tTos(l.adaptiveNutBrakingProfile.duration),
      handoffDistance:before.distanceTo(after),handoffCount,distanceAtFive,earlyCount,secondCount,identities,stride,interval,
      capacity,fullCount,fixed,firstTarget,lastTarget,noExtraLaunches,rewind}
  })
  console.log('Fixed inline nut storage:',JSON.stringify(report))
  assert.ok(report.noRampFacility&&report.fixed&&report.rewind&&report.noExtraLaunches)
  assert.ok(Math.abs(report.handoffSpeed-2)<1e-6)
  assert.equal(report.handoffCount,1);assert.ok(report.handoffDistance<0.05)
  assert.ok(Math.abs(report.distanceAtFive-10)<0.01)
  assert.equal(report.earlyCount,1);assert.equal(report.secondCount,2)
  assert.deepEqual(report.identities,[0,report.stride])
  assert.equal(report.fullCount,report.capacity);assert.ok(report.firstTarget>report.lastTarget)
  await screenshot('fixed-storage')
}
