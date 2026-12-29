import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const before=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering
  const {Vector3,Quaternion}=await import('/node_modules/three/build/three.module.js')
  const original=v.camera.quaternion.toArray(),target=app.camera.controls.target.clone(),distance=v.camera.position.distanceTo(target)
  const up=v.tracked.upward,offset=v.camera.position.clone().sub(target).applyQuaternion(new Quaternion().setFromAxisAngle(up,.6))
  app.camera.controls.stopMotion?.();app.camera.setState({...app.camera.getState(),position:target.clone().add(offset).toArray()})
  const turned=v.camera.quaternion.angleTo(new Quaternion().fromArray(original))
  v.resetOrbit()
  return {original,distance,turned,time:app.clock.time,rotateSpeed:app.camera.controls.rotateSpeed,damping:app.camera.controls.dampingFactor,enabled:app.camera.controls.enableDamping,axis:new Vector3(0,0,1).applyQuaternion(v.camera.quaternion).toArray()}
 })
 assert.ok(before.turned>.5&&before.rotateSpeed<=.2&&before.damping>=.15&&before.enabled)
 await page.waitForFunction(()=>!window.bracketEngineering.orbitResetActive,{timeout:90000})
 const after=await page.evaluate(async before=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering,{Quaternion}=await import('/node_modules/three/build/three.module.js')
  return {angle:v.camera.quaternion.angleTo(new Quaternion().fromArray(before.original)),distance:v.camera.position.distanceTo(app.camera.controls.target),targetError:app.camera.controls.target.distanceTo(v.tracked.point),time:app.clock.time,tracking:app.camera.tracking}
 },before)
 console.log('Damped orbit reset:',JSON.stringify({before,after}))
 assert.ok(after.angle<.001&&Math.abs(after.distance-before.distance)<.001&&after.targetError<.001&&after.tracking)
 assert.equal(after.time,before.time)
 await screenshot('reset-orbit')
}
