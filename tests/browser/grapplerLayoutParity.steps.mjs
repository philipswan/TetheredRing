/* global window, document */
import assert from 'node:assert/strict'

// Run with --url-params preset=grapplerSubsystem. Compare the reference UI with
// the production inspection without importing or building a second model there.
export default async function({page,screenshot}) {
 const results=[]
 for(const preset of ['grapplerSubsystem','grapplerEngineering']){
  const url=new URL(page.url())
  if(url.searchParams.get('preset')!==preset){
   url.search='';url.searchParams.set('preset',preset)
   // Compare the same fixed arm spacing as the reference subsystem.
   if(preset==='grapplerEngineering')url.searchParams.set('view',JSON.stringify({preset,parameters:{adaptiveNutGrapplerAxialTravel:false}}))
   await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:240000})
  }
  await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:240000})
  const result=await page.evaluate(async()=>{
   const v=window.grapplerEngineering,a=window.tetheredRing?.app
   if(!v)return {error:document.querySelector('.startup-error')?.textContent}
   await v.planningReady
   // Compare the same single-slot selection in both presets.
   if(a)v.gui.controllersRecursive().find(c=>c.property==='nSlots').setValue(1)
   await v.forceChart.ready
   if(a)v.draw({force:true});else v.shotApp.render()
   const p=a?.d??v.params,rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}}
   return {gui:rect(v.gui.domElement),sidebar:rect((a??v.shotApp).sidebar.root),
    chart:['chartLeft','chartTop','chartWidth','chartHeight'].map(k=>p[k].value),
    slot:v.state.slotNumber,architecture:p.launcherArchitecture.value,
    physical:['launcherMassDriverExitVelocity','launchVehicleMassDriverForwardAcceleration','adaptiveNutNumGrapplers','adaptiveNutGrapplerSequencingMode','adaptiveNutGrapplerAxialTravel'].map(k=>p[k].value),
    end:v.launch.endTime,points:v.forceChart.data.points,
    production:!!a&&v.launch.motion===a.launchSystem.screwMotion,
    controlled:v.gui.controllersRecursive().some(c=>c.property==='mode')}
  })
  assert.ok(!result.error,result.error)
  results.push(result)
  await screenshot(preset)
 }
 const [reference,production]=results
 assert.equal(production.gui.width,reference.gui.width)
 for(const key of ['x','y','width','height'])assert.ok(Math.abs(production.sidebar[key]-reference.sidebar[key])<2,`shot panel ${key}`)
 assert.deepEqual(production.chart,reference.chart)
 assert.deepEqual(production.physical,reference.physical)
 assert.equal(production.slot,reference.slot)
 assert.equal(production.architecture,1)
 assert.ok(production.production)
 assert.equal(production.controlled,false)
 const peak=data=>Math.max(...data.points.map(p=>p.total))
 const difference=Math.abs(peak(production)/peak(reference)-1)
 assert.ok(difference<1e-4,'matched configuration peak force')
 assert.ok(Math.abs(production.end-reference.end)<.01,'sited ramp timing remains close to the local approximation')
 for(const time of [10,50,100]){
  const nearest=data=>data.points.reduce((a,b)=>Math.abs(a.time-time)<Math.abs(b.time-time)?a:b)
  const r=nearest(reference),p=nearest(production)
  for(const component of ['total','x','y','z'])assert.ok(Math.abs(p[component]/r[component]-1)<.01,`${component} at ${time}s`)
 }
 console.log(JSON.stringify({referencePeak:peak(reference),productionPeak:peak(production),relativePeakDifference:difference,
  referenceEnd:reference.end,productionEnd:production.end,sidebar:production.sidebar,chart:production.chart,physical:production.physical}))
}
