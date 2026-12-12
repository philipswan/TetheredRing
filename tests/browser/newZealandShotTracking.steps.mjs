import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
/* global window */
export default async function({page,screenshot}) {
  const fixture=JSON.parse(await readFile(new URL('../fixtures/newZealandVehicleLookAt.shot.json',import.meta.url),'utf8'))
  const report=await page.evaluate(async fixture=>{
    const {app}=window.tetheredRing
    const {Vector3}=await import('/node_modules/three/build/three.module.js')
    const {repairNewZealandVehicleLookAt}=await import('/src/shots/NewZealandShotSettings.js')
    app.shots.pause();app.camera.stopTracking();app.shots.loadShot(structuredClone(fixture));app.shots.setViewMode('shot')
    const originalTarget=fixture.camera.keyframes[0].target
    const measure=time=>{
      app.shots.setPlayhead(time);app.step(0);app.scene.updateMatrixWorld(true)
      const C=app.launchSystem.movingObjectClass('virtualLaunchVehicles'),object=C.activeObjects.get(0)
      if(!object?.model)throw new Error('Vehicle model is missing at shot time '+time)
      const centre=object.model.localToWorld(new Vector3(0,C.hullCentre,0))
      const target=app.camera.controls.target
      return {time,simTime:app.clock.time,targetGap:target.distanceTo(centre),screen:centre.clone().project(app.camera3d).toArray()}
    }
    app.shots.shot.camera.keyframes[0].target=[...originalTarget]
    const before=measure(35)
    repairNewZealandVehicleLookAt(app.shots.shot)
    const samples=[0,10,20,30,35,40,50,60,71.15].map(measure)
    measure(35);app.render()
    return {before,samples,shotCamera:app.shots.drivesCamera,interactiveTracking:app.camera.tracking,
      opacity:app.launchSystem.tubeModelObject.massDriverTubeMaterial1.opacity,
      savedTarget:app.shots.shot.camera.keyframes[0].target}
  },fixture)
  console.log('Actual New Zealand shot camera:',JSON.stringify(report))
  assert.ok(report.before.targetGap>4900,'reproduces the saved off-centre target')
  assert.ok(Math.abs(report.before.screen[0])>0.5,'reproduces vehicle near the edge at 35 seconds')
  assert.ok(report.shotCamera);assert.equal(report.interactiveTracking,false)
  assert.equal(report.opacity,0.075)
  assert.deepEqual(report.savedTarget,[0,0,0])
  for(const sample of report.samples) {
    assert.ok(sample.targetGap<0.001,`shot target drift at ${sample.time}s: ${sample.targetGap}m`)
    assert.ok(Math.hypot(sample.screen[0],sample.screen[1])<1e-6)
  }
  await screenshot('shot-35-seconds')
}
