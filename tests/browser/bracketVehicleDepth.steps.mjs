import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.bracketEngineering,{timeout:240000})
 const report=await page.evaluate(async()=>{
  const app=window.tetheredRing.app,v=window.bracketEngineering
  const {Vector3}=await import('/node_modules/three/build/three.module.js')
  app.shots.pause();v.state.component='launchVehicle';app.shots.jumpToSimTime(223.54271569642054)
  app.camera.stopTracking();app.camera.setState({position:[-3059307.399,2168875.637,-5260890.116],target:[-3059050.57,2169030.67,-5260890.428],up:[-.325987,.336352,-.883516],orbitUp:[-.325987,.336352,-.883516],fov:1.1458773953669719})
  v.followComponent();v.draw({force:true});v.draw({force:true})
  const body=app.launchSystem.movingObjectClass('virtualLaunchVehicles').activeObjects.get(0).model.getObjectByName('launchVehicle_body')
  const samples=[]
  for(const time of [223.54271569642054,223.55,223.6,223.54271569642054]) {
   app.shots.jumpToSimTime(time);v.draw({force:true})
   const c=v.camera,point=v.tracked.componentPoint,front=point.clone().addScaledVector(c.getWorldDirection(new Vector3()),-.01)
   const depth=p=>Math.round((p.clone().project(c).z+1)/2*(2**24-1))
   samples.push({time,near:c.near,far:c.far,depthStep:(c.far-c.near)/(2**24-1),separateDepth:depth(front)<depth(point),opacity:body.material.opacity,transparent:body.material.transparent})
  }
  return {samples,showCrew:app.d.showLaunchVehicleCrew.value,orthographic:v.camera.isOrthographicCamera}
 })
 console.log('Inspection hull depth:',JSON.stringify(report))
 assert.ok(report.orthographic)
 assert.ok(report.samples.every(s=>s.depthStep<.001&&s.separateDepth))
 assert.ok(report.samples.every(s=>s.opacity===1&&!s.transparent));assert.equal(report.showCrew,false)
 await screenshot('reported-view')
}
