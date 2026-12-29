import assert from 'node:assert/strict'
import fs from 'node:fs'
/* global window */
export default async function({page,screenshot}){
 const notices=[]
 page.on('console',msg=>{if(msg.text().includes('[planet]'))notices.push(msg.text())})
 await page.evaluate(async()=>{
  const {app}=window.tetheredRing
  app.shots.pause();app.camera.stopTracking();app.shots.setViewMode('free')
  for(const [key,value] of Object.entries({showEarthsSurface:true,earthTextureOpacity:1,showOcean:true,
    visualExaggerationX:1,sunDayOfYear:215,sunTimeOfDayUTC:24}))app.store.set(key,value)
  app.store.derive();app.applyAllParameters()
  const {geodeticToECEF}=await import('/src/physics/geodesy.js')
  const {Vector3}=await import('/node_modules/three/build/three.module.js')
  const point=(lat,lon,alt)=>{const p=geodeticToECEF(lat,lon,alt,app.planetSpec.ellipsoid);return app.planetCoordSys.localToWorld(new Vector3(p.x,p.y,p.z))}
  const target=point(-39.28,175.57,2200),position=point(-39.38,175.38,14000)
  app.camera3d.position.copy(position);app.camera.controls.target.copy(target)
  app.camera3d.up.copy(target).normalize();app.camera3d.fov=45;app.camera3d.updateProjectionMatrix();app.camera.controls.update()
  app.step(0);app.render()
 })
 await page.waitForFunction(()=>{
  const r=window.tetheredRing.app.planet.lod
  return [...r.tiles.values()].some(t=>t.visible&&t.ready&&t.lod>=10&&r.tileSourceMap.get((t.colorTile??t).id)?.name==='new_zealand')
 },{timeout:180000})
 const report=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,r=app.planet.lod
  const visible=[...r.tiles.values()].filter(t=>t.visible&&t.ready&&r.tileSourceMap.get((t.colorTile??t).id)?.name==='new_zealand')
  const heights=[]
  for(const [lat,lon] of [[-39.281,175.57],[-39.30,175.60],[-39.23,175.55]]){
   const rendered=await r.fixedTerrainSample(lat,lon),engineering=await app.planet.sampleEngineeringTerrain(lat,lon)
   heights.push({lat,lon,rendered:rendered?.heightMeters,engineering:engineering?.heightMeters,
     difference:Math.abs(rendered.heightMeters-engineering.heightMeters),source:rendered?.source,lod:rendered?.lod})
  }
  return {preset:app.presetId,loadedAssets:r.loadedAssets.map(a=>a.name),
   visibleNewZealandTiles:visible.length,highestVisibleLod:Math.max(...visible.map(t=>t.lod)),
   validHeights:visible.every(t=>t.heightSamples?.length===t.heightWidth*t.heightHeight),heights}
 })
 console.log('New Zealand rendered asset verification:',JSON.stringify(report))
 assert.equal(report.preset,'newZealandLauncher');assert.ok(report.visibleNewZealandTiles>0)
 assert.ok(report.highestVisibleLod>=10);assert.ok(report.validHeights)
 for(const h of report.heights){assert.equal(h.source,'new_zealand');assert.equal(h.difference,0)}
 fs.writeFileSync('.scratch/new-zealand-assets-verification.json',JSON.stringify(report,null,2))
 await screenshot('regional-terrain')
 assert.ok(!notices.some(s=>s.includes('"new_zealand" is not on this machine')))
}
