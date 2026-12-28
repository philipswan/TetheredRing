/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:120000})
 const result=await page.evaluate(async()=>{
  const v=window.grapplerEngineering
  await v.planningReady
  const p=key=>v.params[key].value,mass=p('launcherAdaptiveNutMass')
  const loaded=mass+p('launchSledMass')+p('launchVehicleEmptyMass')+p('launchVehiclePayloadMass')+p('launchVehiclePropellantMass')
  return {architecture:p('launcherArchitecture'),recovery:!!v.launch.recovery,
   driveForce:loaded*v.launch.motion.acceleration,brakeForce:mass*v.launch.braking.deceleration,error:v.buildError?.message}
 })
 assert.equal(result.architecture,1);assert.ok(result.recovery)
 assert.ok(Math.abs(result.driveForce-result.brakeForce)<result.driveForce*1e-6)
 assert.equal(result.error,undefined)
 console.log(JSON.stringify(result));await screenshot('subsystem-two-rail')
}
