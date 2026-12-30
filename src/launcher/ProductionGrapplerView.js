import * as THREE from 'three'
import {PixelLOD} from '../scene/PixelLOD.js'
import {prefetchScrewGeometry} from './MassDriverScrew.js'
import {grapplerContactForce} from './grapplerStrength.js'
import {engineeringFlightProfile} from './grapplerEngineeringProfile.js'
import {screwProfileFaceAngle} from './screwFlightProfile.js'
import GUI from 'three/addons/libs/lil-gui.module.min.js'
import {startBracketEngineeringView} from './BracketEngineeringView.js'
import {GrapplerForceChartView} from './GrapplerForceChartView.js'
import {sampleGrapplerPeakForce} from './grapplerForceScale.js'
import {productionGrapplerLoadAt} from './grapplerLoadSampling.js'

// Adapts the solved production launcher to the existing chart interface. No
// second trajectory, recovery solver, geometry factory or pose planner is built.
export function productionGrapplerChartSource(app) {
  const l=app.launchSystem,nut=l.movingObjectClass('virtualAdaptiveNuts')
  return {motion:l.screwMotion,nut,braking:l.adaptiveNutBrakingProfile,
    feederTime:l.timeWithinFeederRail,screwStartDistance:nut.screwStartDistance,
    endTime:l.screwMotion.duration,
    atTime(time){return productionGrapplerLoadAt(app.d,l,nut,time)}}
}

// Same local viewing direction and projected scale as the subsystem's
// perspective camera at (8,-9,7), with a 45-degree vertical field of view.
const initialSpan=2*Math.hypot(8,9,7)*Math.tan(Math.PI/8)
const initialCameraOffset=f=>new THREE.Vector3().crossVectors(f.forward,f.upward).multiplyScalar(8)
  .addScaledVector(f.forward,-9).addScaledVector(f.upward,7).normalize().multiplyScalar(300)

export async function startProductionGrapplerView(app) {
  const hooks={initialCameraOffset,initialPosition:app.clock.time},view=await startBracketEngineeringView(app,{title:'Grappler engineering',showScrews:true,showTubes:false,showBrackets:false,span:initialSpan,pinTargetToCurve:false,hooks})
  view.gui.hide()
  const gui=new GUI({title:'Grappler engineering'}),store=app.store
  const state={slotNumber:Math.floor(app.d.adaptiveNutNumGrapplers.value/2)+1,nSlots:5,showBody:false,
    showScrews:true,screwOpacity:1,showRails:false,time:app.clock.time,span:initialSpan}
  Object.assign(state,app.initialView?.inspection?.state?.grappler ?? {})
  const getInspection=app.getInspectionViewState,getAnimation=app.getAnimationState,setAnimation=app.setAnimationState
  app.getInspectionViewState=()=>({...getInspection(),state:{...getInspection().state,grappler:{...state}}})
  app.getAnimationState=()=>({...getAnimation(),grapplerEngineering:{...state}})
  app.setAnimationState=animation=>{setAnimation(animation);if(animation?.grapplerEngineering){Object.assign(state,animation.grapplerEngineering);refreshSelection()}}
  let launch=productionGrapplerChartSource(app),pending=false
  let peakForce=sampleGrapplerPeakForce(app.d,launch).maxForce
  const chart=new GrapplerForceChartView(store,gui,app.container,launch,range=>{
    peakForce=sampleGrapplerPeakForce(app.d,launch,range).maxForce;view.draw({force:true})
  },app.initialView?.parameters)
  chart.attachApp(app)
  // Chart edits must redraw even when simulation time and camera are unchanged.
  chart.requestRender=()=>view.invalidate()
  const firstSlot=()=>state.slotNumber-1-Math.floor((state.nSlots-1)/2)
  const refreshSelection=()=>{
    const count=app.d.adaptiveNutNumGrapplers.value
    state.nSlots=Math.max(1,Math.min(count,Math.round(state.nSlots)))
    const before=Math.floor((state.nSlots-1)/2),after=state.nSlots-1-before
    state.slotNumber=Math.max(1+before,Math.min(count-after,Math.round(state.slotNumber)))
    const model=view.componentModels.get('virtualAdaptiveNuts')
    if(model)model.userData.grapplerInspection={firstSlot:firstSlot(),nSlots:state.nSlots}
    chart.update(launch,{...state,slotNumber:firstSlot()+1});chart.ready.then(()=>view.draw({force:true})).catch(error=>{readout.textContent=error.message});view.followComponent();view.draw({force:true})
  }
  const playback=gui.addFolder('Launch playback')
  const modes=store.definitions.adaptiveNutGrapplerSequencingMode.options
  playback.add(store.values,'adaptiveNutGrapplerSequencingMode',{Original:modes.Original,'Constant rate':modes.OriginalConstantRate,Scheduled:modes.Scheduled})
    .name('Grappler mode').onChange(()=>parametersChanged())
  const slot=playback.add(state,'slotNumber',1,app.d.adaptiveNutNumGrapplers.value,1).name('Center Grappler Slot').listen().onChange(refreshSelection)
  const count=playback.add(state,'nSlots',1,app.d.adaptiveNutNumGrapplers.value,1).name('nSlots').onChange(refreshSelection)
  const timeControl=playback.add(state,'time',0,launch.endTime,.001).name('Launch time (s)').listen().onChange(t=>{
    app.shots.pause();app.shots.jumpToSimTime(app.launchSystem.launchSimTime('virtualAdaptiveNuts',0,t+launch.feederTime));view.state.position=app.clock.time;view.syncWindow('position');view.draw({force:true})
  })
  const display=gui.addFolder('Display');display.close()
  display.add(state,'showBody').name('Show nut body').onChange(()=>view.draw({force:true}))
  for(const [key,label] of [['showScrews','Show screws'],['showRails','Show rails']])display.add(state,key).name(label).onChange(()=>{view.state[key]=state[key];view.draw({force:true})})
  display.add(state,'screwOpacity',0,1,.01).name('Screw opacity').listen().onChange(()=>view.invalidate())
  display.add(state,'span',.1,20,.1).name('View height (m)').onChange(x=>{view.state.span=x;view.draw({force:true})})
  const fitView=()=>{
    const f=view.tracked;if(!f)return
    app.shots.setViewMode('free');app.camera.controls.stopMotion?.()
    state.span=initialSpan;view.state.span=initialSpan;view.camera.zoom=1
    app.camera.setState({position:f.point.clone().add(initialCameraOffset(f)).toArray(),target:f.point.toArray(),
      up:f.upward.toArray(),orbitUp:f.upward.toArray(),fov:360/Math.PI*Math.atan(initialSpan/2000)})
    view.followComponent();view.draw({force:true})
  }
  display.add({fit:fitView},'fit').name('Fit view')
  for(const [title,fields] of [
    ['Assumed arm material',[['adaptiveNutArmMaterialDensity','Density (kg/m3)'],['adaptiveNutArmMaterialYieldStrength','Yield (Pa)'],['adaptiveNutArmMaterialElasticModulus','Young modulus (Pa)'],['adaptiveNutArmSafetyFactor','Safety factor']]],
    ['Centrifugal flight profile',[['launcherMassDriverScrewRevolutionsPerSecond','Screw rotation (rev/s)'],['launcherMassDriverScrewMaterialDensity','Flight density (kg/m3)'],['launcherMassDriverScrewMaterialYieldStrength','Flight yield (Pa)'],['launcherMassDriverScrewEngineeringFactor','Flight engineering factor'],['launcherMassDriverScrewThreadThickness','Reference thickness (m)'],['launcherMassDriverScrewThreadTaperRatio','Tip/reference ratio']]],
  ]){
    const folder=gui.addFolder(title)
    for(const [key,label] of fields){const d=store.definitions[key];folder.add(store.values,key,d.min,d.max).name(label).onFinishChange(()=>parametersChanged())}
    if(title==='Centrifugal flight profile')folder.close()
  }
  async function parametersChanged(){
    if(pending)return
    pending=true;app.shots.pause()
    try{
      store.derive();app.applyAllParameters()
      await app.launchSystem.terrainReady
      launch=productionGrapplerChartSource(app)
      peakForce=sampleGrapplerPeakForce(app.d,launch).maxForce
      slot.max(app.d.adaptiveNutNumGrapplers.value);count.max(app.d.adaptiveNutNumGrapplers.value);timeControl.max(launch.endTime)
      refreshSelection();view.followComponent()
    } finally {pending=false}
  }
  const readout=document.createElement('div')
  readout.className='grappler-force-readout'
  readout.style.cssText='position:absolute;right:16px;bottom:16px;background:#101820e8;padding:12px;font:13px/1.6 monospace;pointer-events:none;color:#fff'
  const forceTitle=document.createElement('div');readout.append(forceTitle)
  const forceRows=Object.fromEntries(Object.entries({total:'#ffdd66',x:'#ff8877',y:'#88ee99',z:'#66ccff'}).map(([component,color])=>{
    const row=document.createElement('div');row.style.color=color;row.dataset.component=component;readout.append(row);return [component,row]
  }))
  const scaleReadout=document.createElement('div');readout.append(scaleReadout)
  app.container.append(readout)
  // Use the same unmodified ShotSidebar CSS and full canvas as the subsystem UI.
  hooks.layoutSidebar=()=>{app.sidebar.root.style.cssText=''}
  hooks.viewWidth=width=>width
  hooks.inspectionPosition=()=>app.planetCoordSys.worldToLocal(app.camera.controls.target.clone())
  hooks.inspectionRange=range=>Math.max(range,Math.hypot(view.camera.right-view.camera.left,view.camera.top-view.camera.bottom)/(2*view.camera.zoom)+app.d.launcherMassDriverScrewRoughLength.value)
  hooks.cacheKey=()=>state.slotNumber+':'+state.nSlots
  hooks.adjustTrackedFrame=f=>{
    const p=app.d,count=p.adaptiveNutNumGrapplers.value
    const offset=((firstSlot()+state.nSlots/2)/count-.5)*p.adaptiveNutGrapplerLength.value*p.launchSystemForwardScaleFactor.value
    f.point.addScaledVector(f.forward,offset);f.componentPoint.addScaledVector(f.forward,offset)
    f.localPoint=app.planetCoordSys.worldToLocal(f.point.clone())
  }
  const screwMaterials=new Map(),padMaterials=new Map(),screwVisibility=new Map(),meshMaterials=new Map()
  hooks.segmentRemoved=mesh=>meshMaterials.delete(mesh)
  const showOpaquePads=model=>{
    for(const shape of model.grappler?.pads.shapes??[]){
      const mesh=shape.mesh
      if(!mesh||meshMaterials.has(mesh))continue
      const source=mesh.material
      let material=padMaterials.get(source)
      if(!material){
        // Inspection pads retain production geometry and colors, without the
        // subpixel fade used for distant hardware in the planetary view.
        material=source.clone()
        material.onBeforeCompile=source.onBeforeCompile
        material.customProgramCacheKey=source.customProgramCacheKey
        material.onBeforeRender=source.onBeforeRender
        material.opacity=1;material.transparent=false;material.alphaHash=false;material.depthWrite=true
        padMaterials.set(source,material)
      }
      meshMaterials.set(mesh,source);mesh.material=material
    }
  }
  const inspectionScrewMaterial=source=>{
    let material=screwMaterials.get(source)
    if(!material){
      material=source.clone()
      material.onBeforeCompile=source.onBeforeCompile
      material.customProgramCacheKey=source.customProgramCacheKey
      material.onBeforeRender=source.onBeforeRender
      material.color?.setHex(0x879cae)
      screwMaterials.set(source,material)
    }
    return material
  }
  const frustum=new THREE.Frustum(),projection=new THREE.Matrix4(),bounds=new THREE.Sphere()
  const showScrewWindow=screwRoots=>{
    // Keep each installed segment while either screw intersects the camera.
    // The selected pad range controls the grapplers, not the ends of the screws.
    const camera=view.camera,enabled=state.showScrews&&state.screwOpacity>0
    camera.updateWorldMatrix(true,false)
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(const root of screwRoots){
      if(!root.screwSegment)continue
      if(!screwVisibility.has(root))screwVisibility.set(root,root.visible)
      root.updateWorldMatrix(true,true)
      root.visible=enabled&&root.children.some(lod=>{
        bounds.center.set(0,0,0)
        bounds.radius=Math.hypot(root.screwSegment.screwLength/2,lod.size/2)
        return frustum.intersectsSphere(bounds.applyMatrix4(lod.matrixWorld))
      })
      if(!root.visible){
        if(enabled)prefetchScrewGeometry(root,camera)
        continue
      }
      // A single frame step can travel many segments. Use the launcher's
      // recording path for just these screws so the threaded meshes exist
      // before we assign inspection layers and materials on this same frame.
      const budget=PixelLOD.buildBudget
      try{
        PixelLOD.buildBudget=Infinity
        for(const lod of root.children)lod.update(view.camera)
      }finally{PixelLOD.buildBudget=budget}
      root.traverse(o=>{if(o.material&&!meshMaterials.has(o)){
        meshMaterials.set(o,o.material)
        o.material=Array.isArray(o.material)?o.material.map(inspectionScrewMaterial):inspectionScrewMaterial(o.material)
      }})
    }
    for(const material of screwMaterials.values()){
      const transparent=state.screwOpacity<1
      if(material.transparent!==transparent)material.needsUpdate=true
      material.opacity=state.screwOpacity
      material.transparent=transparent
      material.depthWrite=!transparent
    }
  }
  // Keep arrow materials alive across redraws. Three may still be compiling
  // their shaders asynchronously when a chart edit requests another frame.
  const forceObjects=[]
  let currentForces={total:0,x:0,y:0,z:0}
  const clearForces=()=>{for(const arrow of forceObjects){arrow.removeFromParent();arrow.dispose()}forceObjects.length=0}
  const updateForces=model=>{
    for(const arrow of forceObjects)arrow.removeFromParent()
    let used=0
    currentForces={total:0,x:0,y:0,z:0}
    const C=app.launchSystem.movingObjectClass('virtualAdaptiveNuts')
    const time=(C.activeObjects.get(0)?.deltaTAt(C.refFrames[0])??launch.feederTime)-launch.feederTime
    if(time<0||time>=launch.motion.screwEndTime)return
    const sample=launch.atTime(time),p=key=>app.d[key].value,poses=sample.poses
    const face=sample.forwardForce<0?1:0
    const engaged=poses.grapplerPoses.reduce((n,pose,i)=>n+(pose.attached&&poses.grapplerFaceMix[i]===face?1:0),0)
    if(!engaged||!sample.forwardForce)return
    const profile=engineeringFlightProfile(app.d),omega=2*Math.PI*p('launcherMassDriverScrewRevolutionsPerSecond')
    const radius=(p('launcherMassDriverScrewShaftOuterRadius')+p('adaptiveNutShaftToGrapplerPad')+p('launcherMassDriverScrewThreadRadius'))/2
    const scale=2/Math.max(1,peakForce)
    for(let slot=firstSlot();slot<firstSlot()+state.nSlots;slot++){
      const pose=poses.grapplerPoses[slot],mix=poses.grapplerFaceMix[slot]
      if(!pose.attached||mix!==face)continue
      const lift=pose.lift*p('adaptiveNutGrapplerPadLiftAwayDistance')
      const angle=pose.alpha-(2*mix-1)*lift/poses.grapplerOffset[slot].r*Math.sin(Math.atan(poses.grapplerThreadPitch[slot]))
      for(let pad=0;pad<4;pad++){
        const instance=model.grappler.pads.instances[model.grappler.pads.instanceIds[slot*4+pad]]
        if(!instance?.visible)continue
        const origin=new THREE.Vector3().setFromMatrixPosition(instance.matrix)
        const force=grapplerContactForce(app.d,{forwardForce:sample.forwardForce/(4*engaged),speed:sample.poseSpeed,radius,angle,
          side:pad%2===0?-1:1,row:pad<2?Math.PI:0,
          faceAngleAt:r=>screwProfileFaceAngle(profile,r,sample.poseSpeed/(omega*profile.tip),face===1?1:-1)})
        currentForces.total+=force.length()/(4*state.nSlots)
        for(const axis of ['x','y','z'])currentForces[axis]+=Math.abs(force[axis])/(4*state.nSlots)
        for(const [axis,color] of [['total',0xffdd66],['x',0xff8877],['y',0x88ee99],['z',0x66ccff]]){
          const vector=axis==='total'?force.clone():new THREE.Vector3().setComponent({x:0,y:1,z:2}[axis],force[axis])
          const length=vector.length()*scale
          if(length<1e-9)continue
          const arrow=forceObjects[used++]??=new THREE.ArrowHelper()
          arrow.position.copy(origin)
          arrow.setDirection(vector.normalize())
          arrow.setLength(length,Math.min(.22,length/4),Math.min(.1,length/8))
          arrow.setColor(color)
          arrow.name='engineeringForce';arrow.userData={component:axis,newtons:length/scale}
          arrow.traverse(object=>object.layers.enable(1));model.add(arrow)
        }
      }
    }
  }
  hooks.beforeRender=screwRoots=>{
    app.overlays.setChartVisible(false)
    const model=view.componentModels.get('virtualAdaptiveNuts')
    if(model){model.userData.grapplerInspection={firstSlot:firstSlot(),nSlots:state.nSlots}
      updateForces(model)
      showScrewWindow(screwRoots)
      showOpaquePads(model)
      // The actual body stays part of the digital twin; only its display is filtered.
      for(const child of model.children)if(child.isMesh&&child!==model.grappler?.pads&&child!==model.grappler?.hardware)child.visible=state.showBody
    }
  }
  hooks.afterRender=(width,height)=>{
    if(pending)return
    const C=app.launchSystem.movingObjectClass('virtualAdaptiveNuts')
    state.time=(C.activeObjects.get(0)?.deltaTAt(C.refFrames[0])??(state.time+launch.feederTime))-launch.feederTime
    if(!Number.isFinite(state.time))state.time=0
    chart.resize(width,height)
    app.renderer.setScissorTest(false);app.renderer.setViewport(0,0,width,height)
    chart.render(app.renderer,state.time)
    const point=currentForces
    forceTitle.textContent=`Force on pad: mean magnitude (${4*state.nSlots} pads)`
    for(const [component,row] of Object.entries(forceRows)){
      row.textContent=`${component==='total'?'|F|':`|F${component}|`}: ${(point[component]/1000).toFixed(2)} kN`
      row.dataset.newtons=point[component]
    }
    scaleReadout.textContent=`2 m = ${(peakForce/1000).toFixed(2)} kN (sampled shot peak)`
  }
  Object.assign(view.state,{showRails:state.showRails,showScrews:state.showScrews,span:state.span})
  // Chart is the last folder in the reference UI.
  gui.$children.append(chart.folder.domElement,display.domElement)
  refreshSelection()
  if(!app.initialView?.inspection)fitView()
  return {...view,gui,state,forceChart:chart,parametersChanged,fitView,get componentModels(){return view.componentModels},get launch(){return launch},
    dispose(){app.getInspectionViewState=getInspection;app.getAnimationState=getAnimation;app.setAnimationState=setAnimation;for(const [root,visible] of screwVisibility)root.visible=visible;for(const [mesh,material] of meshMaterials)mesh.material=material;for(const material of [...screwMaterials.values(),...padMaterials.values()])material.dispose();clearForces();chart.dispose();gui.destroy();readout.remove();for(const m of view.componentModels.values())if(m)delete m.userData.grapplerInspection;view.dispose()}}
}
