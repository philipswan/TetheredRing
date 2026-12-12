import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  for(const exaggeration of [1,20,100]) {
    const result=await page.evaluate(async x=>{
      const {app}=window.tetheredRing
      const {launchQueueLayout,queuedTrainState}=await import('/src/launcher/launchQueue.js')
      app.shots.pause();app.shots.setViewMode('free');app.camera.stopTracking()
      app.store.set('visualExaggerationX',x);app.store.set('showEarthsSurface',false);app.store.set('showOcean',false)
      app.store.derive();app.applyAllParameters()
      const l=app.launchSystem,C=l.movingObjectClass('virtualAdaptiveNuts'),s=l.inlineNutStorage,p=app.store.derived
      const queue=launchQueueLayout(p),id=l.nutRecoveryInfrastructure.id,length=s.curve.length
      const seek=t=>{app.shots.jumpToSimTime(C.launcherStartDelayInSeconds+t/C.slowDownPassageOfTime);app.step(0)}
      seek(-0.1)
      const waiting=C.activeLaunchIndices(-0.1,C.refFrames[0].curve.getDuration())
      const separation=queuedTrainState(-C.tInc-0.1,{...queue,period:C.tInc}).behind-queuedTrainState(-0.1,{...queue,period:C.tInc}).behind
      seek(s.stopTime+1)
      const first=[...s.entries.keys()]
      seek(s.stopTime+C.tInc+queue.spacing+100)
      const parked=[...s.entries.keys()]
      const fixed=id===l.nutRecoveryInfrastructure.id&&length===s.curve.length
      const lastFront=2*s.layout.displayPitch+s.layout.displayFront
      const endpointError=Math.abs(s.layout.displayLength-Math.max(0,lastFront))
      const noThird=C.activeLaunchIndices(C.adjustedTime(app.clock.time),C.refFrames[0].curve.getDuration()).length===0
      return {x,waiting,separation,displaySpan:(queue.front-queue.aft)*p.launcherVisualLengthScale.value,first,parked,fixed,endpointError,noThird,capacity:s.capacity,interval:C.tInc}
    },exaggeration)
    console.log('Two New Zealand launches:',JSON.stringify(result))
    assert.deepEqual(result.waiting,[0,1]);assert.deepEqual(result.first,[0]);assert.deepEqual(result.parked,[0,1])
    assert.ok(result.separation>result.displaySpan);assert.ok(result.fixed&&result.noThird)
    assert.equal(result.capacity,2);assert.ok(result.endpointError<1e-6)
    await screenshot(`two-launches-${exaggeration}x`)
  }
}
