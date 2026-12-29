import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
 const report=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,l=app.launchSystem
  app.shots.pause();await l.terrainReady
  const {launchSledLayout}=await import('/src/launcher/LaunchSledGeometry.js')
  const layout=launchSledLayout(app.store.derived)
  const offset=(layout.aft+layout.length/2)*app.store.derived.launchSystemForwardScaleFactor.value
  const path=l.polyCurveForrf2,profile=path.fallBack,rampStart=l.rampStartDistance(path),rampLength=l.launchRampCurve[1].getLength()
  return {station:l.stashingRampDistance,rampLength,offset,
   brakingDistance:profile.brakingDistance,
   brakingCentre:profile.brakingStartDistance+offset-rampStart,
   stoppedCentre:profile.endDistance+offset-rampStart,
   facility:!!l.stashingFacility,immediateSpeed:profile.speedAt(.01)}
 })
 console.log('Sled ramp storage:',JSON.stringify(report))
 assert.ok(report.facility)
 assert.ok(report.station>0&&report.station<=report.rampLength)
 assert.ok(Math.abs(report.brakingCentre-report.rampLength)<1e-6)
 assert.ok(Math.abs(report.stoppedCentre-report.station)<1e-6)
 assert.ok(report.immediateSpeed>0)
}
