import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  const report=await page.evaluate(async()=>{
    const {app}=window.tetheredRing
    const {applyViewState}=await import('/src/ui/ViewStatus.js')
    const {Vector3}=await import('/node_modules/three/build/three.module.js')
    const view={time:175.7077,sunDayOfYear:215,sunTimeOfDayUTC:24,
      camera:{position:[359507.18,-4241864.4,-4850731.938],target:[359885.83,-4024781.207,-4933143.593],
        up:[0.156287,-0.611025,-0.77603],orbitUp:[0.156287,-0.611025,-0.77603],fov:1.4},
      parameters:{showEarthsSurface:false,showOcean:false,visualExaggerationX:100}}
    applyViewState(app,view);app.shots.setViewMode('free');app.step(0)
    app.camera.toggleTracking(0,{toggle:false})
    for(let i=0;i<181;i++)app.camera.update(app.clock.time,0,1/60)
    const measure=()=>{
      const C=app.launchSystem.movingObjectClass('virtualLaunchVehicles'),object=C.activeObjects.get(app.camera.tracker.target.launchIndex)
      app.scene.updateMatrixWorld(true)
      const centre=object?.model?.localToWorld(new Vector3(0,C.hullCentre,0))
      const point=app.camera.tracker.getPosition(),target=app.camera.controls.target
      return {time:app.clock.time,tracking:app.camera.tracking,curve:object?.frameAt(C.refFrames[0],object.clampedDeltaT(C.refFrames[0])).f.curve.name,
        centreGap:centre?.distanceTo(point),targetGap:target.distanceTo(point),screen:centre?.project(app.camera3d).toArray(),
        model:!!object?.model,indices:[...C.activeObjects.keys()],refTime:C.refFrames[0].timeSinceStart,
        trackedRefTime:app.camera.tracker.target?.refFrame?.timeSinceStart}
    }
    const samples=[measure()]
    for(const t of [175.8,176,178]){app.shots.jumpToSimTime(t);app.step(0);samples.push(measure())}
    app.store.set('visualExaggerationX',120);app.store.derive();app.updateLauncher();app.step(0);samples.push(measure())
    app.shots.jumpToSimTime(179);app.step(0);samples.push(measure())
    app.render();return {samples,extension:app.launchSystem.queueInfrastructure?.tubeLength??0}
  })
  console.log('NZ exaggerated tracking:',JSON.stringify(report))
  assert.ok(report.extension>0)
  for(const sample of report.samples) {
    assert.ok(sample.model,'tracked vehicle has a rendered model')
    assert.ok(sample.centreGap<0.001,`rendered centre differs by ${sample.centreGap} m`)
    assert.ok(sample.targetGap<0.001,`camera target differs by ${sample.targetGap} m`)
    assert.ok(Math.hypot(sample.screen[0],sample.screen[1])<1e-6,'vehicle remains centred at narrow FOV')
  }
  await screenshot('tracked')
}
