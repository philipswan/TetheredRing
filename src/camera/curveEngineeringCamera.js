import {Vector3} from 'three'
import {SuperCurvePath} from '../curves/SuperCurvePath.js'
// Distance is always in physical route metres. No orbit/pan can move the
// engineering camera off its selected supercurve.
export function closestCurveDistance(curve,point) {
  const length=curve.getLength(),count=256
  let best=0,error=Infinity
  for(let i=0;i<=count;i++){const e=curve.getPointAt(i/count).distanceToSquared(point);if(e<error){error=e;best=i/count}}
  let lo=Math.max(0,best-1/count),hi=Math.min(1,best+1/count)
  for(let i=0;i<40;i++){
    const a=lo+(hi-lo)/3,b=hi-(hi-lo)/3
    if(curve.getPointAt(a).distanceToSquared(point)<curve.getPointAt(b).distanceToSquared(point))hi=b;else lo=a
  }
  return (lo+hi)/2*length
}
export function engineeringCurves(launcher) {
  return Object.fromEntries([
    ['Acceleration stage 1',launcher.massDriver1Curve],['Acceleration screws',launcher.massDriver2Curve],
    ['Launch ramp',launcher.launchRampCurve?.[1]],['Nut recovery',launcher.launchRampCurve?.[0]],
    ['Elevated evacuated tube',launcher.evacuatedTubeCurve],['Sled braking',launcher.launchSledBrakingCurve],
    ['Nut stashing',launcher.inlineNutStorage?.curve],['Launch train staging',launcher.queueInfrastructure?.curve],
  ].filter(([,curve])=>curve?.getLength()>0))
}

// Reuse connected production supercurves, so Position is measured continuously
// from the launcher entrance rather than restarting at each subcurve.
export function engineeringRoutes(launcher) {
  const make=tail=>{
    const path=new SuperCurvePath(),segments=[]
    for(const [label,curve] of [
      ['Launch train staging',launcher.queueInfrastructure?.curve],['Feeder rail',launcher.feederRailCurve],
      ['Acceleration stage 1',launcher.massDriver1Curve],['Acceleration screws',launcher.massDriver2Curve],...tail]){
      if(!curve||!(curve.getLength()>0))continue
      const start=segments.at(-1)?.end??0;path.add(curve);path.cacheLengths=null
      segments.push({label,curve,start,end:start+curve.getLength()})
    }
    path.segments=segments
    path.segmentAtDistance=distance=>{
      const segment=segments.find(s=>distance<s.end)??segments.at(-1)
      return {...segment,distance:Math.max(0,Math.min(segment.curve.getLength(),distance-segment.start))}
    }
    return path
  }
  return {
    'Launch path to EET':make([['Launch ramp',launcher.launchRampCurve?.[1]],['Elevated evacuated tube',launcher.evacuatedTubeCurve]]),
    'Nut recovery path':make([['Nut recovery',launcher.inlineNutStorage?.curve??launcher.launchRampCurve?.[0]]]),
  }
}

// Orthographic cameras use linear depth even with the renderer's logarithmic
// depth buffer enabled. Fit the inspection volume, not the whole planet, so
// nearby hull, fin and grappler surfaces retain sub-millimetre depth precision.
export function fitEngineeringDepthRange(camera,focus,radius) {
  const depth=focus.clone().sub(camera.getWorldPosition(new Vector3())).dot(camera.getWorldDirection(new Vector3()))
  camera.near=Math.max(.01,depth-radius)
  camera.far=Math.max(camera.near+1,depth+radius)
  camera.updateProjectionMatrix()
}
