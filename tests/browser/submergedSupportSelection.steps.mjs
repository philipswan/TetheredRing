import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.tetheredRing?.app?.launchSystem?.terrainProfiles,{timeout:240000})
 const r=await page.evaluate(async()=>{
 const {app}=window.tetheredRing,l=app.launchSystem
 let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
 const {Vector3}=await import('/node_modules/three/build/three.module.js'),{ecefToGeodetic}=await import('/src/physics/geodesy.js')
 const {MooringCables}=await import('/src/launcher/MooringCables.js')
 const target=app.planetCoordSys.worldToLocal(app.camera.controls.target.clone())
 const trusses=l.aboveGradeConstruction.ramp.trusses.filter(t=>t.submerged)
 const nearby=trusses.filter(t=>new Vector3(...t.position).distanceTo(target)<3000)
 let maxFootError=0
 for(const mesh of l.aboveGradeSupports.children){
  if(!mesh.name.includes('SubmergedTruss'))continue
  const at=ecefToGeodetic(mesh.position.x,mesh.position.y,mesh.position.z,app.planetSpec.ellipsoid)
  const plan=Object.values(l.aboveGradeConstruction).flatMap(p=>p.trusses).find(t=>t.submerged&&Math.abs(t.terrainElevation-at.alt)<.01)
  if(plan)maxFootError=Math.max(maxFootError,Math.abs(plan.terrainElevation-at.alt))
 }
 let testedFiltering=false
 for(const c of MooringCables.sets){if(!c.isSupportedAt||!c.moorings.some(m=>m.pointAt))continue
  const select=c.isSupportedAt
  try{c.isSupportedAt=()=>true;c.signature=null;c.refresh()
   testedFiltering=c.near.children.length===0&&c.lines.children.length===0
  }finally{c.isSupportedAt=select;c.signature=null;c.refresh()}
  break
 }
 return {trestles:trusses.length,nearby:nearby.map(t=>({distance:t.distance,load:t.peakVerticalLoadPerMeter,uplift:t.netUpliftPerMeter,height:t.height})),maxFootError,testedFiltering,check:l.submergedRampLoadCheck}
 })
 console.log('Submerged support selection:',JSON.stringify(r))
 assert.ok(r.maxFootError<.01);assert.ok(r.testedFiltering)
 assert.ok(r.nearby.every(t=>t.load>0))
 await screenshot('net-support-selection')
}
