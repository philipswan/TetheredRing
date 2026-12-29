import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.bracketEngineering,{timeout:240000})
 const report=await page.evaluate(async()=>{
  const app=window.tetheredRing.app,v=window.bracketEngineering,l=app.launchSystem,p=app.d
  const {upperRailOffset,rampTunnelEnvelope}=await import('/src/launcher/separateNutRecovery.js')
  const {launchSledLayout}=await import('/src/launcher/LaunchSledGeometry.js')
  const {virtualLaunchSled}=await import('/src/launcher/LaunchSled.js')
  const layout=launchSledLayout(p),sled=Object.create(virtualLaunchSled.prototype);sled.launchIndex=0
  const samples=[163.318,168,170.4,171.4].map(time=>{
   const frame=sled.frameAt(virtualLaunchSled.refFrames[0],virtualLaunchSled.adjustedTime(l.animationTimeAt(time)))
   return {time,curve:frame.f.curve.name,addedDisplacement:frame.position.distanceTo(frame.f.point)}
  })
  app.shots.pause();v.state.component='launchVehicle';app.shots.jumpToSimTime(170.4);v.followComponent({resetOrientation:true});v.draw({force:true})
  return {groundRadius:p.launcherMassDriverTubeInnerRadius.value,eetRadius:p.elevatedEvacuatedTubeInnerRadius.value,ramp:rampTunnelEnvelope(p),
   railHeight:upperRailOffset(p),renderedRailHeight:l.railModelObject.displayZ,sledHeight:layout.top-layout.bottom,samples,
   hasRise:!!l.launchSledBrakingCurve.sledRailLiftAt}
 })
 console.log('Constant overhead rail:',JSON.stringify(report))
 assert.equal(report.eetRadius,report.groundRadius);assert.equal(report.hasRise,false)
 assert.ok(report.sledHeight>2);assert.ok(report.ramp.radius>2.9)
 assert.equal(report.renderedRailHeight,report.railHeight)
 assert.ok(report.samples.every(s=>s.addedDisplacement===0))
 await screenshot('eet')
 await page.evaluate(()=>{const {app}=window.tetheredRing,v=window.bracketEngineering;app.shots.jumpToSimTime(168);v.draw({force:true})})
 await screenshot('ramp')
}
