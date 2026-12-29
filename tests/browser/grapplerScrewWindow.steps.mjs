/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:240000})
 const result=await page.evaluate(async()=>{
  const error=document.querySelector('.startup-error')?.textContent;if(error)return {error}
  const app=window.tetheredRing.app,v=window.grapplerEngineering
  await v.forceChart.ready;v.draw({force:true})
  const S=app.launchSystem.objectClasses.find(c=>c.className==='virtualMassDriverScrews'),roots=[]
  for(const ref of S.refFrames)for(const wedge of ref.wedges)for(const object of wedge.virtualMassDriverScrews??[])if(object.model)roots.push(object.model)
  const shown=roots.filter(root=>root.visible),materials=new Set()
  for(const root of shown)root.traverse(o=>{for(const m of [o.material].flat().filter(Boolean))materials.add(m)})
  return {nSlots:v.state.nSlots,total:roots.length,shown:shown.length,installedLengths:shown.map(r=>r.screwSegment.screwLength),
   unclipped:[...materials].every(m=>!m.clippingPlanes?.length),transparent:[...materials].every(m=>m.transparent&&m.opacity===.55),
   realModels:shown.every(root=>app.scene.getObjectById(root.id)===root)}
 })
 console.log(JSON.stringify(result))
 assert.ok(!result.error,result.error)
 assert.equal(result.nSlots,5)
 assert.ok(result.shown>0&&result.shown<result.total,'Only existing segments beneath the selected slots are displayed')
 assert.ok(result.shown<=3&&result.unclipped&&result.transparent&&result.realModels)
 await screenshot('actual-installed-segments')
}
