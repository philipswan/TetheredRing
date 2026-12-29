import {trestleSite} from './trestleSite.js'
import {reinforcedConcreteSection} from './submergedTubeWall.js'
import {aboveGradeTruss} from './aboveGradeTruss.js'
import {submergedTrainLoad} from './submergedTrainLoad.js'

// Compatibility entry point; the support is now a braced steel truss, not a pier.
export function tubeSpanSupport({height,loadPerMeter,spacing,costPerKg,width=10}) {
  const truss=aboveGradeTruss({height,loadPerMeter,spacing,width})
  return {...truss,cost:truss.mass*costPerKg}
}

export function terrainConstructionEstimate(profile,{from=0,to=Infinity,massPerMeter,radius,tunnelRate,params,hasOcean=true,sectionName='ramp',rampMotion=null,terrainSampler=null,ellipsoid=null}) {
  const result={tunnelLength:0,supportedLength:0,aboveGradeLength:0,underwaterLength:0,unknownLength:0,tunnelCost:0,supportCost:0,supportMass:0,submergedSupportMass:0,submergedSupportCost:0,aboveGradeSupportMass:0,aboveGradeSupportCost:0,trusses:[]}
  if(!profile)return null
  const samples=profile.samples,p=k=>params[k].value,spacing=p('launcherTubeSupportSpacing'),intervals=[]
  for(let i=1;i<samples.length;i++) {
    const a=samples[i-1],b=samples[i],lo=Math.max(from,a.distanceMeters),hi=Math.min(to,b.distanceMeters)
    if(hi<=lo)continue
    if(!Number.isFinite(a.terrainElevationMeters)||!Number.isFinite(b.terrainElevationMeters)){result.unknownLength+=hi-lo;continue}
    const at=(key,s)=>a[key]+(b[key]-a[key])*(s-a.distanceMeters)/(b.distanceMeters-a.distanceMeters)
    const cuts=[lo,hi]
    for(const [key,target] of [['bottomClearanceMeters',0],['alt',radius],['terrainElevationMeters',0]]) {
      if(a[key]===b[key])continue
      const crossing=a.distanceMeters+(target-a[key])/(b[key]-a[key])*(b.distanceMeters-a.distanceMeters)
      if(crossing>lo&&crossing<hi)cuts.push(crossing)
    }
    cuts.sort((a,b)=>a-b)
    for(let j=1;j<cuts.length;j++) {
      const start=cuts[j-1],end=cuts[j],middle=(start+end)/2,length=end-start
      if(at('bottomClearanceMeters',middle)<0) {
        result.tunnelLength+=length;result.tunnelCost+=length*(typeof tunnelRate==='function'?tunnelRate(middle,Number.isFinite(a.radiusMeters)?at('radiusMeters',middle):radius):tunnelRate)
      } else {
        result.supportedLength+=length
        const submerged=hasOcean&&at('terrainElevationMeters',middle)<0&&at('alt',middle)<radius
        if(submerged)result.underwaterLength+=length
        else result.aboveGradeLength+=length
        if(!submerged||sectionName==='ramp') {
          if(intervals.length&&intervals.at(-1).submerged===submerged&&Math.abs(intervals.at(-1).end-start)<1e-6)intervals.at(-1).end=end
          else intervals.push({start,end,submerged})
        }
      }
    }
  }
  const sampleAt=distance=>{
    let lo=0,hi=samples.length-1
    while(hi-lo>1){const mid=(lo+hi)>>1;if(samples[mid].distanceMeters<=distance)lo=mid;else hi=mid}
    const a=samples[lo],b=samples[hi],t=(distance-a.distanceMeters)/(b.distanceMeters-a.distanceMeters)
    const lerp=key=>a[key]+(b[key]-a[key])*t
    const position=a.positionMeters?.map((v,i)=>v+(b.positionMeters[i]-v)*t)
    const forward=a.positionMeters?.map((v,i)=>b.positionMeters[i]-v)
    const frame=profile.supportFrameAt?.(distance)
    return {height:Math.max(0,lerp('bottomClearanceMeters')),position:frame?.position??position,forward:frame?.forward??forward,exactFrame:!!frame,terrain:lerp('terrainElevationMeters'),
      radius:Number.isFinite(a.radiusMeters)?lerp('radiusMeters'):radius,outerRadius:Number.isFinite(a.outerRadiusMeters)?lerp('outerRadiusMeters'):radius,altitude:lerp('alt'),baseOuterRadius:Number.isFinite(a.baseOuterRadiusMeters)?lerp('baseOuterRadiusMeters'):radius,netUplift:Number.isFinite(a.netUpliftPerMeter)&&Number.isFinite(b.netUpliftPerMeter)?lerp('netUpliftPerMeter'):null,sharedTrain:a.sharedTrain??false}
  }
  for(const interval of intervals) {
    const count=Math.max(1,Math.ceil((interval.end-interval.start)/spacing)),span=(interval.end-interval.start)/count
    for(let i=0;i<count;i++) {
      const distance=interval.start+(i+.5)*span,at=sampleAt(distance)
      const train=submergedTrainLoad(params,sectionName,at.sharedTrain)
      const normalAcceleration=sectionName==='ramp'?(rampMotion?Math.max(...[0,.25,.5,.75,1].map(t=>rampMotion.atDistance(interval.start+(i+t)*span).upward)):p('launchVehicleRampUpwardAcceleration')):0
      // Tube buoyancy offsets the train's downward guideway reaction.
      // Only the remaining downward force requires a compression trestle.
      const uplift=interval.submerged?(at.netUplift??reinforcedConcreteSection(params,{radius:at.radius,baseOuterRadius:at.baseOuterRadius,
        altitude:at.altitude,installedMassPerMeter:massPerMeter,sectionName,sharedTrain:at.sharedTrain}).netUpliftPerMeter):0
      const verticalLoad=interval.submerged?train.massPerMeter*Math.max(0,normalAcceleration)-uplift:massPerMeter*9.81+train.massPerMeter*(9.81+normalAcceleration)
      if(interval.submerged&&verticalLoad<=0)continue
      let site=trestleSite(at,params,ellipsoid,terrainSampler),truss
      for(let pass=0;pass<2;pass++){
      truss=aboveGradeTruss({height:site?.height??at.height,loadPerMeter:verticalLoad,spacing:span,width:site?.sizingWidth??Math.max(2*at.radius,at.height*p('launcherTrussWidthHeightRatio')),topWidth:2*at.outerRadius,
        foundationWidth:site?.baseWidth??null,minimumBaseWidth:site?.baseWidth??at.height*p('launcherTrussWidthHeightRatio'),deckSlope:site?.deckSlope??0,footOffsets:site?.footOffsets??[],
        density:p('launcherMassDriverRailMaterialDensity'),yieldStress:p('launcherTrussSteelYieldStrength'),elasticModulus:p('launcherTrussSteelElasticModulus'),
        safety:p('launcherTrussEngineeringFactor'),wallFraction:p('launcherTrussMemberWallFraction'),minDiameter:p('launcherTrussMinimumMemberDiameter')})
      if(pass===0&&site)site=trestleSite(at,params,ellipsoid,terrainSampler,truss.diameter/2)
      }
      if(!truss.members.length)continue
      truss.site=site
      truss.terrainElevation=at.terrain;truss.netUpliftPerMeter=uplift;truss.peakVerticalLoadPerMeter=verticalLoad;truss.tubeOuterRadius=at.outerRadius;truss.distance=distance;truss.position=at.position;truss.forward=at.forward;truss.span=span
      truss.submerged=interval.submerged;truss.materialCost=truss.mass*p('launcherMassDriverRailMaterialCost')
      truss.constructionFactor=interval.submerged?5:1;truss.cost=truss.materialCost*truss.constructionFactor
      const prefix=interval.submerged?'submerged':'aboveGrade'
      result[prefix+'SupportMass']+=truss.mass;result[prefix+'SupportCost']+=truss.cost
      result.supportMass+=truss.mass;result.supportCost+=truss.cost;result.trusses.push(truss)
    }
  }
  return result
}
