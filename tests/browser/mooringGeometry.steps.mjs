import assert from 'node:assert/strict'
export default async function({page}) {
 const result=await page.evaluate(async()=>{
  const {Vector3,Quaternion,Group,Matrix4}=await import('/node_modules/three/build/three.module.js')
  const {massDriverTubeModel}=await import('/src/launcher/MassDriverTube.js')
  const {MooringCables}=await import('/src/launcher/MooringCables.js')
  const {LineSuperCurve3}=await import('/src/curves/SuperCurves.js')
  const radius=6371000,start=new Vector3(radius-100,0,0),curve=new LineSuperCurve3(start,start.clone().add(new Vector3(0,5000,0)),new Vector3(1,0,0))
  curve.name='massDriver';curve.findRelevantCurveAt=()=>({relevantCurve:curve,relevantCurveStartPosition:0})
  const model=Object.assign(Object.create(massDriverTubeModel.prototype),{massDriverTubeSegments:1,mooringSpacing:1000,mooringForkLevels:4,
   mooringSpanPerLength:.25,mooringCableRadius:.05,mooringSpread:.5,mooringCatenary:2,ellipsoid:{a:radius,b:radius},
   sampleTerrainHeight:lat=>({heightMeters:lat<.022?-10000:-120})})
  const group=new Group(),existing=new Set(MooringCables.sets)
  model.createMooringCables(group,curve,0,start,new Quaternion(),5,5000)
  const cables=[...MooringCables.sets].find(c=>!existing.has(c)),build=cables.build,counts=[],attachments=[]
  let anchorError=0,burialError=0,lengthError=0
  cables.build=function(legs){
   for(const [,,points,layout] of legs){counts.push(points.length);for(const p of points)attachments.push(p.y)
    burialError=Math.max(burialError,Math.abs(layout.buriedLength/layout.height-.8))}
   build.call(this,legs)
   const anchors=this.anchors.getObjectByName('mooringAnchor'),matrix=new Matrix4()
   legs.forEach(([,anchor,,layout],i)=>{anchors.getMatrixAt(i,matrix)
    const bottom=new Vector3().applyMatrix4(matrix),top=new Vector3(0,1,0).applyMatrix4(matrix)
    anchorError=Math.max(anchorError,top.distanceTo(this.toLocal(anchor,new Vector3())))
    lengthError=Math.max(lengthError,Math.abs(bottom.distanceTo(top)-layout.height))})
  }
  cables.signature=null;cables.refresh()
  const gridError=Math.max(...attachments.map(y=>Math.abs(y/62.5-.5-Math.round(y/62.5-.5))))
  const sides=cables.anchors.getObjectByName('mooringAnchor').geometry.parameters.radialSegments
  cables.dispose()
  return {counts:[...new Set(counts)],attachments:attachments.length,gridError,anchorError,burialError,lengthError,sides}
 })
 console.log(JSON.stringify(result))
 assert.ok(result.counts.includes(16)&&result.counts.includes(1),'Deep and shallow spans need different fork counts')
 assert.ok(result.attachments>100);assert.ok(result.gridError<1e-6)
 assert.ok(result.anchorError<.01);assert.ok(result.burialError<1e-10);assert.ok(result.lengthError<.01)
 assert.equal(result.sides,6)
 console.log(JSON.stringify(result))
}
