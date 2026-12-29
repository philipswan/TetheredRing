import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
 await page.waitForFunction(()=>!!window.tetheredRing?.app?.launchSystem?.nutRecovery,{timeout:240000})
 const r=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,l=app.launchSystem
  let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
  const c=l.recoveryEndPretension,n=l.nutRecovery
  if(!c)throw Error('Missing recovery-end pretension cables')
  const {ecefToGeodetic}=await import('/src/physics/geodesy.js')
  const {MooringCables}=await import('/src/launcher/MooringCables.js')
  const geo=ecefToGeodetic(c.root.position.x,c.root.position.y,c.root.position.z,app.planetSpec.ellipsoid)
  const physical=l.inlineNutStorage.curve.getPointAt(1)
  const result={brakingStart:n.brakingStartDistance,detach:l.adaptiveNutDetachDistance,coastTime:n.braking.coastTime,
   marineStart:n.marineStartDistance,force:n.recoveryForce,driveForce:n.driveForce,length:n.length,
   endError:c.root.position.distanceTo(physical),legs:c.legs.length,pretension:c.legs.every(a=>a.pretension),registered:MooringCables.sets.has(c),terrainComplete:c.complete,endAltitude:geo.alt}
  // Exercise the existing anchor/catenary renderer with a controlled test floor.
  // This fixture is restored and is never used for engineering or cost data.
  const sample=c.sampleHeight
  try{c.sampleHeight=()=>({heightMeters:geo.alt-1000});c.signature=null;c.refresh()
   result.drawn=c.group.getObjectByName('pretensionCableLines')?.geometry.attributes.position.count>0
   result.finite=c.group.children.every(o=>!o.geometry||Array.from(o.geometry.attributes.position.array).every(Number.isFinite))
  }finally{c.clear();c.sampleHeight=sample;c.signature=null;c.refresh()}
  return result
 })
 console.log('Recovery braking and end pretension:',JSON.stringify(r))
 assert.equal(r.force,r.driveForce);assert.ok(r.brakingStart>=r.detach)
 assert.equal(r.legs,2);assert.ok(r.pretension&&r.registered&&r.drawn&&r.finite)
 assert.ok(r.endError<1e-5)
}
