import assert from 'node:assert/strict'
import checkHandoff from './overheadSledStashing.steps.mjs'
/* global window */
export default async function(context) {
  const {page}=context
  const report=await page.evaluate(async()=>{
    const {app}=window.tetheredRing
    app.store.set('evacuatedTubeInteriorPressure',5);app.store.derive();app.applyAllParameters()
    await app.launchSystem.terrainReady
    const l=app.launchSystem,p=l.polyCurveForrf2.fallBack,params=app.store.derived
    const top=l.rampStartDistance(l.polyCurveForrf2)+l.launchRampCurve[1].getLength()
    return {duration:p.duration,motorDuration:p.accelerationDuration,freeCoastDuration:p.freeCoastDuration,
      motorCutoff:p.speedAt(p.accelerationDuration),brakingEntrySpeed:p.brakingEntrySpeed,
      brakeAcceleration:p.brakingDeceleration,eetBrake:l.launchSledBrakingDeceleration,
      brakingDuration:p.brakingDuration,brakingDistance:p.brakingDistance,
      startError:Math.abs(p.distanceAt(p.coastDuration)-top),
      station:l.stashingRampDistance,rampLength:l.launchRampCurve[1].getLength(),
      pressure:params.evacuatedTubeInteriorPressure.value,temperature:params.evacuatedTubeInteriorTemperature.value,
      area:l.recoverySpecs.launchSledReturnFrontalArea.value,density:l.recoverySpecs.launchSledReturnAirDensity.value,
      dragAt100:l.recoverySpecs.launchSledReturnDragAt100.value,spacing:l.cadence.spacing,
      stopped:p.speedAt(p.duration),end:p.endDistance}
  })
  console.log('Powered sled return:',JSON.stringify(report))
  assert.ok(report.station>0&&report.station<report.rampLength)
  assert.equal(report.pressure,5);assert.ok(report.area>0&&report.dragAt100>0)
  assert.equal(report.brakeAcceleration,report.eetBrake)
  assert.ok(report.startError<1e-6&&Math.abs(report.motorCutoff-100)<1e-6)
  assert.equal(report.stopped,0)
  await checkHandoff(context)
  const changed=await page.evaluate(async()=>{
    const {app}=window.tetheredRing
    app.store.set('evacuatedTubeInteriorPressure',1);app.store.derive();app.applyAllParameters()
    await app.launchSystem.terrainReady
    return {end:app.launchSystem.polyCurveForrf2.fallBack.endDistance,
      density:app.launchSystem.recoverySpecs.launchSledReturnAirDensity.value}
  })
  assert.ok(changed.end<report.end,'lower pressure must reduce drag and lengthen the braking distance')
  assert.ok(Math.abs(changed.density-report.density/5)<1e-12)
}
