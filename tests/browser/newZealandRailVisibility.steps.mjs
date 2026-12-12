import assert from 'node:assert/strict'
import verifyTracking from './newZealandTracking.steps.mjs'
/* global window */
export default async function({page,screenshot}) {
  await verifyTracking({page,screenshot})
  const report=await page.evaluate(()=>{
    const {app}=window.tetheredRing
    app.store.set('visualExaggerationX',100);app.store.derive();app.updateLauncher();app.step(0)
    const launch=app.launchSystem
    const Rail=launch.objectClasses.find(c=>c.className==='virtualMassDriverRails')
    const frame=Rail.refFrames[0]
    const objects=frame.wedges.flatMap(w=>w.virtualMassDriverRails??[])
    return {modeled:objects.filter(o=>o.model?.visible).length,baseRange:frame.cameraRange,
      distance:app.camera3d.position.distanceTo(app.camera.tracker.getPosition()),fov:app.camera3d.fov,
      showRail:app.d.showMassDriverRail.value,offset:launch.railModelObject.displayZ,
      lowerOffset:100*app.d.launchRailUpwardsOffset.value+(1-100)*app.d.launchVehicleUpwardsOffset.value,
      recoveryHighlighted:launch.nutRecoveryInfrastructure.userData.highlight==='massDriver'}
  })
  console.log('Upper rail telephoto visibility:',JSON.stringify(report))
  assert.equal(report.showRail,true);assert.ok(report.modeled>0)
  assert.ok(report.distance>report.baseRange,'tests the old distance cutoff')
  assert.ok(report.offset>report.lowerOffset)
  assert.ok(report.recoveryHighlighted)
  await screenshot('upper-rail')
  await page.evaluate(()=>{
    const {app}=window.tetheredRing
    const settings={showEarthsSurface:true,showOcean:true,earthTextureOpacity:0.25,
      highlightMassDrivers:true,highlightLaunchVehicles:true,showStars:false,showClouds:false,
      underwaterVisibility:100000,sunDayOfYear:30,sunTimeOfDayUTC:22.5}
    for(const [key,value] of Object.entries(settings))app.store.set(key,value)
    app.store.derive()
    for(const key of Object.keys(settings))app.gui.dispatch(key)
    app.step(0);app.render()
  })
  await screenshot('contrast-preview')
}
