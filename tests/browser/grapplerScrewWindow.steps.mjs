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
   unclipped:[...materials].every(m=>!m.clippingPlanes?.length),opaque:materials.size>0&&[...materials].every(m=>!m.transparent&&m.opacity===1&&m.depthWrite),
   realModels:shown.every(root=>app.scene.getObjectById(root.id)===root)}
 })
 console.log(JSON.stringify(result))
 assert.ok(!result.error,result.error)
 assert.equal(result.nSlots,5)
 assert.ok(result.shown>0&&result.shown<=result.total,'Visible segments come from the installed screw inventory')
 assert.ok(result.unclipped&&result.opaque&&result.realModels)
 await screenshot('actual-installed-segments')
 // Render the very first frame of each nudge. Waiting for workers would hide
 // the transient disappearance that occurs while crossing a segment boundary.
 const frames=await page.evaluate(()=>{
  const app=window.tetheredRing.app,v=window.grapplerEngineering
  const S=app.launchSystem.objectClasses.find(c=>c.className==='virtualMassDriverScrews')
  const opacity=v.gui.controllersRecursive().find(c=>c.property==='screwOpacity')
  opacity.setValue(.55)
  const frames=[]
  for(const time of [29.10575147,29.10675147,29.11666667,29.13333333,29.11666667,163.31817486,163.33484153]){
   app.shots.jumpToSimTime(time)
   v.draw({force:true})
   const segments={}
   for(const ref of S.refFrames)for(let z=0;z<ref.wedges.length;z++){
    if(!ref.visibleZones[z])continue
    for(const {index,model} of ref.wedges[z].virtualMassDriverScrews??[]){
     if(!model?.visible)continue
     segments[index]=model.children.map(lod=>{
      const mesh=lod.pixelLevels[lod.currentPixelLevel]?.object
      return mesh?.isMesh&&mesh.visible&&mesh.layers.test(v.camera.layers)&&mesh.geometry.attributes.position.count>1000
       &&mesh.material.transparent&&mesh.material.opacity===.55&&!mesh.material.depthWrite
       ?[mesh.id,mesh.geometry.id]:null
     })
    }
   }
   const nut=v.componentModels.get('virtualAdaptiveNuts')
   frames.push({time,segments,visibleShapes:nut.grappler.pads.shapes.filter(s=>s.mesh.visible).length})
  }
  opacity.setValue(0);v.draw({force:true})
  const visible=()=>S.refFrames.some(ref=>ref.wedges.some(w=>w.virtualMassDriverScrews?.some(o=>o.model?.visible)))
  if(visible())throw new Error('Screws visible at zero opacity')
  opacity.setValue(1);v.draw({force:true})
  if(!visible())throw new Error('Screws did not return at full opacity')
  return frames
 })
 let retained=0
 for(const [i,frame] of frames.entries()){
  assert.equal(frame.visibleShapes,2*result.nSlots)
  assert.ok(Object.keys(frame.segments).length>0,`No screws at ${frame.time}`)
  for(const [index,pair] of Object.entries(frame.segments)){
   assert.ok(pair.length===2&&pair.every(Boolean),`Missing threaded mesh at ${frame.time}, segment ${index}`)
   const previous=frames[i-1]?.segments[index]
   if(previous){assert.deepEqual(pair,previous,`Rebuilt visible segment ${index}`);retained++}
  }
 }
 assert.ok(retained>0,'Nudges must retain overlapping installed segments')
 console.log(JSON.stringify({retained,frames:frames.length}))
}
