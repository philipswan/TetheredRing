/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.bracketEngineering||document.querySelector('.startup-error'),{timeout:240000})
 const result=await page.evaluate(()=>{
  const app=window.tetheredRing.app
  const profile=[...app.launchSystem.bracketInfrastructure.layout.profiles.values()].find(p=>p.descriptor.bearings.length&&p.descriptor.rails.length===2&&p.descriptor.radius===app.d.launcherMassDriverTubeInnerRadius.value)?.profile
  if(!profile)return {error:document.querySelector('.startup-error')?.textContent??'No production screw bracket'}
  return {shapes:profile.shapes.length,holes:profile.shapes[0].holes.length,fillets:profile.fillets.length,
   radii:[...new Set(profile.fillets.map(f=>f.radius))],thickness:app.launchSystem.bracketInfrastructure.layout.thickness,
   actual:app.scene.getObjectById(app.launchSystem.bracketInfrastructure.root.id)===app.launchSystem.bracketInfrastructure.root}
 })
 assert.equal(result.error,undefined);assert.equal(result.shapes,1);assert.equal(result.holes,1);assert.equal(result.fillets,16)
 assert.deepEqual(result.radii,[.05]);assert.equal(result.thickness,.05);assert.equal(result.actual,true)
 console.log(JSON.stringify(result));await screenshot('rounded-production-bracket')
}
