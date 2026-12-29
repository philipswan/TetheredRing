import {submergedTrainLoad} from './submergedTrainLoad.js'

// Normal guideway force is specific force, including the gravity/curvature
// terms already solved by rampMotion. Positive acts up on the train and down
// on the tube; negative acts down on the train and adds upward mooring load.
export function submergedRampLoadCheck(route,ramp,params,detachDistance=Infinity) {
  const result={length:0,safe:true,minAcceleration:Infinity,maxAcceleration:-Infinity,
    maximumDownwardTubeLoadPerMeter:0,additionalUpwardMooringLoadPerMeter:0,criticalDistance:null}
  if(!route)return {...result,minAcceleration:0,maxAcceleration:0}
  const samples=route.samples
  for(let i=1;i<samples.length;i++) {
    const a=samples[i-1],b=samples[i]
    if(a.section!=='ramp'||!Number.isFinite(a.terrainElevationMeters)||!Number.isFinite(b.terrainElevationMeters))continue
    const ds=b.distanceMeters-a.distanceMeters
    if(!(ds>0)||a.distanceMeters>=ramp.length)continue
    const at=(key,u)=>a[key]+(b[key]-a[key])*u
    const edge=s=>s.alt-(s.outerRadiusMeters??s.radiusMeters)
    const cuts=[0,Math.min(1,(ramp.length-a.distanceMeters)/ds)]
    for(const [v0,v1] of [[a.terrainElevationMeters,b.terrainElevationMeters],[a.bottomClearanceMeters,b.bottomClearanceMeters],[edge(a),edge(b)]]) {
      if(v0===v1)continue
      const u=-v0/(v1-v0);if(u>0&&u<cuts[1])cuts.push(u)
    }
    cuts.sort((x,y)=>x-y)
    for(let j=1;j<cuts.length;j++) {
      const from=cuts[j-1],to=cuts[j],mid=(from+to)/2
      if(!(at('terrainElevationMeters',mid)<0&&at('bottomClearanceMeters',mid)>0&&edge(a)+(edge(b)-edge(a))*mid<0))continue
      result.length+=ds*(to-from)
      for(let k=0;k<=4;k++) {
        const distance=a.distanceMeters+ds*(from+(to-from)*k/4)
        const acceleration=ramp.atDistance(distance).upward
        const train=submergedTrainLoad(params,'ramp',distance<detachDistance)
        if(acceleration>result.maxAcceleration){result.maxAcceleration=acceleration;result.criticalDistance=distance}
        result.minAcceleration=Math.min(result.minAcceleration,acceleration)
        const u=from+(to-from)*k/4,uplift=Number.isFinite(a.netUpliftPerMeter)&&Number.isFinite(b.netUpliftPerMeter)?at('netUpliftPerMeter',u):0
        result.maximumDownwardTubeLoadPerMeter=Math.max(result.maximumDownwardTubeLoadPerMeter,acceleration*train.massPerMeter-uplift)
        result.additionalUpwardMooringLoadPerMeter=Math.max(result.additionalUpwardMooringLoadPerMeter,-acceleration*train.massPerMeter)
      }
    }
  }
  if(!result.length){result.minAcceleration=0;result.maxAcceleration=0}
  result.safe=result.maximumDownwardTubeLoadPerMeter<=1e-6
  return result
}
