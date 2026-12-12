import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  for(const [architecture,x] of [[0,1],[0,50],[1,50],[0,100]]) {
    const report=await page.evaluate(async({architecture,x})=>{
      const {app}=window.tetheredRing
      app.shots.pause();app.shots.setViewMode('free');app.camera.stopTracking()
      app.store.set('launcherArchitecture',architecture);app.store.set('visualExaggerationX',x)
      app.store.set('showEarthsSurface',false);app.store.set('showOcean',false)
      app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
      const l=app.launchSystem,C=l.movingObjectClass('virtualLaunchSleds'),p=l.polyCurveForrf2.fallBack
      const sled=l.stashingFacility,nut=l.nutStashingFacility
      const seek=t=>{app.shots.jumpToSimTime(C.launcherStartDelayInSeconds+t/C.slowDownPassageOfTime);app.step(0)}
      const release=l.sequentialLaunchRelease.time
      seek(release+0.01)
      const firstSleds=[...sled.entries.keys()],firstNuts=nut?[...nut.entries.keys()]:[...l.inlineNutStorage.entries.keys()]
      seek(C.tInc+release+1)
      const allSleds=[...sled.entries.keys()],allNuts=nut?[...nut.entries.keys()]:[...l.inlineNutStorage.entries.keys()]
      const count=l.scene.children.filter(o=>['launchSledStashingFacility','adaptiveNutStashingFacility'].includes(o.name)).length
      return {architecture,x,powered:p.accelerationDuration>0&&p.freeCoastDuration>0,
        sameBrake:p.brakingDeceleration===l.launchSledBrakingDeceleration,
        sledKinds:Object.keys(sled.components),nutKinds:nut?Object.keys(nut.components):[],
        inline:!!l.inlineNutStorage,separate:!nut||sled.root.position.distanceTo(nut.root.position)>10,
        sledOnRamp:l.stashingRampDistance>0&&l.stashingRampDistance<l.launchRampCurve[1].getLength(),
        nutOnRamp:!nut||l.nutStashingRampDistance>0&&l.nutStashingRampDistance<l.launchRampCurve[1].getLength(),
        firstSleds,firstNuts,allSleds,allNuts,count,delay:C.tInc,
        sledStation:l.stashingRampDistance,nutStation:l.nutStashingRampDistance}
    },{architecture,x})
    console.log('Architecture storage:',JSON.stringify(report))
    assert.ok(report.powered&&report.sameBrake&&report.separate&&report.sledOnRamp&&report.nutOnRamp)
    assert.deepEqual(report.sledKinds,['sled'])
    assert.deepEqual(report.firstSleds,['sled:0']);assert.deepEqual(report.allSleds,['sled:0','sled:1'])
    assert.equal(report.firstNuts.length,1);assert.equal(report.allNuts.length,2)
    if(architecture===0){assert.deepEqual(report.nutKinds,['nut']);assert.equal(report.count,2);assert.equal(report.inline,false)}
    else {assert.equal(report.count,1);assert.equal(report.inline,true)}
    await screenshot(`architecture-${architecture}-${x}x`)
  }
}
