import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const result=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering
  const {closestCurveDistance}=await import('/src/camera/curveEngineeringCamera.js')
  const {TRACKED_OBJECTS}=await import('/src/camera/TrackedObjects.js')
  const c=key=>v.gui.controllersRecursive().find(c=>c.property===key)
  const targetError=()=>{
   const f=app.launchSystem.movingObjectFrameAt(TRACKED_OBJECTS[v.state.component].className,0,app.clock.time),curve=f.curve
   const p=curve.getPointAt(closestCurveDistance(curve,f.position)/curve.getLength());app.planetCoordSys.localToWorld(p)
   return p.distanceTo(app.camera.controls.target)
  }
  const first=v.camera.position.clone(),offset=v.camera.position.distanceTo(app.camera.controls.target)
  c('startPosition').setValue(27);c('endPosition').setValue(29);c('distanceBetween').setValue(.5);v.draw()
  const blended={time:app.clock.time,position:v.state.position,moved:first.distanceTo(v.camera.position),offset:v.camera.position.distanceTo(app.camera.controls.target),error:targetError()}
  const components=[]
  for(const component of ['launchVehicle','launchSled','adaptiveNut']){
   c('component').setValue(component);v.draw()
   const Class=app.launchSystem.movingObjectClass(TRACKED_OBJECTS[component].className),model=Class.activeObjects.get(0)?.model
   components.push({component,error:targetError(),tracking:app.camera.tracking,actual:model&&app.scene.getObjectById(model.id)===model})
  }
  app.shots.jumpToSimTime(28.25);v.draw()
  return {blended,offset,components,redLineTime:app.clock.time,position:v.state.position,sameScene:v.scene===app.scene,properties:v.gui.controllersRecursive().map(c=>c.property)}
 })
 console.log('Component tracking and time scrub:',JSON.stringify(result))
 assert.equal(result.blended.time,28);assert.equal(result.blended.position,28)
 assert.ok(result.blended.moved>1&&Math.abs(result.offset-result.blended.offset)<.01&&result.blended.error<.001)
 assert.ok(result.components.every(c=>c.error<.001&&c.tracking&&c.actual))
 assert.equal(result.redLineTime,28.25);assert.equal(result.position,28.25);assert.ok(result.sameScene)
 assert.ok(result.properties.includes('component')&&!result.properties.includes('curve')&&!result.properties.includes('time'))
 await screenshot('tracked-nut')
}
