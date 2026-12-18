import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
  await page.waitForFunction(()=>!!window.tetheredRing?.app?.landmarkNavigation,{timeout:180000})
  const result=await page.evaluate(async()=>{
    const {app}=window.tetheredRing
    const {launcherLandmarks}=await import('/src/camera/launcherLandmarks.js')
    const nav=app.landmarkNavigation
    const labels=Array.from(nav.control.domElement.querySelectorAll('option'),o=>o.textContent)
    const results=[]
    let tick=null
    window.requestAnimationFrame=fn=>{tick=fn;return 1}
    window.cancelAnimationFrame=()=>{tick=null}
    for(const scheme of (app.camera.setScheme?['classic','smart']:['classic'])) {
      app.camera.setScheme?.(scheme)
      const id=scheme==='classic'?'ramp-top':'ramp-start'
      const destination=launcherLandmarks(app).find(p=>p.id===id)
      const before=app.camera.getState()
      const succeeded=nav.goTo(id),disabled=!app.camera.controls.enabled
      const first=tick;first(window.performance.now()+2500)
      const middle=app.camera.getState()
      tick(window.performance.now()+5100)
      const after=app.camera.getState()
      const error=Math.hypot(...after.target.map((v,i)=>v-destination.point.getComponent(i)))
      const completed=app.camera.controls.enabled
      nav.goTo('airlock');app.renderer.domElement.dispatchEvent(new window.Event('pointerdown'))
      const cancelled=app.camera.controls.enabled&&tick===null
      results.push({scheme,succeeded,disabled,completed,cancelled,error,moved:middle.position.some((v,i)=>v!==before.position[i])})
    }
    return {labels,results,unknownRejected:!nav.goTo('missing-landmark')}
  })
  console.log('Landmark navigation:',JSON.stringify(result))
  assert.ok(result.labels.some(l=>l.includes('Exit airlock')))
  assert.ok(result.labels.some(l=>l.includes('Sled stashing')))
  for(const r of result.results){assert.ok(r.succeeded&&r.disabled&&r.completed&&r.cancelled&&r.moved);assert.ok(r.error<1e-6)}
  assert.ok(result.unknownRejected)
}
