import assert from 'node:assert/strict'
/* global window,document */
export default async function({page,screenshot}) {
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const result=await page.evaluate(async()=>{
  const {app}=window.tetheredRing,v=window.bracketEngineering,c=key=>v.gui.controllersRecursive().find(c=>c.property===key)
  c('startPosition').setValue(20);c('endPosition').setValue(40);c('position').setValue(30)
  const absoluteScale={start:[c('startPosition')._min,c('startPosition')._max],position:[c('position')._min,c('position')._max],end:[c('endPosition')._min,c('endPosition')._max]}
  c('startPosition').setValue(25);const preserved=app.clock.time
  c('endPosition').setValue(28);const clamped=app.clock.time
  c('position').setValue(100);const upper=app.clock.time
  c('position').setValue(0);const lower=app.clock.time
  c('component').setValue('launchSled');v.state.span=12;v.camera.zoom=1.25;v.draw()
  navigator.clipboard.writeText=async text=>{window.copiedInspectionUrl=text}
  const status=document.querySelector('.view-status');status.querySelector('button').click()
  await Promise.resolve()
  return {absoluteScale,preserved,clamped,upper,lower,copyVisible:!status.hidden,url:window.copiedInspectionUrl,component:v.state.component,span:v.state.span,zoom:v.camera.zoom}
 })
 console.log('Absolute position controls:',JSON.stringify({...result,url:'captured'}))
 assert.deepEqual(result.absoluteScale.start,result.absoluteScale.position);assert.deepEqual(result.absoluteScale.end,result.absoluteScale.position)
 assert.equal(result.preserved,30);assert.equal(result.clamped,28);assert.equal(result.upper,28);assert.equal(result.lower,25);assert.ok(result.copyVisible&&result.url)
 const saved=JSON.parse(new URL(result.url).searchParams.get('view'))
 assert.equal(saved.inspection.state.component,'launchSled');assert.equal(saved.inspection.state.position,25)
 await page.goto(result.url,{waitUntil:'domcontentloaded',timeout:180000})
 await page.waitForFunction(()=>!!window.bracketEngineering,{timeout:240000})
 const restored=await page.evaluate(()=>{const v=window.bracketEngineering;v.draw();return {component:v.state.component,time:window.tetheredRing.app.clock.time,start:v.state.startPosition,end:v.state.endPosition,span:v.state.span,zoom:v.camera.zoom,copy:!document.querySelector('.view-status').hidden}})
 console.log('Copied inspection restored:',JSON.stringify(restored))
 assert.deepEqual(restored,{component:'launchSled',time:25,start:25,end:28,span:12,zoom:1.25,copy:true})
 await screenshot('restored-view')
}
