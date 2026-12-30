import {BRACKET_SITES,BRACKET_DESTINATIONS} from '../presets/bracketEngineeringConfiguration.js'
import * as THREE from 'three'
import {PixelLOD} from '../scene/PixelLOD.js'
import GUI from 'three/addons/libs/lil-gui.module.min.js'
import {launcherLandmarks} from '../camera/launcherLandmarks.js'
import {closestCurveDistance,fitEngineeringDepthRange} from '../camera/curveEngineeringCamera.js'
import {TRACKED_OBJECTS} from '../camera/TrackedObjects.js'

// An inspection camera into App's existing digital twin. Position scrubs its
// actual shot clock; component geometry and animation remain owned by App.
export async function startBracketEngineeringView(app,{title='Bracket engineering',showScrews=false,showTubes=true,showBrackets=true,span=20,sideView=false,pinTargetToCurve=true,hooks={}}={}) {
  let ready;do{ready=app.launchSystem.terrainReady;await ready}while(app.launchSystem.terrainReady!==ready)
  app.gui.gui.hide();app.viewStatus?.setVisible(true);app.sidebar.setCollapsed(false)
  app.viewStatus.element.style.zIndex='1003';app.viewStatus.element.style.maxWidth='calc(50vw - 16px)'
  app.shots.pause();app.shots.setViewMode('free');app.camera.stopTracking()
  const previousModelInspection=app.launchSystem.modelInspection
  const originalTracking={trackingMode:app.store.get('trackingMode'),trackingFollow:app.store.get('trackingFollow')}
  app.store.set('trackingMode',1);app.store.set('trackingFollow',1);app.store.derive();app.camera.updateTrackingParameters()
  const previousSidebarStyle=app.sidebar.root.style.cssText
  const bracketView=app.presetId==='bracketEngineering'
  const camera=app.camera3d,gui=new GUI({title,width:bracketView?360:app.container.clientWidth/2})
  gui.domElement.style.width=bracketView?'min(360px, 40vw)':'50vw';gui.domElement.style.right='0'
  gui.domElement.style.setProperty('--name-width','150px');gui.domElement.style.setProperty('--number-input-min-width',bracketView?'60px':'100px')
  const initial=hooks.initialPosition??app.launchSystem.launchSimTime('virtualAdaptiveNuts',0,app.launchSystem.timeWithinFeederRail+app.launchSystem.timeWithinMassDriver1+.05)??0
  const timeLimit=()=>Math.ceil(Math.max(300,...['virtualLaunchVehicles','virtualLaunchSleds','virtualAdaptiveNuts'].flatMap(name=>app.launchSystem.launchStages(name).map(s=>app.launchSystem.launchSimTime(name,0,s.deltaT))).filter(t=>Number.isFinite(t)&&t<1e6)))
  const limit=timeLimit()
  const state={site:app.store.get('bracketEngineeringSite'),targetDestination:app.store.get('bracketEngineeringDestination'),component:'adaptiveNut',position:initial,startPosition:0,endPosition:limit,distanceBetween:initial/limit,range:25,span,
    exaggeration:app.store.get('visualExaggerationX'),architecture:app.store.get('launcherArchitecture'),showTubes,showScrews,showRails:true,destination:''}
  const loadedConfiguration=()=>({site:app.store.get('bracketEngineeringSite'),targetDestination:app.store.get('bracketEngineeringDestination')})
  const inspectionState=()=>({...state,...loadedConfiguration(),position:app.clock.time})
  const inspectionType=app.presetId
  const savedInspection=app.initialView?.inspection
  if(savedInspection?.type===inspectionType){Object.assign(state,savedInspection.state,loadedConfiguration());camera.zoom=savedInspection.zoom??1}
  const previousInspectionState=app.getInspectionViewState
  app.getInspectionViewState=()=>({type:inspectionType,state:inspectionState(),zoom:camera.zoom})
  let flight=null,frame,needsFrame=true,lastSignature='',stats={},cameraInitialized=!!(savedInspection&&app.initialView?.camera),targetCache=null,orbitTween=null,startingOrbit=null
  gui.add(state,'showTubes').name('Show tubes').onChange(()=>{needsFrame=true})
  gui.add(state,'showScrews').name('Show screws').onChange(()=>{needsFrame=true})
  gui.add(state,'showRails').name('Show rails').onChange(()=>{needsFrame=true})
  if(app.presetId==='bracketEngineering')gui.add(state,'site',BRACKET_SITES).name('Site')
  if(app.presetId==='bracketEngineering')gui.add(state,'targetDestination',BRACKET_DESTINATIONS).name('Target destination')
  const loadConfiguration=()=>{
    const url=new URL(window.location.href);url.search='';url.searchParams.set('preset',app.presetId);url.searchParams.set('site',state.site);url.searchParams.set('destination',state.targetDestination);window.location.assign(url)
  }
  if(app.presetId==='bracketEngineering')gui.add({loadConfiguration},'loadConfiguration').name('Load configuration')
  const originalControls=new Map()
  for(const controller of Object.values(app.camera.controllers)){
    const c=controller.controls;originalControls.set(c,{rotateSpeed:c.rotateSpeed,zoomSpeed:c.zoomSpeed,panSpeed:c.panSpeed,enableDamping:c.enableDamping,dampingFactor:c.dampingFactor})
    c.rotateSpeed*=.2;if(typeof c.zoomSpeed==='number')c.zoomSpeed*=.5;if(typeof c.panSpeed==='number')c.panSpeed*=.5
    if(typeof c.dampingFactor==='number'){c.enableDamping=true;c.dampingFactor=.15}
  }
  const orbitBasis=f=>new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(f.forward,new THREE.Vector3(),f.upward))
  const className=()=>TRACKED_OBJECTS[state.component].className
  const trackedFrame=(dt=0)=>{
    const time=app.clock.time+dt,key=[hooks.cacheKey?.()??'',state.component,time,app.launchSystem.versionNumber,app.launchSystem.movingObjectClass(className())?.versionNumber].join('|')
    if(targetCache?.key===key)return targetCache.frame
    const f=app.launchSystem.movingObjectFrameAt(className(),0,time)
    if(!f)return null
    const curve=f.curve
    const point=curve?.getLength()>0?curve.getPointAt(closestCurveDistance(curve,f.position)/curve.getLength()):f.position.clone()
    app.planetCoordSys.updateWorldMatrix(true,false)
    const frame={componentPoint:app.planetCoordSys.localToWorld(f.position.clone()),point:app.planetCoordSys.localToWorld(point.clone()),localPoint:point,curve,forward:f.forward.clone().transformDirection(app.planetCoordSys.matrixWorld),upward:f.upward.clone().transformDirection(app.planetCoordSys.matrixWorld)}
    hooks.adjustTrackedFrame?.(frame,time)
    targetCache={key,frame};return frame
  }
  const followComponent=({resetOrientation=false}={})=>{
    targetCache=null
    const f=trackedFrame();if(!f)return
    const controls=app.camera.controls
    let offset=cameraInitialized?camera.position.clone().sub(controls.target):(hooks.initialCameraOffset?.(f)??(sideView?new THREE.Vector3().crossVectors(f.forward,f.upward):f.forward.clone()).multiplyScalar(300))
    let up=cameraInitialized?camera.up.clone():f.upward.clone()
    if(resetOrientation&&startingOrbit){
      const q=orbitBasis(f).multiply(startingOrbit)
      offset=new THREE.Vector3(0,0,offset.length()).applyQuaternion(q)
      up=new THREE.Vector3(0,1,0).applyQuaternion(q)
      app.shots.setViewMode('free')
    }
    controls.stopMotion?.()
    // Adopt the pose in the controller as well as the camera. Otherwise the
    // previous tracking rig can restore its old orientation on the next frame.
    app.camera.stopTracking()
    app.camera.setState({position:f.point.clone().add(offset).toArray(),target:f.point.toArray(),
      up:up.toArray(),orbitUp:up.toArray(),fov:camera.fov})
    cameraInitialized=true;orbitTween=null
    if(!startingOrbit)startingOrbit=orbitBasis(f).invert().multiply(camera.quaternion).normalize()
    app.camera.follow({type:'shotAnchor',frame:'world',getPosition:dt=>trackedFrame(dt)?.componentPoint??null,getFrame:dt=>{const f=trackedFrame(dt);return f&&{forward:f.forward,upward:f.upward}}},{aim:false})
    app.shots.following={type:state.component,launchIndex:0,orient:'follow'}
    lastSignature='';needsFrame=true
  }
  const resetOrbit=()=>{
    const f=trackedFrame();if(!f||!startingOrbit)return
    app.shots.setViewMode('free');app.camera.controls.stopMotion?.()
    orbitTween={start:performance.now(),from:orbitBasis(f).invert().multiply(camera.quaternion).normalize(),distance:camera.position.distanceTo(app.camera.controls.target)}
    lastSignature='';needsFrame=true
  }
  gui.add({resetOrbit},'resetOrbit').name('Reset orbit orientation')
  const syncWindow=(changed='blend')=>{
    const max=timeLimit();state.startPosition=Math.round(Math.max(0,Math.min(max,state.startPosition)));state.endPosition=Math.round(Math.max(0,Math.min(max,state.endPosition)))
    if(changed==='start'&&state.startPosition>state.endPosition)state.endPosition=state.startPosition
    if(state.endPosition<state.startPosition)state.startPosition=state.endPosition
    if(changed!=='blend'){state.position=Math.max(state.startPosition,Math.min(state.endPosition,state.position));state.distanceBetween=state.endPosition===state.startPosition?0:(state.position-state.startPosition)/(state.endPosition-state.startPosition)}
    state.distanceBetween=Math.max(0,Math.min(1,state.distanceBetween));state.position=state.startPosition+(state.endPosition-state.startPosition)*state.distanceBetween
    positionControl.min(0).max(max).step(1);startControl.max(max);endControl.max(max)
    app.shots.jumpToSimTime(state.position);lastSignature=''
  }
  gui.add(state,'component',{'Launch vehicle':'launchVehicle','Launch sled':'launchSled','Adaptive nut':'adaptiveNut'}).name('Track component').listen().onChange(()=>followComponent({resetOrientation:true}))
  const startControl=gui.add(state,'startPosition',0,limit,1).name('Start Position (s)').decimals(0).listen().onChange(()=>{flight=null;syncWindow('start')})
  const positionControl=gui.add(state,'position',0,limit,1).name('Position (s)').decimals(0).listen().onChange(()=>{flight=null;syncWindow('position')})
  const endControl=gui.add(state,'endPosition',0,limit,1).name('End Position (s)').decimals(0).listen().onChange(()=>{flight=null;syncWindow('end')})
  gui.add(state,'distanceBetween',0,1,.001).name('Distance Between').decimals(3).listen().onChange(()=>{flight=null;syncWindow()})
  gui.add(state,'span',2,2000,.1).name('Orthographic height (m)')
  gui.add(state,'range',25,1000,25).name('Bracket visibility radius (m)')
  const configure=async values=>{
    Object.assign(state,values);app.store.set('visualExaggerationX',state.exaggeration);app.store.set('launcherArchitecture',state.architecture);app.store.derive();app.applyAllParameters()
    let r;do{r=app.launchSystem.terrainReady;await r}while(app.launchSystem.terrainReady!==r)
    targetCache=null;syncWindow('position');followComponent();gui.controllersRecursive().forEach(c=>c.updateDisplay())
  }
  gui.add(state,'exaggeration',[1,5,10,50,100]).name('Visual exaggeration').onChange(()=>configure({}))
  gui.add(state,'architecture',{'Shared rail':0,'Overhead sled':1}).onChange(()=>configure({}))
  const goTo=id=>{
    const landmark=launcherLandmarks(app).find(p=>p.id===id);if(!landmark)return false
    const point=app.planetCoordSys.worldToLocal(landmark.point.clone()),end=timeLimit()
    // Project onto the actual component's trajectory as a function of time.
    const t=closestCurveDistance({getLength:()=>end,getPointAt:u=>app.launchSystem.movingObjectFrameAt(className(),0,u*end).position},point)
    app.shots.pause();app.shots.setViewMode('free');state.startPosition=Math.min(state.startPosition,Math.floor(t));state.endPosition=Math.max(state.endPosition,Math.ceil(t))
    flight={start:performance.now(),from:app.clock.time,to:t};return true
  }
  gui.add(state,'destination',Object.fromEntries([['Choose a location...',''],...launcherLandmarks(app).map(p=>[p.label,p.id])])).name('Go To...').onChange(id=>{goTo(id);state.destination=''})
  const note=document.createElement('div');note.style.cssText='position:fixed;left:20px;bottom:20px;width:calc(50vw - 40px);color:#d7e3ee;font:14px sans-serif;pointer-events:none';app.container.append(note)
  const originalLayers=new Map()
  // Pooled screw LODs discard their old meshes on reassignment. Do not retain
  // every discarded segment (and its vertex buffers) until the viewer closes.
  const forgetSegment=({target})=>{
    target.removeEventListener('removed',forgetSegment)
    originalLayers.delete(target)
    hooks.segmentRemoved?.(target)
  }
  const inspectLayer=(o,enabled=true)=>{
    if(!originalLayers.has(o)){
      originalLayers.set(o,o.layers.mask)
      if(o.isMesh&&o.parent?.parent?.screwSegment)o.addEventListener('removed',forgetSegment)
    }
    if(enabled)o.layers.enable(1);else o.layers.disable(1)
  }
  camera.layers.set(1)
  // Clip only production infrastructure materials to the local inspection
  // window. Whole long rail/tube meshes used to remain visible past the radius.
  // The train itself stays intact, and the grappler inspector keeps its own view.
  const clippingPlanes=Array.from({length:6},()=>new THREE.Plane())
  const originalClipping=new Map(),previousLocalClipping=app.renderer.localClippingEnabled
  if(bracketView)app.renderer.localClippingEnabled=true
  const clipInfrastructure=o=>{
    if(!bracketView||!o.material)return
    for(const material of (Array.isArray(o.material)?o.material:[o.material])){
      if(!originalClipping.has(material)){
        originalClipping.set(material,{clippingPlanes:material.clippingPlanes,clipIntersection:material.clipIntersection})
        material.clippingPlanes=clippingPlanes;material.clipIntersection=false;material.needsUpdate=true
      }
    }
  }
  const stepTwin=app.step.bind(app),renderTwin=app.render.bind(app),getTwinAnimation=app.getAnimationState.bind(app),setTwinAnimation=app.setAnimationState.bind(app)
  app.getAnimationState=()=>({...getTwinAnimation(),bracketEngineering:inspectionState()})
  app.setAnimationState=animation=>{setTwinAnimation(animation);if(animation?.bracketEngineering){Object.assign(state,animation.bracketEngineering,loadedConfiguration());followComponent()}}
  const draw=({step=true,render=true,force=false,dt=0,prepared=false}={})=>{
    // Keep the same bounds when playback or the shot playhead changes time.
    const boundedTime=Math.max(state.startPosition,Math.min(state.endPosition,app.clock.time))
    if(boundedTime!==app.clock.time){app.shots.jumpToSimTime(boundedTime);app.shots.pause()}
    state.position=boundedTime;state.distanceBetween=state.endPosition===state.startPosition?0:Math.max(0,Math.min(1,(state.position-state.startPosition)/(state.endPosition-state.startPosition)))
    // App.setRenderSize already accounts for letterboxing and recording resolution.
    const {width,height}=app.overlays
    const viewWidth=app.shots.recordingSize?width:(hooks.viewWidth?.(width)??(bracketView?width:width/2))
    const controls=app.camera.controls,signature=[state.component,state.position,state.range,state.span,state.exaggeration,state.architecture,state.showTubes,state.showRails,state.showScrews,width,height,...camera.position.toArray(),...controls.target.toArray(),camera.zoom].join('|')
    if(!force&&signature===lastSignature&&!needsFrame&&!orbitTween)return
    if(app.shots.drivesCamera){app.shots.beforeStep();state.span=2000*Math.tan(camera.fov*Math.PI/360)}
    else {app.camera.update(state.position,0,0);camera.fov=360/Math.PI*Math.atan(state.span/2000)}
    camera.aspect=viewWidth/height
    camera.top=state.span/2;camera.bottom=-state.span/2;camera.left=-state.span*viewWidth/height/2;camera.right=-camera.left;camera.updateProjectionMatrix()
    const f=trackedFrame()
    if(f)app.launchSystem.modelInspection={position:hooks.inspectionPosition?.()??f.localPoint,radius:hooks.inspectionRange?.(state.range)??state.range}
    if(step)stepTwin(dt)
    if(f&&orbitTween){
      const t=Math.min(1,(performance.now()-orbitTween.start)/1200),ease=t*t*(3-2*t)
      const q=orbitBasis(f).multiply(orbitTween.from.clone().slerp(startingOrbit,ease))
      const position=f.point.clone().add(new THREE.Vector3(0,0,orbitTween.distance).applyQuaternion(q)),up=new THREE.Vector3(0,1,0).applyQuaternion(q)
      app.camera.controls.stopMotion?.();app.camera.setState({position:position.toArray(),target:f.point.toArray(),up:up.toArray(),orbitUp:up.toArray(),fov:camera.fov})
      app.camera.update(state.position,0,0)
      if(t===1)orbitTween=null
    }
    // Keep the orbit target on the rail without translating the component-relative camera.
    if(f&&pinTargetToCurve){controls.target.copy(f.point);camera.lookAt(bracketView?f.componentPoint:f.point)}
    if(camera.isOrthographicCamera&&f){
      const p=app.d
      const trainLength=Math.max(p.adaptiveNutBodyLength.value,p.launchSledBodyLength.value,
        (p.launchVehicleBodyLength.value+p.launchVehicleNoseconeLength.value)*p.launchVehicleScaleFactor.value)
        *p.launchSystemForwardScaleFactor.value*p.launcherVisualLengthScale.value
      const trainRadius=Math.max(p.adaptiveNutWidth.value,p.adaptiveNutHeight.value,p.elevatedEvacuatedTubeInnerRadius.value)
        *Math.max(p.launchSystemRightwardScaleFactor.value,p.launchSystemUpwardScaleFactor.value)*p.launcherVisualRadiusScale.value
      const viewRadius=Math.hypot(camera.right-camera.left,camera.top-camera.bottom)/(2*camera.zoom)
      fitEngineeringDepthRange(camera,f.componentPoint,2*Math.max(state.range*Math.sqrt(3),trainLength,trainRadius,viewRadius))
    }
    // The inspection radius surrounds the component being reviewed, not the
    // camera, which can be hundreds of metres along the track from it.
    const point=f?.localPoint??app.planetCoordSys.worldToLocal(controls.target.clone()),brackets=app.launchSystem.bracketInfrastructure
    if(bracketView&&f){
      const axes=[new THREE.Vector3().crossVectors(f.forward,f.upward).normalize(),f.upward,f.forward]
      axes.forEach((axis,i)=>{for(const sign of [-1,1]){
        const plane=clippingPlanes[2*i+(sign===1?1:0)]
        plane.normal.copy(axis).multiplyScalar(sign);plane.constant=state.range-plane.normal.dot(f.point)
      }})
    }
    if(showBrackets){brackets.setInspectionRange(point,state.range);brackets.root.traverse(o=>inspectLayer(o))}
    for(const name of ['virtualLaunchVehicles','virtualLaunchSleds','virtualAdaptiveNuts'])for(const object of app.launchSystem.movingObjectClass(name)?.activeObjects?.values()??[])object.model?.traverse(inspectLayer)
    // Show the existing digital twin infrastructure, including thick concrete
    // walls, the fork/recovery branch and the elevated tube's own LOD geometry.
    const infrastructureRoots=[],screwRoots=[]
    for(const [name,enabled] of [['virtualMassDriverTubes',state.showTubes],['virtualMassDriverRails',state.showRails],['virtualMassDriverScrews',state.showScrews]]) {
      const Class=app.launchSystem.objectClasses.find(c=>c.className===name)
      // launcherAnimate has already released every model outside the visible zones.
      for(const ref of Class?.refFrames??[])for(let z=0;z<ref.wedges.length;z++){
        if(!ref.visibleZones?.[z])continue
        for(const {model} of ref.wedges[z][name]??[]){
          if(!model)continue
          if(name==='virtualMassDriverScrews')screwRoots.push(model)
          if(enabled)infrastructureRoots.push(model)
          else model.traverse(o=>inspectLayer(o,false))
        }
      }
    }
    app.launchSystem.nutRecoveryInfrastructure?.traverse(o=>{
      if(o.name.startsWith('adaptiveNutRecoveryTube')){inspectLayer(o,state.showTubes);if(state.showTubes)clipInfrastructure(o)}
      if(o.name==='adaptiveNutLowerRail'){inspectLayer(o,state.showRails);if(state.showRails)clipInfrastructure(o)}
    })
    app.scene.traverse(o=>{if(o.isLight)inspectLayer(o)})
    hooks.beforeRender?.(screwRoots)
    for(const root of infrastructureRoots)root.traverse(o=>{inspectLayer(o);clipInfrastructure(o)})
    if(!render)return
    app.renderer.setViewport(0,0,viewWidth,height);app.renderer.setScissor(0,0,viewWidth,height);app.renderer.setScissorTest(true);renderTwin({prepared})
    hooks.afterRender?.(width,height)
    needsFrame=PixelLOD._shown.some(lod=>{const wanted=lod.pixelLevels.findIndex(level=>lod.onScreenPixels>=level.minPixels);return wanted>=0&&lod.currentPixelLevel!==wanted})
    // LOD factories can attach meshes during rendering, after the layer pass above.
    // Give those actual production meshes the inspection layer and draw once more.
    for(const root of infrastructureRoots)root.traverse(o=>{clipInfrastructure(o);if(!originalLayers.has(o)){inspectLayer(o);needsFrame=true}})
    const nut=app.launchSystem.movingObjectClass('virtualAdaptiveNuts')?.activeObjects?.get(0)?.model;if(nut?.grappler&&nut.grappler.keys.length===0)needsFrame=true
    stats={component:state.component,time:app.clock.time,target:f?.localPoint.toArray(),curve:f?.curve?.name,range:state.range}
    note.textContent=`${TRACKED_OBJECTS[state.component].label} | simulation time ${app.clock.time.toFixed(3)} s | brackets within ${state.range} m`;lastSignature=signature
  }
  app.step=dt=>draw({render:false,force:true,dt});app.render=options=>draw({step:false,force:true,prepared:options?.prepared??false})
  const wheel=e=>{if(!bracketView&&e.clientX>=app.container.clientWidth/2)return;e.preventDefault();orbitTween=null;state.span=Math.max(1,Math.min(5000,state.span*Math.exp(e.deltaY*.00035)));camera.zoom=1}
  const cancelOrbit=e=>{if(bracketView||e.clientX<app.container.clientWidth/2)orbitTween=null}
  app.renderer.domElement.addEventListener('pointerdown',cancelOrbit)
  app.renderer.domElement.addEventListener('wheel',wheel,{passive:false})
  const tick=now=>{
    if(!app.shots.busy){app.viewStatus.setVisible(true);app.shots.tick(now);if(hooks.layoutSidebar)hooks.layoutSidebar();else if(bracketView)app.sidebar.root.style.cssText='left:8px;right:auto;top:8px;bottom:auto;width:min(360px, 40vw);max-width:none;max-height:calc(100vh - 64px)';else app.sidebar.root.style.cssText=`left:50vw;top:${(hooks.sidebarTop?.()??gui.domElement.offsetHeight)+8}px;width:calc(50vw - 8px);max-width:none;bottom:${Math.max(8,app.viewStatus.element.offsetHeight+36)}px`
      if(flight){const t=Math.min(1,(now-flight.start)/5000);app.shots.jumpToSimTime(flight.from+(flight.to-flight.from)*t*t*(3-2*t));if(t===1)flight=null}
      draw()}
    frame=requestAnimationFrame(tick)
  }
  syncWindow('position');followComponent();frame=requestAnimationFrame(tick)
  return {state,gui,camera,scene:app.scene,shots:app.shots,store:app.store,goTo,draw,invalidate:()=>{needsFrame=true},configure,syncWindow,followComponent,resetOrbit,get orbitResetActive(){return !!orbitTween},get startingOrbitQuaternion(){return startingOrbit.clone()},get stats(){return stats},get tracked(){return trackedFrame()},
    get componentModels(){return new Map(['virtualLaunchVehicles','virtualLaunchSleds','virtualAdaptiveNuts'].map(name=>[name,app.launchSystem.movingObjectClass(name)?.activeObjects?.get(0)?.model]))},
    dispose(){cancelAnimationFrame(frame);originalClipping.forEach((saved,material)=>{Object.assign(material,saved);material.needsUpdate=true});app.renderer.localClippingEnabled=previousLocalClipping;app.sidebar.root.style.cssText=previousSidebarStyle;app.launchSystem.modelInspection=previousModelInspection;for(const [key,value] of Object.entries(originalTracking))app.store.set(key,value);app.store.derive();app.camera.updateTrackingParameters();app.getInspectionViewState=previousInspectionState;originalControls.forEach((saved,c)=>Object.assign(c,saved));app.renderer.domElement.removeEventListener('pointerdown',cancelOrbit);app.step=stepTwin;app.render=renderTwin;app.getAnimationState=getTwinAnimation;app.setAnimationState=setTwinAnimation;app.camera.stopTracking();app.camera.updateClippingPlanes();app.launchSystem.bracketInfrastructure.setInspectionRange(null);originalLayers.forEach((mask,o)=>{o.removeEventListener('removed',forgetSegment);o.layers.mask=mask});camera.layers.set(0);app.renderer.setScissorTest(false);app.renderer.setViewport(0,0,app.container.clientWidth,app.container.clientHeight);gui.destroy();note.remove();app.renderer.domElement.removeEventListener('wheel',wheel)}}
}
