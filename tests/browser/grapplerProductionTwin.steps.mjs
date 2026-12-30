/* global window, document */
import assert from 'node:assert/strict'
export default async function({page,screenshot}) {
  await page.waitForFunction(()=>window.grapplerEngineering||document.querySelector('.startup-error'),{timeout:240000})
  const result=await page.evaluate(async()=>{
    const error=document.querySelector('.startup-error')?.textContent
    if(error)return {error}
    const app=window.tetheredRing.app,view=window.grapplerEngineering
    await view.forceChart.ready
    view.draw({force:true})
    const C=app.launchSystem.movingObjectClass('virtualAdaptiveNuts'),model=C.activeObjects.get(0)?.model
    const fields=view.gui.controllersRecursive().map(c=>c.property)
    const countVisible=()=>model.grappler.pads.instanceIds.filter(id=>model.grappler.pads.instances[id].visible).length
    const initial=countVisible()
    const initialSelection={center:view.state.slotNumber,first:model.userData.grapplerInspection.firstSlot,
      chartFirst:view.forceChart.source.firstSlot,nSlots:view.state.nSlots}
    const slot=view.gui.controllersRecursive().find(c=>c.property==='slotNumber')
    const count=view.gui.controllersRecursive().find(c=>c.property==='nSlots')
    slot.setValue(3);count.setValue(2)
    await view.forceChart.ready;view.draw({force:true})
    const selected=countVisible(),saved=app.getInspectionViewState()
    const time=view.gui.controllersRecursive().find(c=>c.property==='time')
    const sampleForces=t=>{
      time.setValue(t)
      const {poses}=view.launch.atTime(view.state.time)
      return {time:view.state.time,attached:poses.grapplerPoses.slice(2,4).filter(p=>p.attached).length,
        arrows:model.children.filter(o=>o.name==='engineeringForce').length}
    }
    const released=sampleForces(50),engaged=sampleForces(138)
    return {architecture:app.d.launcherArchitecture.value,orthographic:app.camera3d.isOrthographicCamera,
      realModel:app.scene.getObjectById(model.id)===model,realMotion:view.launch.motion===app.launchSystem.screwMotion,
      initial,initialSelection,selected,released,engaged,slot:saved.state.grappler.slotNumber,nSlots:saved.state.grappler.nSlots,
      points:view.forceChart.data.points.length,finite:view.forceChart.data.points.every(p=>[p.total,p.x,p.y,p.z].every(Number.isFinite)),
      controlled:fields.some(f=>/controlled/i.test(f)),fields}
  })
  console.log(JSON.stringify(result))
  assert.ok(!result.error,result.error)
  assert.equal(result.architecture,1)
  assert.ok(result.orthographic&&result.realModel&&result.realMotion)
  assert.equal(result.initial,20);assert.equal(result.selected,8)
  assert.equal(result.initialSelection.first,result.initialSelection.center-3)
  assert.equal(result.initialSelection.chartFirst,result.initialSelection.first)
  assert.equal(result.slot,3);assert.equal(result.nSlots,2)
  assert.ok(Math.abs(result.released.time-50)<.001)
  assert.equal(result.released.attached,0)
  assert.equal(result.released.arrows,0)
  assert.ok(Math.abs(result.engaged.time-138)<.001)
  assert.ok(result.engaged.attached>0)
  assert.ok(result.engaged.arrows>0)
  assert.ok(result.points>500&&result.finite)
  assert.equal(result.controlled,false)
  await screenshot('production')
}
