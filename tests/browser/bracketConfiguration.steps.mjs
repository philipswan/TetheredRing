import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const result=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering
  const {getViewState}=await import('/src/ui/ViewStatus.js')
  const original=getViewState(app,app.presetParameters)
  // Pending selections must not falsify a link to the currently displayed twin.
  v.gui.controllersRecursive().find(c=>c.property==='site').setValue('hawaii')
  v.gui.controllersRecursive().find(c=>c.property==='targetDestination').setValue('Mars')
  const pending=getViewState(app,app.presetParameters)
  v.gui.controllersRecursive().find(c=>c.property==='site').setValue(app.store.get('bracketEngineeringSite'))
  v.gui.controllersRecursive().find(c=>c.property==='targetDestination').setValue(app.store.get('bracketEngineeringDestination'))
  return {southernRamp:app.launchSystem.launchRampCurve[1].getPointAt(1).y<0,site:app.store.get('bracketEngineeringSite'),destination:app.store.get('launchToPlanet'),lat:app.d.launcherRampEndLatitude.value,velocity:app.d.launcherMassDriverExitVelocity.value,
   interest:app.nonGUIParams.locationInterests[0].name,saved:original.inspection.state.site,savedDestination:original.inspection.state.targetDestination,pendingSaved:pending.inspection.state.site,pendingDestination:pending.inspection.state.targetDestination,
   loadButton:v.gui.controllersRecursive().some(c=>c.property==='loadConfiguration')}
 })
 console.log('Inspection configuration:',JSON.stringify(result))
 assert.ok(result.southernRamp);assert.equal(result.site,'newZealand');assert.equal(result.destination,'Low Earth Orbit');assert.equal(result.lat,-39.281);assert.equal(result.velocity,7640)
 assert.equal(result.saved,'newZealand');assert.equal(result.pendingSaved,'newZealand');assert.equal(result.savedDestination,'Low Earth Orbit');assert.equal(result.pendingDestination,'Low Earth Orbit')
 assert.ok(result.interest.includes('New Zealand')&&result.loadButton)
 await screenshot('new-zealand-leo')
}
