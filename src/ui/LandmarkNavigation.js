import {launcherLandmarks} from '../camera/launcherLandmarks.js'
import {createLandmarkFlight} from '../camera/landmarkFlight.js'

// Navigation is a GUI action, not a saved engineering parameter. Keep its
// integration separate from parameter derivation and launcher construction.
export function installLandmarkNavigation(app,folder) {
  const choice={destination:''}
  let animation=null,restore=null
  const cancel=()=>{
    if(animation!==null)cancelAnimationFrame(animation)
    animation=null
    restore?.();restore=null
  }
  const goTo=id=>{
    cancel()
    const destination=launcherLandmarks(app).find(p=>p.id===id)
    if(!destination)return false
    app.shots?.setViewMode('free')
    app.camera.stopTracking()
    app.camera.controls.stopMotion?.()
    const camera=app.camera.active??app.camera,launcher=app.launchSystem
    const enabled=camera.controls.enabled,autoRotate=camera.controls.autoRotate
    camera.controls.enabled=false;camera.controls.autoRotate=false
    const poseAt=createLandmarkFlight(camera.getState(),destination,{planetRadius:app.planetRadius})
    const started=performance.now()
    restore=()=>{camera.controls.enabled=enabled;camera.controls.autoRotate=autoRotate;camera.controls.stopMotion?.()}
    const tick=now=>{
      if(app.launchSystem!==launcher||(app.camera.active??app.camera)!==camera){cancel();return}
      const t=Math.min(1,(now-started)/5000)
      camera.setState(poseAt(t))
      if(t>=1){cancel();return}
      animation=requestAnimationFrame(tick)
    }
    animation=requestAnimationFrame(tick)
    return true
  }
  const options=()=>Object.fromEntries([['Choose a location...',''],...launcherLandmarks(app).map(p=>[p.label,p.id])])
  const changed=id=>{
    if(id)goTo(id)
    choice.destination='';control.updateDisplay()
  }
  let available=options()
  let control=folder.add(choice,'destination',available).name('Go To...').onChange(changed)
  const refresh=()=>{
    const next=options()
    if(JSON.stringify(next)===JSON.stringify(available))return
    available=next
    control=control.options(next).onChange(changed)
  }
  folder.domElement.addEventListener('pointerenter',refresh)
  folder.domElement.addEventListener('focusin',refresh)
  const canvas=app.renderer.domElement
  canvas.addEventListener('pointerdown',cancel)
  canvas.addEventListener('wheel',cancel,{passive:true})
  const escape=event=>{if(event.key==='Escape')cancel()}
  window.addEventListener('keydown',escape)
  return {
    goTo,cancel,
    get control(){return control},
    dispose(){
      cancel()
      control.destroy()
      folder.domElement.removeEventListener('pointerenter',refresh)
      folder.domElement.removeEventListener('focusin',refresh)
      canvas.removeEventListener('pointerdown',cancel)
      canvas.removeEventListener('wheel',cancel)
      window.removeEventListener('keydown',escape)
    },
  }
}
