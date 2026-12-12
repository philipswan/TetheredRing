import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  for(const x of [1,50,100]) {
    const report=await page.evaluate(async x=>{
      const {app}=window.tetheredRing
      const {MovingVirtualObject}=await import('/src/launcher/VirtualObject.js')
      app.shots.pause();app.shots.setViewMode('free');app.camera.stopTracking()
      app.store.set('visualExaggerationX',x);app.store.derive();app.applyAllParameters()
      await app.launchSystem.terrainReady
      const l=app.launchSystem,C=l.movingObjectClass('virtualLaunchVehicles'),queue=MovingVirtualObject.queueMotion
      const classes=['virtualLaunchVehicles','virtualLaunchSleds','virtualAdaptiveNuts'].map(key=>l.movingObjectClass(key))
      const positions=t=>classes.map(Class=>[0,1].map(k=>new Class(k).frameAt(Class.refFrames[0],t-k*Class.tInc).f.point))
      const start=positions(0)
      const countdownStill=[-5,-1,-0.001].every(t=>positions(t).every((pair,i)=>pair.every((point,k)=>point.distanceTo(start[i][k])<1e-6)))
      const early=positions(2)
      const firstMoves=early.every((pair,i)=>pair[0].distanceTo(start[i][0])>1)
      const secondWaits=early.every((pair,i)=>pair[1].distanceTo(start[i][1])<1e-6)
      const untilClear=positions(queue.advanceDelay)
      const waitsForClearance=untilClear.every((pair,i)=>pair[1].distanceTo(start[i][1])<1e-6)
      const indexed=positions(queue.advanceDelay+queue.advanceDuration)
      const origin=l.feederRailCurve.getPointAt(0)
      const secondReady=indexed.every(pair=>pair[1].distanceTo(origin)<1e-5)
      const release=l.sequentialLaunchRelease
      const lifecycleWait=queue.advanceDelay>=release.nut&&queue.advanceDelay>=release.sled&&queue.advanceDelay>=release.vehicle
      const seek=t=>{app.shots.jumpToSimTime(C.launcherStartDelayInSeconds+t/C.slowDownPassageOfTime);app.step(0)}
      seek(release.time+0.01)
      const firstRecovered=l.inlineNutStorage.entries.has(0)&&l.stashingFacility.entries.has('sled:0')
      const sledOnly=Object.keys(l.stashingFacility.components).join(',')==='sled'
      seek(C.tInc+release.time+1)
      const bothRecovered=l.inlineNutStorage.entries.size===2&&l.stashingFacility.entries.size===2
      const leadPositions=[0,1,2,5,10,queue.advanceDelay/2,queue.advanceDelay,C.tInc]
      let minGap=Infinity
      for(let t=0;t<=C.tInc;t+=0.1) {
        const pair=positions(t)[0]
        minGap=Math.min(minGap,pair[0].distanceTo(pair[1]))
      }
      app.shots.jumpToSimTime(41.0805);app.step(0);app.render()
      return {x,countdownStill,firstMoves,secondWaits,waitsForClearance,secondReady,minGap,lifecycleWait,firstRecovered,sledOnly,bothRecovered,release,
        span:queue.displaySpacing-10,delay:queue.advanceDelay,interval:C.tInc,leadPositions}
    },x)
    console.log('Queued launch order:',JSON.stringify(report))
    assert.ok(report.countdownStill&&report.firstMoves&&report.secondWaits&&report.waitsForClearance&&report.secondReady)
    assert.ok(report.lifecycleWait&&report.firstRecovered&&report.sledOnly&&report.bothRecovered)
    assert.ok(report.minGap>=report.span-1,'the second train cannot catch the first while indexing')
    await screenshot(`queue-order-${x}x`)
  }
}
