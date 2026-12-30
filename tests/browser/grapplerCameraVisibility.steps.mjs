/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:240000})
 await page.evaluate(async()=>{await window.grapplerEngineering.forceChart.ready})
 await page.waitForFunction(()=>{
  const a=window.tetheredRing?.app;if(!a)return false
  let ready=0
  const C=a.launchSystem.objectClasses.find(c=>c.className==='virtualMassDriverScrews')
  for(const r of C?.refFrames??[])for(const w of r.wedges??[])for(const o of w.virtualMassDriverScrews??[])if(o.model?.visible)o.model.traverseVisible(m=>{if(m.isMesh&&m.layers.isEnabled(1)&&m.geometry?.attributes.position?.count>1000)ready++})
  return ready>=2
 },{timeout:120000})
 const result=await page.evaluate(async()=>{
  const {Vector3}=await import('/node_modules/three/build/three.module.js')
  const a=window.tetheredRing.app,v=window.grapplerEngineering
  a.shots.pause()
  const canvas=a.renderer.domElement,gl=a.renderer.getContext(),dpr=gl.drawingBufferWidth/canvas.clientWidth
  const left=a.sidebar.root.getBoundingClientRect().right+8,right=v.gui.domElement.getBoundingClientRect().left-8
  const top=10,bottom=v.forceChart.controls.root.getBoundingClientRect().top-10
  const x=Math.ceil(left*dpr),y=Math.ceil((canvas.clientHeight-bottom)*dpr),width=Math.floor((right-left)*dpr),height=Math.floor((bottom-top)*dpr)
  const pixels=()=>{const data=new Uint8Array(width*height*4);gl.readPixels(x,y,width,height,gl.RGBA,gl.UNSIGNED_BYTE,data);return data}
  const control=v.gui.controllersRecursive().find(c=>c.property==='showScrews')
  control.setValue(false);v.draw({force:true});const without=pixels()
  control.setValue(true);v.draw({force:true});const withScrews=pixels()
  let different=0,maxDelta=0
  for(let i=0;i<without.length;i+=4){let delta=0;for(let k=0;k<3;k++)delta+=Math.abs(withScrews[i+k]-without[i+k]);if(delta>12)different++;maxDelta=Math.max(maxDelta,delta)}
  const f=v.tracked,offset=a.camera3d.position.clone().sub(a.camera.controls.target).normalize(),rightward=new Vector3().crossVectors(f.forward,f.upward)
  const components=[offset.dot(rightward),offset.dot(f.forward),offset.dot(f.upward)]
  const initialSpan=v.state.span,time=a.clock.time
  // A saved end-on camera can be recovered using Fit view too.
  a.camera.setState({position:f.point.clone().addScaledVector(f.forward,300).toArray(),target:f.point.toArray(),up:f.upward.toArray(),orbitUp:f.upward.toArray(),fov:a.camera3d.fov})
  v.fitView()
  const restored=a.camera3d.position.clone().sub(a.camera.controls.target).normalize()
  const recoveryEnd=a.launchSystem.launchSimTime('virtualAdaptiveNuts',0,a.launchSystem.inlineNutStorage.stopTime)
  return {different,maxDelta,region:{left,right,top,bottom},nSlots:v.state.nSlots,components,initialSpan,
   time,playhead:a.shots.playhead,shotEnd:a.shots.simTimeAt(a.shots.duration),recoveryEnd,
   speed:a.shots.playbackSpeed,sliders:v.launch.nut.axialTravel,position:a.camera3d.position.toArray(),target:a.camera.controls.target.toArray(),
   restored:[restored.dot(rightward),restored.dot(f.forward),restored.dot(f.upward)],paused:a.clock.time===time}
 })
 console.log(JSON.stringify(result))
 const expected=[-1703389.057,2127598.785,-5763820.244]
 assert.equal(result.nSlots,59)
 assert.equal(result.speed,0.1)
 assert.equal(result.sliders,true)
 assert.ok(Math.abs(result.time-26.97176333333334)<1e-6)
 assert.ok(Math.abs(result.playhead)<1e-6)
 assert.ok(Math.abs(result.shotEnd-result.recoveryEnd)<1e-6)
 assert.ok(result.different>500,'Screws must visibly change pixels in the area between panels, not merely have visible=true')
 assert.ok(result.paused)
 for(let i=0;i<3;i++){
  assert.ok(Math.abs(result.position[i]-expected[i])<.05,'Camera must match the saved screw-entry view')
  assert.ok(Math.abs(result.restored[i]-result.components[i])<.002,'Fit view must recover the reference angle')
 }
 assert.ok(Math.abs(result.initialSpan-11.53865465)<.001)
 await screenshot('visible-screws-reference-camera')
}
