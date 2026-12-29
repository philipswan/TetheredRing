import assert from 'node:assert/strict'
/* global window, document */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.bracketEngineering||document.querySelector('.startup-error'),{timeout:240000})
 const result=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering
  const {Vector3,Quaternion,Matrix4}=await import('/node_modules/three/build/three.module.js')
  const controller=key=>v.gui.controllersRecursive().find(c=>c.property===key)
  const basis=f=>new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(f.forward,new Vector3(),f.upward))
  const rows=[]
  for(const scheme of ['classic','smart']) {
   app.camera.setScheme(scheme)
   app.shots.jumpToSimTime(170.4);v.draw({force:true})
   for(const component of ['launchVehicle','launchSled','adaptiveNut']) {
    controller('component').setValue(component);v.draw({force:true})
    const f=v.tracked,q=basis(f).invert().multiply(v.camera.quaternion)
    const initialOffset=v.camera.position.clone().sub(f.componentPoint).applyQuaternion(basis(f).invert())
    const ndc=f.componentPoint.clone().project(v.camera)
    app.shots.jumpToSimTime(app.clock.time+.1);v.draw({force:true})
    const next=v.tracked,offset=v.camera.position.clone().sub(next.componentPoint).applyQuaternion(basis(next).invert())
    rows.push({scheme,component,centreError:Math.hypot(ndc.x,ndc.y),relativeDrift:offset.distanceTo(initialOffset),
      orientationDrift:q.angleTo(basis(next).invert().multiply(v.camera.quaternion)),tracking:app.camera.tracking})
   }
  }
  app.camera.setScheme('classic');controller('component').setValue('launchVehicle');app.shots.jumpToSimTime(170.4);v.draw({force:true})
  const clipping=[]
  for(const range of [25,1000]) {
   controller('range').setValue(range);v.draw({force:true})
   const f=v.tracked,testPoint=f.point.clone().addScaledVector(f.forward,100)
   const materials=new Set()
   app.scene.traverse(o=>{if(o.layers.isEnabled(1)&&o.material)for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m.clippingPlanes?.length===6)materials.add(m)})
   clipping.push({range,materials:materials.size,pointAt100mVisible:[...materials].every(m=>m.clippingPlanes.every(p=>p.distanceToPoint(testPoint)>=0))})
  }
  controller('range').setValue(25);v.draw({force:true})
  const menu=v.gui.domElement.getBoundingClientRect(),shots=app.sidebar.root.getBoundingClientRect()
  return {rows,clipping,menu:{width:menu.width,left:menu.left},shots:{left:shots.left,top:shots.top,width:shots.width},width:app.container.clientWidth,
    viewport:app.renderer.getViewport(new (await import('/node_modules/three/build/three.module.js')).Vector4()).toArray()}
 })
 console.log('Bracket UI:',JSON.stringify(result))
 assert.ok(result.menu.width<result.width*.4)
 assert.ok(result.shots.left<16&&result.shots.top<16)
 assert.equal(result.viewport[2],result.width)
 assert.ok(result.rows.every(r=>r.tracking&&r.centreError<1e-5&&r.relativeDrift<.01&&r.orientationDrift<.001),JSON.stringify(result.rows))
 assert.ok(result.clipping.every(r=>r.materials>0))
 assert.equal(result.clipping[0].pointAt100mVisible,false);assert.equal(result.clipping[1].pointAt100mVisible,true)
 await screenshot('centred-inspection')
}
