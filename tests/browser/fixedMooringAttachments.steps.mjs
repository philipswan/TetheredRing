import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
 await page.waitForFunction(()=>!!window.tetheredRing?.app?.launchSystem?.terrainProfiles,{timeout:240000})
 const r=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,l=app.launchSystem
  let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
  const {MooringCables}=await import('/src/launcher/MooringCables.js')
  const {Vector3,Matrix4}=await import('/node_modules/three/build/three.module.js')
  const pitch=app.d.launcherMassDriverMooringSpacing.value/2**app.d.launcherMassDriverMooringForkLevels.value
  let maxRenderError=0,renderAttachments=0,zeroForks=0,sets=0,maxCostError=0,costAttachments=0,anchorCount=0,maxAnchorError=0,maxVolumeError=0,maxLengthError=0,maxBurialError=0
  for(const c of MooringCables.sets){if(!c.moorings?.some(m=>m.pointAt))continue
   const expected=[]
   for(const m of c.moorings){if(!m.pointAt)continue
    for(let i=Math.ceil(m.spanStart/pitch-.5-1e-9);(i+.5)*pitch<m.spanEnd-1e-8;i++)expected.push(m.pointAt((i+.5)*pitch))
   }
   const build=c.build
   try{c.build=function(legs){for(const [, ,attachments] of legs){if(attachments.length===1)zeroForks++;for(const a of attachments){renderAttachments++;maxRenderError=Math.max(maxRenderError,Math.min(...expected.map(b=>b.distanceTo(a))))}};const result=build.call(this,legs)
     const mesh=this.anchors.getObjectByName('mooringAnchor'),matrix=new Matrix4()
     if(mesh){if(mesh.geometry.type!=='CylinderGeometry')throw Error('Anchor is not cylindrical')
      legs.forEach(([,anchor,attachments,layout],i)=>{mesh.getMatrixAt(i,matrix);anchorCount++
       maxAnchorError=Math.max(maxAnchorError,new Vector3(0,1,0).applyMatrix4(matrix).distanceTo(this.toLocal(anchor,new Vector3())))
       if(mesh.geometry.parameters.radialSegments!==6)throw Error('Anchor is not six-sided')
       maxLengthError=Math.max(maxLengthError,Math.abs(new Vector3(0,1,0).applyMatrix4(matrix).distanceTo(new Vector3(0,0,0).applyMatrix4(matrix))-40))
       maxBurialError=Math.max(maxBurialError,Math.abs(layout.base.distanceTo(layout.bottom)/layout.height-.8))
       maxVolumeError=Math.max(maxVolumeError,Math.abs((3*Math.sin(Math.PI/3))*matrix.determinant()/(1000*attachments.length)-1))
      })}
     return result}
    c.signature=null;c.refresh()
   }finally{c.build=build}
   if(++sets>=12)break
  }
  for(const [key,plan] of Object.entries(l.terrainProfiles.moorings)){
   const route=key==='massDriver'?l.terrainProfiles.accelerationRoute:l.terrainProfiles.routes.find(r=>r.name===(key==='ramp'?'vehicle':'adaptive-nut'))
   for(const s of plan.stations)for(const a of s.attachments){costAttachments++;const n=(a.distance+(route.attachmentGridOffset??0))/pitch-.5;maxCostError=Math.max(maxCostError,Math.abs(n-Math.round(n)))}
  }
  return {maxLengthError,maxBurialError,anchorCount,maxAnchorError,maxVolumeError,sets,pitch,maxRenderError,renderAttachments,zeroForks,maxCostError,costAttachments}
 })
 console.log('Fixed mooring attachment grid:',JSON.stringify(r))
 assert.ok(r.maxLengthError<1e-5&&r.maxBurialError<1e-8);
 assert.ok(r.anchorCount>0&&r.maxAnchorError<.01&&r.maxVolumeError<1e-5);
 assert.equal(r.pitch,62.5);assert.ok(r.renderAttachments>0&&r.costAttachments>0)
 assert.ok(r.maxRenderError<1e-5&&r.maxCostError<1e-8)
}
