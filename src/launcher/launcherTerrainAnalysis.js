import {applyTubeSectionCosts} from './tubeSectionCosts.js'
import {reinforcedConcreteSection} from './submergedTubeWall.js'
import {planTubeMoorings} from './dm20Moorings.js'
import {ecefToGeodetic} from '../physics/geodesy.js'
import {RampSuperCurve3} from '../curves/RampSuperCurve3.js'
import {recoveryTrackExtension} from './separateNutRecovery.js'

export function terrainClearance(altitude,radius,terrain) {
  if(!Number.isFinite(terrain))return {status:'unknown',centreClearanceMeters:null,bottomClearanceMeters:null}
  const centre=altitude-terrain,bottom=centre-radius
  return {status:centre+radius<0?'underground':bottom<0?'intersects-ground':'above-ground',
    centreClearanceMeters:centre,bottomClearanceMeters:bottom}
}

// Physical tube centreline elevations, with no visual exaggeration or camera LOD.
export async function launcherTerrainProfiles(launcher,params,planetSpec,sampleTerrain) {
  if(!launcher.launchRampCurve?.[1])return null
  const main=launcher.launchRampCurve[1],nut=launcher.launchRampCurve[0],fork=launcher.tubeFork
  const nominal=params.launcherMassDriverTubeInnerRadius.value,eetRadius=params.elevatedEvacuatedTubeInnerRadius.value
  const spacing=params.launcherTerrainSampleSpacing.value
  const origin=main.getPointAt(0).normalize()
  const mainParts=[{curve:main,section:'ramp',radius:s=>fork?.tubeAt(s).radius??nominal}]
  if(launcher.evacuatedTubeCurve)mainParts.push({curve:launcher.evacuatedTubeCurve,section:'eet',radius:()=>eetRadius})
  const routes=[{name:'vehicle',parts:mainParts}]
  const accelerationParts=[launcher.feederRailCurve,launcher.massDriver1Curve,launcher.massDriver2Curve]
    .filter(Boolean).map(curve=>({curve,section:'massDriver',radius:()=>nominal}))
  const queueLength=launcher.queueInfrastructure?.physicalTubeLength??0
  if(queueLength>0&&launcher.feederRailCurve) {
    const feeder=launcher.feederRailCurve
    accelerationParts.unshift({section:'massDriver',radius:()=>nominal,curve:{getLength:()=>queueLength,
      getPointAt:u=>feeder.getPointAt(0).addScaledVector(feeder.getTangentAt(0),-queueLength*(1-u))}})
  }
  if(accelerationParts.length)routes.push({name:'acceleration',parts:accelerationParts})
  if(fork) {
    const length=nut.getLength()+recoveryTrackExtension(params,launcher.inlineNutStorage?.capacity??0)
    routes.push({name:'adaptive-nut',parts:[{curve:new RampSuperCurve3({...nut.profile,length},nut.start,nut.axis),section:'recovery',radius:s=>fork.recoveryRadiusAt?.(s)??nominal}]})
  }
  for(const route of routes) {
    const parts=route.parts
    route.supportFrameAt=distance=>{
      let offset=0
      for(const part of parts){const length=part.curve.getLength();if(distance<=offset+length||part===parts.at(-1)){
        const s=Math.max(0,Math.min(length,distance-offset)),u=s/length
        let position=part.curve.getPointAt(u)
        if(part.section==='ramp'&&fork)position=fork.tubeAt(s).centre
        if(part.section==='recovery')position.addScaledVector(part.curve.getNormalAt(u),fork?.recoveryCentreOffsetAt?.(s)??0)
        const forward=part.curve.getTangentAt?.(u)??part.curve.getPointAt(Math.min(1,u+.0001)).sub(part.curve.getPointAt(Math.max(0,u-.0001))).normalize()
        return {position:position.toArray(),forward:forward.toArray()}
      }offset+=length}
    }
    route.samples=[];let offset=0
    for(const part of route.parts) {
      const length=part.curve.getLength(),count=Math.max(1,Math.ceil(length/spacing)),points=[]
      for(let i=0;i<=count;i++) {
        const distance=length*i/count,sectionProfile=part.section==='ramp'?fork?.tubeAt(distance):null
        const p=sectionProfile?.centre??part.curve.getPointAt(i/count)
        if(part.section==='recovery')p.addScaledVector(part.curve.getNormalAt(i/count),fork?.recoveryCentreOffsetAt?.(distance)??0)
        points.push({distanceMeters:offset+distance,sectionDistanceMeters:distance,section:part.section,sharedTrain:part.section==='ramp'&&!!fork&&distance<fork.end,
          groundDistanceMeters:(route.name==='acceleration'?-1:1)*planetSpec.ellipsoid.a*Math.atan2(p.clone().cross(origin).length(),p.dot(origin)),
          ...ecefToGeodetic(p.x,p.y,p.z,planetSpec.ellipsoid),positionMeters:p.toArray(),separationMeters:sectionProfile?.separation??0,pinch:sectionProfile?.pinch??0,radiusMeters:part.radius(distance),
          baseOuterRadiusMeters:part.radius(distance)+(part.section==='eet'?params.elevatedEvacuatedTubeThickness.value:
            params.launcherMassDriverTubeWallThickness.value+params.launcherMassDriverTubeLinerThickness.value)})
      }
      for(let first=0;first<points.length;first+=24) {
        const batch=await Promise.all(points.slice(first,first+24).map(async point=>{
          const terrain=await sampleTerrain(point.lat,point.lon)
          const h=terrain?.heightMeters
          const mass=(launcher.tubeWallMassPerMeter?.[point.section]??0)+params.evacuatedTubeInteriorPressure.value/(287.05*params.evacuatedTubeInteriorTemperature.value)*Math.PI*point.radiusMeters**2
          const wall=planetSpec.hasOcean&&point.section!=='eet'&&point.alt<0&&Number.isFinite(h)&&h<point.alt-point.baseOuterRadiusMeters?
            reinforcedConcreteSection(params,{radius:point.radiusMeters,baseOuterRadius:point.baseOuterRadiusMeters,
              altitude:point.alt,installedMassPerMeter:mass,separation:point.separationMeters,pinch:point.pinch,sectionName:point.section,sharedTrain:point.sharedTrain}):null
          return {...point,netUpliftPerMeter:wall?.netUpliftPerMeter??0,outerRadiusMeters:wall?.outerRadius??point.baseOuterRadiusMeters,tubeElevationMeters:point.alt,terrainElevationMeters:Number.isFinite(h)?h:null,
            ...terrainClearance(point.alt,wall?.outerRadius??point.baseOuterRadiusMeters,h),
            environment:planetSpec.hasOcean&&Number.isFinite(h)&&h<0&&point.alt+point.radiusMeters<0?'underwater':'land-or-air',
            source:terrain?.source??'missing',sourcePixelSpacingMeters:terrain?.pixelSpacingMeters??null,
            sourceBitDepth:terrain?.sourceBitDepth??null,sourceWidth:terrain?.width??null,sourceHeight:terrain?.height??null,sourceResolution:terrain?.sourceResolution??'missing',
            verticalDatum:terrain?.verticalDatum??'unknown'}
        }))
        route.samples.push(...batch)
      }
      offset+=length
    }
    delete route.parts;route.lengthMeters=offset
  }
  const accelerationRoute=routes.find(r=>r.name==='acceleration')
  for(const route of routes)route.attachmentGridOffset=route.name==='acceleration'?0:accelerationRoute?.lengthMeters??0
  const result={sampleSpacingMeters:spacing,routes:routes.filter(r=>r.name!=='acceleration'),accelerationRoute,moorings:{}}
  if(accelerationRoute)result.moorings.massDriver=await planTubeMoorings(accelerationRoute,params,planetSpec,sampleTerrain)
  result.moorings.ramp=await planTubeMoorings(result.routes[0],params,planetSpec,sampleTerrain,{to:main.getLength()})
  const recovery=result.routes.find(r=>r.name==='adaptive-nut')
  if(recovery)result.moorings.recovery=await planTubeMoorings(recovery,params,planetSpec,sampleTerrain,{from:fork.end})
  return result
}

// Align the two altitudes by common ground distance, rather than by their
// unequal path lengths. The ground trace follows the furthest-reaching tube;
// a shorter tube leaves blank cells after its actual endpoint.
export function terrainProfilesCSV(profiles,{startDistanceMeters=-100000,sampleCount=1024}={}) {
  const rampTube=profiles.routes.find(r=>r.name==='vehicle')
  const recoveryTube=profiles.routes.find(r=>r.name==='adaptive-nut')
  const distance=s=>s.groundDistanceMeters??s.distanceMeters
  const acceleration=profiles.accelerationRoute?.samples.filter(s=>distance(s)<0)??[]
  const launchTube={samples:[...acceleration,...(rampTube?.samples??[])]}
  const end=route=>route?.samples.length?distance(route.samples.at(-1)):0
  const terrainRoute=end(recoveryTube)>end(launchTube)?recoveryTube:launchTube
  const start=Math.max(startDistanceMeters,distance(launchTube.samples[0]))
  const length=end(terrainRoute),count=sampleCount-1 // Include both endpoints.
  const interpolate=(route,s,key)=>{
    if(!route?.samples.length||s<distance(route.samples[0])-1e-6||s>end(route)+1e-6)return ''
    let lo=0,hi=route.samples.length-1
    while(hi-lo>1){const mid=(lo+hi)>>1;if(distance(route.samples[mid])<=s)lo=mid;else hi=mid}
    const a=route.samples[lo],b=route.samples[hi]
    const va=a[key],vb=b[key]
    if(!Number.isFinite(va)||!Number.isFinite(vb))return ''
    const span=distance(b)-distance(a),u=span>0?Math.max(0,Math.min(1,(s-distance(a))/span)):0
    return (va+(vb-va)*u).toFixed(3)
  }
  const rows=['Ground Track Distance (m),Terrain Alt (m),Launch Tube Alt (m),Recovery Tube Alt (m),Launch Tube Cost (USD/m),Recovery Tube Cost (USD/m)']
  for(let i=0;i<=count;i++) {
    const groundTrackDistance=start+(length-start)*i/count
    const terrainAlt=interpolate(groundTrackDistance<0?launchTube:terrainRoute,groundTrackDistance,'terrainElevationMeters')
    const launchTubeAlt=interpolate(launchTube,groundTrackDistance,'tubeElevationMeters')
    const recoveryTubeAlt=interpolate(recoveryTube,groundTrackDistance,'tubeElevationMeters')
    const launchTubeCost=interpolate(launchTube,groundTrackDistance,'sectionCostPerMeter')
    const recoveryTubeCost=interpolate(recoveryTube,groundTrackDistance,'sectionCostPerMeter')
    rows.push([groundTrackDistance.toFixed(3),terrainAlt,launchTubeAlt,recoveryTubeAlt,launchTubeCost,recoveryTubeCost].join(','))
  }
  return rows.join('\n')
}

export async function analyzeLauncherTerrainDisplacement(launcher,params,planetSpec,sampleTerrain) {
  let ready
  do{ready=launcher.terrainReady;await ready}while(launcher.terrainReady!==ready)
  const profiles=launcher.terrainProfiles??await launcherTerrainProfiles(launcher,params,planetSpec,sampleTerrain)
  if(!profiles)return null
  launcher.terrainProfiles=profiles
  launcher.genLauncherSpecs(params,{},planetSpec,{quiet:true,costOnly:true})
  applyTubeSectionCosts(profiles,params,launcher.tubeCostModel)
  console.log(terrainProfilesCSV(profiles))
  return profiles
}
