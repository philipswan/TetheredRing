import {Vector3,MathUtils} from 'three'
import {clamp,smootherstep,slerpUnit,zoomPanPath,anyPerpendicular} from './cameraMath.js'

// The same zoom/pan curve used by the smart camera, exposed as poses usable by
// either camera scheme. Duration is wall-clock time, independent of simulation.
export function createLandmarkFlight(start,destination,{planetRadius=6371000}={}) {
  const from=new Vector3().fromArray(start.target),to=destination.point.clone()
  const startPosition=new Vector3().fromArray(start.position)
  const a=startPosition.clone().sub(from),startDistance=Math.max(1,a.length())
  if(a.lengthSq()<1e-12)a.copy(start.up)
  a.normalize()
  const up=to.clone().normalize()
  const forward=destination.forward?.clone()??anyPerpendicular(up)
  forward.addScaledVector(up,-forward.dot(up)).normalize()
  const right=new Vector3().crossVectors(forward,up).normalize()
  // Local placement measured from the supplied Hawaii staging-facility view.
  const offset=right.multiplyScalar(1068.648756).addScaledVector(up,428.538816).addScaledVector(forward,-268.906595)
  const b=offset.clone().normalize()
  const endFov=45,startFov=start.fov??45
  const widthScale=2*Math.tan(MathUtils.degToRad(startFov)/2)
  const endWidthScale=2*Math.tan(MathUtils.degToRad(endFov)/2)
  const endDistance=Math.max(offset.length(),destination.extent/endWidthScale)
  const spherical=from.length()>.5*planetRadius&&to.length()>.5*planetRadius
  const r0=from.length(),r1=to.length()
  const distance=spherical?Math.hypot(Math.acos(clamp(from.clone().normalize().dot(up),-1,1))*(r0+r1)/2,r1-r0):from.distanceTo(to)
  const path=zoomPanPath(startDistance*widthScale,endDistance*endWidthScale,distance)
  return progress=>{
    const t=clamp(progress,0,1)
    if(t===0)return {...start}
    if(t===1)return {position:to.clone().addScaledVector(b,endDistance).toArray(),target:to.toArray(),up:up.toArray(),orbitUp:up.toArray(),fov:endFov}
    const e=smootherstep(t),p=path.at(e*path.S)
    const fraction=distance>1e-8?clamp(p.u/distance,0,1):e
    const focus=spherical?slerpUnit(from.clone().normalize(),up,fraction).multiplyScalar(r0+(r1-r0)*fraction):from.clone().lerp(to,fraction)
    const fov=startFov+(endFov-startFov)*e
    const range=p.w/(2*Math.tan(MathUtils.degToRad(fov)/2)),dir=slerpUnit(a,b,fraction)
    const bump=clamp(range/Math.max(startDistance,endDistance)-1,0,2)
    if(bump&&focus.length()>.5*planetRadius)dir.addScaledVector(focus.clone().normalize(),bump).normalize()
    const position=focus.clone().addScaledVector(dir,range)
    const cameraUp=slerpUnit(new Vector3().fromArray(start.up).normalize(),up,e)
    return {position:position.toArray(),target:focus.toArray(),up:cameraUp.toArray(),orbitUp:cameraUp.toArray(),fov}
  }
}
