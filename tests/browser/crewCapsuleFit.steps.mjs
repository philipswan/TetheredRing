/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.tetheredRing?.app?.launchSystem||document.querySelector('.startup-error'),{timeout:240000})
 await page.waitForFunction(()=>window.tetheredRing?.app?.launchSystem?.movingObjectClass('virtualLaunchVehicles')?.activeObjects.get(0)?.model?.getObjectByName('Crews')?.children.length>0,{timeout:120000})
 const result=await page.evaluate(async()=>{
  const {Vector3,Matrix4}=await import('/node_modules/three/build/three.module.js')
  const app=window.tetheredRing.app
  app.shots.pause();window.grapplerEngineering?.draw({force:true});app.scene.updateMatrixWorld(true)
  const vehicle=app.launchSystem.movingObjectClass('virtualLaunchVehicles').activeObjects.get(0).model,crew=vehicle.getObjectByName('Crews')
  const radius=app.d.launchVehicleCrewCapsuleDiameter.value/2,half=app.d.launchVehicleCrewCapsuleLength.value/2
  const point=new Vector3(),matrix=new Matrix4()
  let maximumRadius=0,maximumAxial=0,count=0
  for(const pod of crew.children){
   const inverse=pod.matrixWorld.clone().invert()
   pod.getObjectByName('Crew').traverse(mesh=>{
    const positions=mesh.geometry?.attributes.position;if(!positions)return
    matrix.multiplyMatrices(inverse,mesh.matrixWorld)
    for(let i=0;i<positions.count;i++){
     point.fromBufferAttribute(positions,i).applyMatrix4(matrix);count++
     maximumRadius=Math.max(maximumRadius,Math.hypot(point.y,point.z));maximumAxial=Math.max(maximumAxial,Math.abs(point.x))
    }
   })
  }
  return {diameter:2*radius,length:2*half,radialClearance:radius-maximumRadius,endClearance:half-maximumAxial,vertices:count,
   actualDigitalTwin:app.scene.getObjectById(vehicle.id)===vehicle}
 })
 console.log(JSON.stringify(result))
 assert.equal(result.diameter,.65);assert.equal(result.length,2)
 assert.ok(result.actualDigitalTwin&&result.vertices>6000)
 assert.ok(result.radialClearance>.025&&result.endClearance>.05)
 await screenshot('actual-crew-fit')
}
