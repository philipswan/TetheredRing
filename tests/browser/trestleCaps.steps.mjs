import assert from 'node:assert/strict'
/* global window, document */
export default async function({page,screenshot}){
 await page.waitForFunction(()=>!!window.tetheredRing?.app||document.querySelector('.startup-error'),{timeout:240000})
 const failure=await page.$eval('body',b=>b.querySelector('.startup-error')?.textContent??null);if(failure)throw Error(failure)
 const r=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,l=app.launchSystem
  let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
  const {Vector3}=await import('/node_modules/three/build/three.module.js')
  const target=app.planetCoordSys.worldToLocal(app.camera.controls.target.clone())
  const trusses=Object.values(l.aboveGradeConstruction).flatMap(p=>p.trusses).filter(t=>t.site)
  const nearby=trusses.sort((a,b)=>new Vector3(...a.position).distanceTo(target)-new Vector3(...b.position).distanceTo(target)).slice(0,3)
  app.step(0);app.render()
  const foundations=[],steel=[];l.aboveGradeSupports.traverse(o=>{if(o.name.endsWith('TrussFoundations'))foundations.push(o);if(o.userData.memberCount)steel.push(o)})
  return {trusses:trusses.length,visibleSteel:steel.length,foundationMeshes:foundations.length,foundationCount:foundations.reduce((s,m)=>s+m.count,0),known:foundations.filter(m=>m.userData.terrainKnown).length,
   nearby:nearby.map(t=>({distance:t.distance,topWidth:t.topWidth,tubeDiameter:2*t.tubeOuterRadius,slope:t.deckSlope,baseWidth:t.baseWidth,height:t.height,head:t.site.head,footCount:t.site.foundations.length}))}
 })
 console.log('Tube-aligned trestle caps and foundations:',JSON.stringify(r))
 assert.ok(r.trusses>0);assert.ok(r.visibleSteel>0);assert.equal(r.foundationMeshes,r.visibleSteel);assert.equal(r.foundationCount,4*r.visibleSteel)
 for(const t of r.nearby){assert.ok(Math.abs(t.topWidth-t.tubeDiameter)<1e-8);assert.ok(t.baseWidth>t.topWidth&&t.head>0);assert.equal(t.footCount,4)}
 await page.evaluate(()=>window.tetheredRing.app.sidebar.setCollapsed(true))
 await screenshot('aligned-caps-and-foundations')
}
