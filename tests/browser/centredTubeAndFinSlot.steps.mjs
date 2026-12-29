import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 await page.waitForFunction(()=>window.tetheredRing.app.launchSystem.movingObjectClass('virtualAdaptiveNuts')?.activeObjects?.get(0)?.model?.grappler.keys.length>0,{timeout:180000})
 const native=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,l=app.launchSystem,p=app.d
  let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
  const {Raycaster,Vector3,Matrix4}=await import('/node_modules/three/build/three.module.js')
  const {launchSledLayout}=await import('/src/launcher/LaunchSledGeometry.js')
  const sled=l.movingObjectClass('virtualLaunchSleds').activeObjects.get(0).model,mesh=sled.getObjectByName('launchSled_referenceBody'),layout=launchSledLayout(p)
  mesh.updateWorldMatrix(true,false)
  const origin=mesh.localToWorld(new Vector3(0,layout.length/2,layout.finSlot.floor+layout.clearance)),direction=new Vector3(0,0,-1).transformDirection(mesh.matrixWorld)
  const hits=new Raycaster(origin,direction).intersectObject(mesh)
  const nut=l.movingObjectClass('virtualAdaptiveNuts').activeObjects.get(0).model;nut.updateWorldMatrix(true,true)
  const inverse=nut.matrixWorld.clone().invert(),matrix=new Matrix4(),instance=new Matrix4(),point=new Vector3();let hardwareRadius=0
  for(const group of [nut.grappler.pads,nut.grappler.hardware])group.traverse(o=>{
   if(!o.isInstancedMesh)return
   o.geometry.computeBoundingBox();const box=o.geometry.boundingBox
   for(let i=0;i<o.count;i++){o.getMatrixAt(i,instance);matrix.multiplyMatrices(inverse,o.matrixWorld).multiply(instance)
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){point.set(x,y,z).applyMatrix4(matrix);hardwareRadius=Math.max(hardwareRadius,Math.hypot(point.x,point.z))}
   }
  })
  const specs={};l.genLauncherSpecs(p,specs,app.planetSpec,{quiet:true,costOnly:true})
  const keys=['launcherMassDriverTotalCost','launcherRampTotalCost','launcherElevatedEvacuatedTubeTotalCost','launcherRecoveryInfrastructureCost']
  return {radius:p.launcherMassDriverTubeInnerRadius.value,rampRadius:l.tubeFork.rampRadius,eetRadius:p.elevatedEvacuatedTubeInnerRadius.value,marineRadius:l.tubeFork.recoveryRadiusAt(l.nutRecovery.length),marineOffset:l.tubeFork.recoveryCentreOffsetAt(l.nutRecovery.length),vehicleOffset:p.launchVehicleUpwardsOffset.value,nutOffset:p.adaptiveNutUpwardsOffset.value,slotClearance:hits[0]?.distance,expectedSlot:layout.clearance,hardwareRadius,hardwareClearance:p.launcherMassDriverTubeInnerRadius.value-p.launcherMassDriverBracketRibWidth.value-hardwareRadius,costs:keys.map(k=>specs[k].value)}
 })
 console.log('Centred production train and tubes:',JSON.stringify(native))
 assert.ok(native.radius<4.5&&native.rampRadius<3.136);assert.equal(native.eetRadius,native.radius)
 assert.equal(native.vehicleOffset,0);assert.equal(native.nutOffset,0);assert.ok(Math.abs(native.marineOffset)<1e-6)
 assert.ok(Math.abs(native.slotClearance-native.expectedSlot)<1e-5)
 assert.ok(native.hardwareClearance>=.5-1e-5,JSON.stringify(native))
 const exaggerated=await page.evaluate(async()=>{
  const v=window.bracketEngineering,{app}=window.tetheredRing
  await v.configure({exaggeration:10});const s={};app.launchSystem.genLauncherSpecs(app.d,s,app.planetSpec,{quiet:true,costOnly:true})
  return {radius:app.d.launcherMassDriverTubeInnerRadius.value,rampRadius:app.launchSystem.tubeFork.rampRadius,costs:['launcherMassDriverTotalCost','launcherRampTotalCost','launcherElevatedEvacuatedTubeTotalCost','launcherRecoveryInfrastructureCost'].map(k=>s[k].value)}
 })
 console.log('Exaggerated engineering comparison:',JSON.stringify(exaggerated))
 assert.equal(exaggerated.radius,native.radius);assert.equal(exaggerated.rampRadius,native.rampRadius)
 native.costs.forEach((cost,i)=>assert.ok(Math.abs(cost-exaggerated.costs[i])<1,`${cost} != ${exaggerated.costs[i]}`))
 await screenshot('slotted-sled')
}
