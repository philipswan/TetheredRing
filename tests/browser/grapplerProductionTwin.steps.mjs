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
    const initialSelection={center:view.state.slotNumber,first:model.userData.grapplerInspection.firstSlot,nSlots:view.state.nSlots}
    const {poses}=view.launch.atTime(view.state.time)
    initialSelection.gripping=poses.grapplerPoses.slice(initialSelection.first,initialSelection.first+initialSelection.nSlots)
      .filter(p=>p.attached).length
    const slot=view.gui.controllersRecursive().find(c=>c.property==='slotNumber')
    const count=view.gui.controllersRecursive().find(c=>c.property==='nSlots')
    const time=view.gui.controllersRecursive().find(c=>c.property==='time')
    // Test hiding the loaded centre while outer carriages are parked.
    time.setValue(6)
    const history=view.forceChart.data
    const readout=()=>Array.from(document.querySelectorAll('.grappler-force-readout [data-newtons]'),row=>Number(row.dataset.newtons))
    const initialForces=readout()
    const camera=view.camera,controls=app.camera.controls
    const target=controls.target.clone().addScaledVector(camera.up,1.25)
    const position=camera.position.clone().sub(controls.target).applyAxisAngle(camera.up,.2).add(target)
    app.camera.setState({position:position.toArray(),target:target.toArray(),up:camera.up.toArray(),
      orbitUp:camera.up.toArray(),fov:camera.fov})
    camera.zoom=1.75
    view.draw({force:true})
    const snapshot=()=>[...camera.position.toArray(),...controls.target.toArray(),...camera.quaternion.toArray(),camera.zoom]
    const before=snapshot()
    count.setValue(2)
    await view.forceChart.ready;view.draw({force:true})
    const cameraChange=Math.max(...snapshot().map((x,i)=>Math.abs(x-before[i])))
    const fewerForces=readout()
    // Slots 15–16 have a full grip by 138 s with the minimum grip time enabled.
    slot.setValue(15)
    await view.forceChart.ready;view.draw({force:true})
    const selected=countVisible(),saved=app.getInspectionViewState()
    const hiddenForces=readout(),sameHistory=history===view.forceChart.data
    const hiddenArrows=model.children.filter(o=>o.name==='engineeringForce').length
    const sampleForces=t=>{
      time.setValue(t)
      const {poses}=view.launch.atTime(view.state.time)
      const {firstSlot,nSlots}=model.userData.grapplerInspection
      return {time:view.state.time,attached:poses.grapplerPoses.slice(firstSlot,firstSlot+nSlots).filter(p=>p.attached).length,
        arrows:model.children.filter(o=>o.name==='engineeringForce').length}
    }
    const released=sampleForces(10),engaged=sampleForces(138)
    return {architecture:app.d.launcherArchitecture.value,orthographic:app.camera3d.isOrthographicCamera,
      realModel:app.scene.getObjectById(model.id)===model,realMotion:view.launch.motion===app.launchSystem.screwMotion,
      initial,initialSelection,cameraChange,selected,released,engaged,slot:saved.state.grappler.slotNumber,nSlots:saved.state.grappler.nSlots,
      initialForces,fewerForces,hiddenForces,sameHistory,hiddenArrows,
      points:view.forceChart.data.points.length,finite:view.forceChart.data.points.every(p=>[p.total,p.x,p.y,p.z].every(Number.isFinite)),
      controlled:fields.some(f=>/controlled/i.test(f)),fields}
  })
  console.log(JSON.stringify(result))
  assert.ok(!result.error,result.error)
  assert.equal(result.architecture,1)
  assert.ok(result.orthographic&&result.realModel&&result.realMotion)
  assert.equal(result.initialSelection.nSlots,59)
  assert.equal(result.initialSelection.gripping,45)
  for (const key of ['adaptiveNutGrapplerMaxGapSpeed','adaptiveNutGrapplerMaxSlideSpeed','adaptiveNutGrapplerSlideHoldTime','adaptiveNutGrapplerSlideTransitionTime']) {
    assert.ok(result.fields.includes(key))
  }
  assert.equal(result.initial,4*result.initialSelection.nSlots);assert.equal(result.selected,8)
  assert.ok(result.cameraChange<1e-6,'changing nSlots moved the camera')
  assert.equal(result.initialSelection.first,result.initialSelection.center-1-Math.floor(result.initialSelection.nSlots/2))
  assert.ok(result.sameHistory)
  assert.ok(result.initialForces[0]>0)
  assert.deepEqual(result.fewerForces,result.initialForces)
  assert.deepEqual(result.hiddenForces,result.initialForces)
  assert.equal(result.hiddenArrows,0)
  assert.equal(result.slot,15);assert.equal(result.nSlots,2)
  assert.ok(Math.abs(result.released.time-10)<.001)
  assert.equal(result.released.attached,0)
  assert.equal(result.released.arrows,0)
  assert.ok(Math.abs(result.engaged.time-138)<.001)
  assert.ok(result.engaged.attached>0)
  assert.ok(result.engaged.arrows>0)
  assert.ok(result.points>500&&result.finite)
  assert.equal(result.controlled,false)
  await screenshot('production')
}
