import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 const report=await page.evaluate(async()=>{
  const {app}=window.tetheredRing
  app.shots.pause();app.camera.stopTracking();app.shots.setViewMode('free')
  for(const [k,v] of Object.entries({visualExaggerationX:50,showOcean:false,underwaterVisibility:100000,earthTextureOpacity:.25,structureGlowDistance:1000000,sunDayOfYear:215,sunTimeOfDayUTC:24}))app.store.set(k,v)
  app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
  app.camera3d.position.set(545716.849,-4193614.394,-4841968.225)
  app.camera.controls.target.set(585122.631,-3979544.303,-4938779.029)
  app.camera3d.up.set(.156915,-.610877,-.77602);app.camera3d.fov=1.8;app.camera3d.updateProjectionMatrix();app.camera.controls.update()
  app.step(0);app.render()
  const b=app.launchSystem.bracketInfrastructure
  return {alphaHash:b.material.alphaHash,bracketCount:b.layout.stations.length,thickness:b.layout.thickness,cacheKey:b.material.customProgramCacheKey()}
 })
 console.log('Bracket coverage:',JSON.stringify(report))
 assert.ok(report.alphaHash&&report.bracketCount>0)
 assert.ok(report.cacheKey.includes(':0.05'))
 await screenshot('reported-view')
 for(const offset of [-15000,15000]) {
  await page.evaluate(offset=>{
   const {app}=window.tetheredRing
   app.camera3d.position.x=545716.849+offset
   app.camera.controls.update();app.render()
  },offset)
  await screenshot(`orbit-${offset}`)
 }
}
