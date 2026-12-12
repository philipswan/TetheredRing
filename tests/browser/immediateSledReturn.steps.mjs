import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
  for(const architecture of [0,1]) {
    const report=await page.evaluate(async architecture=>{
      const {app}=window.tetheredRing
      app.shots.pause();app.camera.stopTracking()
      app.store.set('launcherArchitecture',architecture);app.store.derive();app.applyAllParameters()
      await app.launchSystem.terrainReady
      const l=app.launchSystem,C=l.movingObjectClass('virtualLaunchSleds'),path=l.polyCurveForrf2,p=path.fallBack
      const sled=new C(0),stop=path.getDuration(),ref=C.refFrames[0]
      const before=sled.frameAt(ref,stop),after=sled.frameAt(ref,stop+0.1)
      return {architecture,motor:app.store.derived.launchSledReturnMotorAcceleration.value,
        speedAtZero:p.speedAt(0),speedAtTenth:p.speedAt(.1),distanceAtTenth:p.distanceAt(0)-p.distanceAt(.1),
        frameMovement:before.position.distanceTo(after.position),returning:after.f.fallingBack,
        timeTo100:p.accelerationDuration,cutoff:p.speedAt(p.accelerationDuration),
        stationOnRamp:l.stashingRampDistance>0&&l.stashingRampDistance<l.launchRampCurve[1].getLength()}
    },architecture)
    console.log('Immediate sled return:',JSON.stringify(report))
    assert.equal(report.motor,10);assert.equal(report.speedAtZero,0)
    assert.ok(report.speedAtTenth>1&&report.distanceAtTenth>.05&&report.frameMovement>.05)
    assert.ok(report.returning&&report.stationOnRamp)
    assert.ok(Math.abs(report.cutoff-100)<1e-6)
  }
}
