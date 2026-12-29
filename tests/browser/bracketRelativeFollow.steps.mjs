import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const result=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering
  const {Vector3,Quaternion,Matrix4}=await import('/node_modules/three/build/three.module.js')
  const {TRACKED_OBJECTS}=await import('/src/camera/TrackedObjects.js')
  const sample=()=>{
   const f=app.launchSystem.movingObjectFrameAt(TRACKED_OBJECTS[v.state.component].className,0,app.clock.time)
   const centre=app.planetCoordSys.localToWorld(f.position.clone()),forward=f.forward.clone().transformDirection(app.planetCoordSys.matrixWorld),up=f.upward.clone().transformDirection(app.planetCoordSys.matrixWorld)
   const inverse=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(forward,new Vector3(),up)).invert()
   const offset=v.camera.getWorldPosition(new Vector3()).sub(centre).applyQuaternion(inverse)
   return {offset,targetError:app.camera.controls.target.distanceTo(v.tracked.point)}
  }
  const rows=[]
  for(const scheme of ['classic','smart']){
   app.camera.setScheme(scheme)
   for(const component of ['adaptiveNut','launchSled','launchVehicle']){
    v.state.component=component;app.shots.jumpToSimTime(166.172);v.followComponent();v.draw({step:false,render:false,force:true})
    const baseline=sample();let drift=0,targetError=baseline.targetError
    for(const time of [155,180,195,212,166.172]){
     app.shots.jumpToSimTime(time);v.draw({step:false,render:false,force:true})
     const current=sample();drift=Math.max(drift,current.offset.distanceTo(baseline.offset));targetError=Math.max(targetError,current.targetError)
    }
    rows.push({scheme,component,drift,targetError})
   }
  }
  app.camera.setScheme('classic');v.state.component='adaptiveNut';v.followComponent();v.draw()
  return rows
 })
 console.log('Component-relative follow over 155-212 s:',JSON.stringify(result))
 assert.ok(result.every(r=>r.drift<.001&&r.targetError<.001),JSON.stringify(result))
 await screenshot('reported-view')
}
