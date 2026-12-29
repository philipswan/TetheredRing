import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.tetheredRing?.app?.launchSystem?.underwaterTunnelPortals,{timeout:240000})
 const r=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,l=app.launchSystem
  let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
  const {MooringCables}=await import('/src/launcher/MooringCables.js')
  const path=l.refFrames.find(r=>r.name==='stagedLaunchTubeRefFrame')?.curve??l.polyCurveForrf3
  const offset=path.superCurves.slice(0,path.superCurves.indexOf(l.launchRampCurve[1])).reduce((n,c)=>n+c.getLength(),0)
  const entrance=l.underwaterTunnelPortals.children.find(m=>m.name==='launchTunnelEntrance'),actual=[]
  for(const cables of MooringCables.sets){if(!cables.moorings?.some(m=>m.apex.distanceTo(entrance.position)<2000))continue
    const build=cables.build
    try{cables.build=function(legs){for(const [, ,attachments,layout] of legs)if(attachments.length===1&&layout.attachmentDistances?.length===1)actual.push(layout.attachmentDistances[0]-offset);return build.call(this,legs)}
      cables.signature=null;cables.refresh()
    }finally{cables.build=build}
  }
  const actualLast=actual.length?Math.max(...actual):null
  return l.underwaterTunnelPortals.children.map(mesh=>{mesh.geometry.computeBoundingBox();const b=mesh.geometry.boundingBox
   return {name:mesh.name,...mesh.userData,width:b.max.x-b.min.x,height:b.max.y-b.min.y,length:b.max.z-b.min.z,roofGap:b.max.y-mesh.userData.tubeOuterRadius,
    position:mesh.position.toArray(),portalFaceAnchorCount:mesh.name==='launchTunnelEntrance'?actual.filter(d=>Math.abs(d-mesh.userData.distance)<.01).length:0,actualLastSingleAnchor:mesh.name==='launchTunnelEntrance'?actualLast:null,finite:Array.from(mesh.geometry.attributes.position.array).every(Number.isFinite)}
  })
 })
 console.log('Underwater concrete tunnel portals:',JSON.stringify(r))
 assert.ok(r.some(p=>p.name==='launchTunnelEntrance'));if(await page.evaluate(()=>!!window.tetheredRing.app.launchSystem.nutRecovery))assert.ok(r.some(p=>p.name==='recoveryTunnelExit'))
 for(const p of r){if(p.name==='launchTunnelEntrance'){assert.equal(p.stationBasis,'rendered-mooring-grid');assert.equal(p.portalFaceAnchorCount,0);assert.ok(p.actualLastSingleAnchor!==null&&p.actualLastSingleAnchor<p.distance-.01,JSON.stringify(p))}
 assert.equal(p.width,20);assert.ok(Math.abs(p.height-40)<1e-5);assert.ok(Math.abs(p.length-p.terrainFitLength*1.25)<1e-4);assert.ok(p.length>=125&&p.rearFaceBuried&&p.rearFaceMinimumCover>=0);assert.ok(Math.abs(p.roofGap-1)<1e-5);assert.ok(p.finite)}
 await screenshot('underwater-tunnel-portals')
}
