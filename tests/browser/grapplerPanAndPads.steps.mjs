/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}){
 await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:240000})
 await page.evaluate(async()=>{await window.grapplerEngineering.forceChart.ready;window.tetheredRing.app.shots.pause();window.grapplerEngineering.draw({force:true})})
 await page.waitForFunction(()=>window.grapplerEngineering.componentModels.get('virtualAdaptiveNuts')?.grappler?.pads.shapes.some(s=>s.mesh),{timeout:120000})
 const before=await page.evaluate(()=>{const a=window.tetheredRing.app;return a.camera.controls.target.toArray()})
 await page.mouse.move(700,240);await page.mouse.down({button:'right'});await page.mouse.move(780,275,{steps:15});await page.mouse.up({button:'right'})
 await new Promise(r=>setTimeout(r,2500))
 const result=await page.evaluate(()=>{
 const a=window.tetheredRing.app,v=window.grapplerEngineering
 const target=a.camera.controls.target.toArray();a.camera.controls.stopMotion?.();for(let i=0;i<5;i++)v.draw({force:true})
 const materials=v.componentModels.get('virtualAdaptiveNuts').grappler.pads.shapes.filter(s=>s.mesh).map(s=>({opacity:s.mesh.material.opacity,transparent:s.mesh.material.transparent,alphaHash:s.mesh.material.alphaHash,depthWrite:s.mesh.material.depthWrite}))
 return {target,after:a.camera.controls.target.toArray(),materials}
 })
 assert.ok(Math.hypot(...result.target.map((x,i)=>x-before[i]))>.1,'Right drag must pan')
 assert.ok(Math.hypot(...result.target.map((x,i)=>x-result.after[i]))<.001,'Pan must persist')
 assert.ok(result.materials.length>0)
 for(const m of result.materials){assert.equal(m.opacity,1);assert.equal(m.transparent,false);assert.equal(m.alphaHash,false);assert.equal(m.depthWrite,true)}
 console.log(JSON.stringify({panDistance:Math.hypot(...result.target.map((x,i)=>x-before[i])),opaquePadShapes:result.materials.length}))
 await screenshot()
}
