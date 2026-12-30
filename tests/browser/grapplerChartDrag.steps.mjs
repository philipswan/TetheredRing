/* global window, document */
import assert from 'node:assert/strict'

export default async function({page,screenshot}) {
 await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:240000})
 await page.evaluate(async()=>{
  const v=window.grapplerEngineering
  await v.forceChart.ready;v.shots.pause();v.draw({force:true})
  const chart=v.forceChart,render=chart.render.bind(chart)
  window.chartDragCheck={time:window.tetheredRing.app.clock.time,data:chart.data,frames:[]}
  chart.render=(...args)=>{window.chartDragCheck.frames.push({...chart.overlays.chartRect});return render(...args)}
 })
 const handle=await page.$('.chart-controls:not([hidden]) .chart-move-handle'),box=await handle.boundingBox()
 const before=await page.evaluate(()=>({...window.grapplerEngineering.forceChart.overlays.chartRect}))
 const saved=await page.evaluate(()=>{
  const app=window.tetheredRing.app
  return ['chartLeft','chartTop','chartWidth','chartHeight'].map(key=>[app.initialView?.parameters?.[key],app.store.get(key)])
 })
 for(const [expected,actual] of saved)if(expected!=null)assert.equal(actual,expected)
 await screenshot('before-drag')
 await page.mouse.move(box.x+box.width*.7,box.y+box.height/2)
 await page.mouse.down()
 await page.mouse.move(box.x+box.width*.7+50,box.y+box.height/2-100,{steps:8})
 await page.waitForFunction(()=>{
  const check=window.chartDragCheck,rect=window.grapplerEngineering.forceChart.overlays.chartRect
  return check.frames.some(frame=>Math.abs(frame.x-rect.x)<.1&&Math.abs(frame.y-rect.y)<.1)
 })
 const during=await page.evaluate(()=>{
  const chart=window.grapplerEngineering.forceChart,check=window.chartDragCheck
  return {rect:{...chart.overlays.chartRect},frames:check.frames.length,editing:chart.controls.root.dataset.editing,
   paused:window.tetheredRing.app.clock.time===check.time,sameData:chart.data===check.data}
 })
 assert.equal(during.editing,'move')
 assert.ok(Math.abs(during.rect.x-before.x-50)<1)
 assert.ok(Math.abs(during.rect.y-before.y+100)<1)
 assert.ok(during.frames>0&&during.paused&&during.sameData)
 await screenshot('chart-moving-before-release')
 await page.mouse.up()
 // Keyboard layout changes use the same paused-frame invalidation.
 await handle.focus()
 const frames=await page.evaluate(()=>window.chartDragCheck.frames.length)
 await page.keyboard.press('ArrowRight')
 await page.waitForFunction(n=>window.chartDragCheck.frames.length>n,{},frames)
 // A letterboxed shot uses a smaller viewport than the containing page.
 // Compare the actual WebGL panel corners with the HTML drag frame.
 for(const mode of ['shot','free']){
  const offsets=await page.evaluate(mode=>{
   const v=window.grapplerEngineering,app=window.tetheredRing.app
   v.shots.setViewMode(mode);v.draw({force:true})
   const {chart,overlays,controls}=v.forceChart
   const canvas=app.renderer.domElement,box=canvas.getBoundingClientRect(),frame=controls.root.getBoundingClientRect()
   const scale=Math.min(box.width/canvas.width,box.height/canvas.height)
   const gl=app.renderer.getContext(),[x,y,w,h]=gl.getParameter(gl.VIEWPORT)
   return [-1,1].flatMap(sign=>{
    const point=chart.panel.position.clone().set(sign/2,-sign/2,0).applyMatrix4(chart.panel.matrixWorld).project(overlays.camera)
    const left=box.left+(box.width-canvas.width*scale)/2+(x+w*(1+point.x)/2)*scale
    const top=box.top+(box.height+canvas.height*scale)/2-(y+h*(1+point.y)/2)*scale
    return [left-(sign<0?frame.left:frame.right),top-(sign<0?frame.top:frame.bottom)]
   })
  },mode)
  assert.ok(offsets.every(d=>Math.abs(d)<1),`${mode} chart offsets in pixels: ${offsets}`)
 }
 console.log(JSON.stringify({before,during}))
}
