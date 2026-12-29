import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const result=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering,b=app.launchSystem.bracketInfrastructure
  const {PixelLOD}=await import('/src/scene/PixelLOD.js')
  v.state.span=200;v.draw({force:true});const budget=PixelLOD.buildBudget;PixelLOD.buildBudget=Infinity
  try{PixelLOD.updateScene(app.scene,v.camera)}finally{PixelLOD.buildBudget=budget}
  const visible=b.root.children.filter(l=>l.visible)
  const result={site:v.state.site,destination:v.state.targetDestination,vehicleOffset:app.d.launchVehicleUpwardsOffset.value,nutOffset:app.d.adaptiveNutUpwardsOffset.value,radius:app.d.launcherMassDriverTubeInnerRadius.value,
   range:v.state.range,filterError:b.inspectionRange.centre.distanceTo(v.tracked.localPoint),count:visible.length,fullDetail:visible.every(l=>l.currentPixelLevel===0),noFade:visible.every(l=>l.pixelLevels[0].object.material===b.inspectionMaterial&&!b.inspectionMaterial.alphaHash)}
  b.setInspectionRange(null);result.restored=b.root.children.every(l=>l.pixelLevels[0].minPixels===40)&&[...b.inspectionMeshes].every(m=>m.material===b.material)
  v.state.span=20;v.draw({force:true});return result
 })
 console.log('Default configuration, centering and bracket inspection:',JSON.stringify(result))
 assert.equal(result.site,'hawaii');assert.equal(result.destination,'Mars')
 assert.equal(result.range,25);assert.ok(result.filterError<1e-6);
 assert.equal(result.vehicleOffset,0);assert.equal(result.nutOffset,0);assert.ok(result.radius<4.5)
 assert.ok(result.count>0&&result.fullDetail&&result.noFade&&result.restored)
 await screenshot('full-detail-acceleration-brackets')
}
