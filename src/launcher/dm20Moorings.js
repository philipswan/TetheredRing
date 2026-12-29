import {anchorCost} from './anchorCost.js'
import {mooringAnchor} from './mooringAnchor.js'
import {mooringSpan} from './mooringLayout.js'
import {Vector3} from 'three'
import {submergedTubeArea} from './tubeBuoyancy.js'
export {submergedCircleArea,submergedTubeArea} from './tubeBuoyancy.js'
import {reinforcedConcreteSection} from './submergedTubeWall.js'
import {mooringBranches} from './catenary.js'
import {geodeticToECEF,ecefToGeodetic} from '../physics/geodesy.js'

// Marlow D12+ DM20 datasheet (2023): 20 mm, 0.24 kg/m, minimum
// SPLICED breaking load 322 kN, fibre relative density 0.97.
// https://shop.marlowropes.com/content/files/datasheets/defence/d12%2B%20dm20%20datasheet%202023.pdf
// Strength is referenced to fibre area; packing converts that to nominal rope diameter.
export const DM20={density:970,strength:322000/(.24/970),packing:(.24/970)/(Math.PI*.02**2/4)}
export const WATER_DENSITY=1025
const G=9.81

export function sampleTubeProfile(route,distance) {
  const samples=route.samples
  let lo=0,hi=samples.length-1
  while(hi-lo>1){const mid=(lo+hi)>>1;if(samples[mid].distanceMeters<=distance)lo=mid;else hi=mid}
  const a=samples[lo],b=samples[hi],span=b.distanceMeters-a.distanceMeters
  const t=span>0?Math.max(0,Math.min(1,(distance-a.distanceMeters)/span)):0
  const lerp=key=>Number.isFinite(a[key])&&Number.isFinite(b[key])?a[key]+(b[key]-a[key])*t:null
  const position=new Vector3().fromArray(a.positionMeters).lerp(new Vector3().fromArray(b.positionMeters),t)
  return {distance,position,altitude:lerp('alt'),terrain:lerp('terrainElevationMeters'),
    outerRadius:lerp('outerRadiusMeters'),baseOuterRadius:lerp('baseOuterRadiusMeters')??lerp('outerRadiusMeters'),radius:lerp('radiusMeters'),separation:lerp('separationMeters')??0,pinch:lerp('pinch')??0,sectionName:a.section??route.sectionName??'massDriver',sharedTrain:a.sharedTrain??false}
}

// Plan the two anchor legs using bathymetry at EACH offset anchor. Only spans
// clear of the seabed and at least partly submerged belong in a mooring fan.
export async function planTubeMoorings(route,params,planetSpec,sampleTerrain,{from=0,to=route.lengthMeters}={}) {
  const stations=[],spacing=params.launcherMassDriverMooringSpacing.value
  const maxLevels=Math.round(params.launcherMassDriverMooringForkLevels.value)
  const spread=params.launcherMassDriverMooringSpread.value
  let unknownLength=0,unusableLength=0
  if(!planetSpec.hasOcean)return {stations,unknownLength,unusableLength}
  const ratio=params.launcherMooringSpanPerCableLength.value
  const cableLengthAt=(distance,count)=>{
    const s=sampleTubeProfile(route,distance),depth=s.altitude-s.outerRadius-s.terrain
    if(s.terrain===null||s.terrain>=0||depth<=.5)return null
    const up=s.position.clone().normalize(),bottom=s.position.clone().addScaledVector(up,-s.outerRadius)
    const base=bottom.clone().addScaledVector(up,-depth),anchor=mooringAnchor(base,bottom,count)
    return Math.hypot(depth*spread,depth-(anchor?.exposedHeight??0))
  }
  let nextWidth=Infinity
  for(let cursor=from;cursor<to;) {
    const {start,end,levels,attachmentDistances,tributaryLengths}=mooringSpan(cursor,to,spacing,maxLevels,ratio,cableLengthAt,nextWidth,route.attachmentGridOffset??0)
    cursor=end;nextWidth=Infinity
    const attachments=[]
    for(let i=0;i<attachmentDistances.length;i++) {
      const s=sampleTubeProfile(route,attachmentDistances[i])
      s.tributaryLength=tributaryLengths[i]
      if(s.altitude>=s.outerRadius)continue
      if(s.terrain===null){unknownLength+=s.tributaryLength;continue}
      if(s.terrain>=0||s.altitude-s.outerRadius<=s.terrain)continue
      attachments.push(s)
    }
    if(!attachments.length)continue
    const mid=sampleTubeProfile(route,attachments.reduce((sum,a)=>sum+a.distance,0)/attachments.length),up=mid.position.clone().normalize()
    if(mid.terrain===null){unknownLength+=attachments.reduce((n,a)=>n+a.tributaryLength,0);continue}
    const forward=sampleTubeProfile(route,end).position.sub(sampleTubeProfile(route,start).position).normalize()
    const side=new Vector3().crossVectors(forward,up).normalize()
    const apex=mid.position.clone().addScaledVector(up,-mid.outerRadius)
    const depth=mid.altitude-mid.outerRadius-mid.terrain
    const anchors=await Promise.all([-1,1].map(async sign=>{
      const lateral=apex.clone().addScaledVector(side,sign*depth*spread)
      const geo=ecefToGeodetic(lateral.x,lateral.y,lateral.z,planetSpec.ellipsoid)
      const terrain=await sampleTerrain(geo.lat,geo.lon)
      if(!Number.isFinite(terrain?.heightMeters))return null
      const p=geodeticToECEF(geo.lat,geo.lon,terrain.heightMeters,planetSpec.ellipsoid)
      const anchor=new Vector3(p.x,p.y,p.z)
      const layout=mooringAnchor(anchor,apex,attachments.length)
      if(!layout)return null
      return {...layout,terrainElevationMeters:terrain.heightMeters,lat:geo.lat,lon:geo.lon}
    }))
    if(anchors.some(a=>!a)){unusableLength+=attachments.reduce((n,a)=>n+a.tributaryLength,0);continue}
    // Offset anchors can be shallower than the seabed directly below the tube.
    // Re-plan a narrower station using the shortest ACTUAL anchor chord.
    const widthLimit=ratio*Math.min(...anchors.map(a=>apex.distanceTo(a.position)))
    if(attachments.length>1&&attachments.at(-1).distance-attachments[0].distance>widthLimit+1e-6){cursor=start;nextWidth=widthLimit;continue}
    stations.push({start,end,levels,up,anchors,attachments})
  }
  return {stations,unknownLength,unusableLength}
}

// Thin adapter to shared MooringCables geometry -> curveForkTree/forkedTether.
// Area and fork-angle correction match ring/tethers.js (makeTetherStrips):
// base area = tension / allowable stress; branch area *= fraction * length/ds.
export function sizeDM20Fan({anchor,attachments,loads,up,material=DM20,safetyFactor=2}) {
  const apex=attachments.reduce((sum,p)=>sum.add(p),new Vector3()).divideScalar(attachments.length)
  const allowableStress=material.strength/safetyFactor
  const effectiveDensity=material.density-WATER_DENSITY
  const branches=mooringBranches.call({shape:2,cableRadius:1,
    constantStress:{allowableStress,effectiveDensity,gravity:G},
    toLocal:(p,target)=>target.copy(p).sub(anchor)},apex,anchor,attachments)
  const base=branches[0].basePath,segments=base.length-1
  const profile=base.constantStress,tubeUplift=loads.reduce((sum,f)=>sum+f,0)
  const rise=apex.clone().sub(anchor).dot(up),c=effectiveDensity===0?Infinity:allowableStress/(effectiveDensity*G)
  const horizontalForce=profile?tubeUplift/Math.tan(profile.theta1):0
  if(profile&&!(horizontalForce>0))throw new Error('Catenary cannot restrain the specified tube uplift.')
  const areaAt=t=>profile?horizontalForce/(allowableStress*Math.cos(profile.theta0+t*profile.span/profile.c)):
    tubeUplift*apex.distanceTo(anchor)/rise/allowableStress*Math.exp((t-1)*rise/c)
  const baseAt=t=>{const x=t*segments,i=Math.min(segments-1,Math.floor(x));return base[i].clone().lerp(base[i+1],x-i)}
  let volume=0,totalLength=0,maxDiameter=0
  const sized=branches.map(branch=>{
    let length=0,area=0,branchVolume=0
    for(let i=1;i<branch.points.length;i++) {
      const a=branch.parameters[i-1],b=branch.parameters[i]
      const ds=baseAt(a).distanceTo(baseAt(b)),segmentLength=branch.points[i-1].distanceTo(branch.points[i])
      const cosine=segmentLength/ds // existing ring fork-angle correction
      const area0=areaAt(a)*branch.fraction*cosine,area1=areaAt(b)*branch.fraction*cosine
      area=Math.max(area,area0,area1);length+=segmentLength
      branchVolume+=(area0+area1)/2*segmentLength
    }
    const diameter=Math.sqrt(4*area/(Math.PI*material.packing))
    volume+=branchVolume;totalLength+=length;maxDiameter=Math.max(maxDiameter,diameter)
    return {parent:branch.parent,from:branch.points[0].clone().add(anchor).toArray(),
      to:branch.points.at(-1).clone().add(anchor).toArray(),points:branch.points.map(p=>p.clone().add(anchor).toArray()),
      length,area,diameter,tension:area*allowableStress,breakingCapacity:area*material.strength}
  })
  return {branches:sized,mass:volume*material.density,totalLength,maxDiameter,
    anchorTension:areaAt(0)*allowableStress,tubeTension:areaAt(1)*allowableStress,lineBuoyancy:volume*(WATER_DENSITY-material.density)*G,tubeUplift}
}

export function estimateDM20Moorings(plan,params,massPerMeter,{material:materialOverride,price:priceOverride,name:materialName,supportedSpans=[]}={}) {
  const carbon=params.launcherMooringMaterial?.value==='carbonFiber'
  const material=materialOverride??(carbon?{density:params.tetherFiberDensityCarbonFiber.value,
    strength:params.tetherFiberTensileStrengthCarbonFiber.value*1e6,packing:1}:
    {density:params.launcherMooringDM20Density.value,strength:params.launcherMooringDM20Strength.value,packing:DM20.packing})
  const price=priceOverride??(carbon?params.tetherFiberCostCarbonFiber.value:params.launcherMooringDM20Price.value)
  const factor=params.launcherMooringEngineeringFactor.value
  const summary={material:materialName??(carbon?'carbonFiber':'dm20'),price,ballastMass:0,unballastedNetUplift:0,mass:0,totalLength:0,maxDiameter:0,maxAnchorTension:0,netUplift:0,grossBuoyancy:0,loadedNetUplift:0,loadedTargetMissedLength:0,
    maxUpliftPerMeter:0,minTrunkDiameter:Infinity,maxTrunkDiameter:0,maxTipDiameter:0,anchorCount:0,anchorCost:0,unknownLength:plan?.unknownLength??0,unusableLength:plan?.unusableLength??0,
    nonBuoyantLength:0,stations:[]}
  for(const station of plan?.stations??[]) {
    const active=station.attachments.filter(a=>!supportedSpans.some(t=>t.submerged&&Math.abs(a.distance-t.distance)<=t.span/2)).map(a=>{
      const airDensity=params.evacuatedTubeInteriorPressure.value/(287.05*params.evacuatedTubeInteriorTemperature.value)
      const mass=massPerMeter(a.distance)+airDensity*Math.PI*a.radius**2
      const wall=reinforcedConcreteSection(params,{radius:a.radius,baseOuterRadius:a.baseOuterRadius??a.outerRadius,
        altitude:a.altitude,installedMassPerMeter:mass,separation:a.separation,pinch:a.pinch,sectionName:a.sectionName??'massDriver',sharedTrain:a.sharedTrain})
      const displaced=submergedTubeArea(wall.outerRadius,a.altitude,a.separation,a.pinch)
      return {...a,outerRadius:wall.outerRadius,buoyancy:WATER_DENSITY*G*displaced,
        unballastedUplift:wall.originalNetUpliftPerMeter,ballastMassPerMeter:wall.massPerMeter,uplift:wall.netUpliftPerMeter,loadedUplift:wall.loadedNetUpliftPerMeter,loadedTargetAchieved:wall.loadedTargetAchieved}
    }).filter(a=>{
      if(a.uplift>0)return true
      summary.nonBuoyantLength+=a.tributaryLength;return false
    })
    if(!active.length)continue
    const attachments=active.map(a=>a.position.clone().addScaledVector(station.up,-a.outerRadius))
    const centre=attachments.reduce((sum,a)=>sum.add(a),new Vector3()).divideScalar(attachments.length)
    const anchors=station.anchors.map(a=>{
      if(!a.base)return a
      const layout=mooringAnchor(a.base,centre,active.length)
      return layout?{...a,...layout}:null
    })
    // A thicker wall can move its underside below a previously sampled anchor
    // on a near-shore slope. Keep that span explicitly unsized, rather than
    // constructing an upside-down tension mooring or assigning it zero cost.
    if(anchors.some(a=>!a||centre.clone().sub(a.position).dot(station.up)<=0)) {
      summary.unusableLength+=active.reduce((sum,a)=>sum+a.tributaryLength,0)
      continue
    }
    const slopes=anchors.map(a=>{
      const delta=centre.clone().sub(a.position),rise=delta.dot(station.up)
      return Math.sqrt(Math.max(0,delta.lengthSq()-rise**2))/rise
    })
    const share=slopes[0]+slopes[1]>0?slopes[1]/(slopes[0]+slopes[1]):.5
    const fans=anchors.map((a,i)=>sizeDM20Fan({anchor:a.position,attachments,
      loads:active.map(a=>a.uplift*a.tributaryLength*(i===0?share:1-share)),
      up:station.up,material,safetyFactor:factor}))
    for(const a of active){if(!a.loadedTargetAchieved)summary.loadedTargetMissedLength+=a.tributaryLength;summary.ballastMass+=a.ballastMassPerMeter*a.tributaryLength;summary.unballastedNetUplift+=a.unballastedUplift*a.tributaryLength;summary.netUplift+=a.uplift*a.tributaryLength;summary.loadedNetUplift+=a.loadedUplift*a.tributaryLength;summary.grossBuoyancy+=a.buoyancy*a.tributaryLength;summary.maxUpliftPerMeter=Math.max(summary.maxUpliftPerMeter,a.uplift)}
    for(const fan of fans){summary.mass+=fan.mass;summary.totalLength+=fan.totalLength;summary.maxDiameter=Math.max(summary.maxDiameter,fan.maxDiameter);summary.maxAnchorTension=Math.max(summary.maxAnchorTension,fan.anchorTension);summary.minTrunkDiameter=Math.min(summary.minTrunkDiameter,fan.branches[0].diameter);summary.maxTrunkDiameter=Math.max(summary.maxTrunkDiameter,fan.branches[0].diameter);const parents=new Set(fan.branches.map(b=>b.parent));for(let i=0;i<fan.branches.length;i++)if(!parents.has(i))summary.maxTipDiameter=Math.max(summary.maxTipDiameter,fan.branches[i].diameter)}
    const anchorEstimates=anchors.map((a,i)=>{
      const fan=fans[i],branch=fan.branches[0]
      // First catenary segment at the seabed end, not the anchor-to-tube chord.
      const points=branch.points,first=new Vector3().fromArray(points[0]),last=new Vector3().fromArray(points.at(-1))
      const atStart=first.distanceToSquared(a.position)<=last.distanceToSquared(a.position)
      const end=atStart?first:last,neighbor=new Vector3().fromArray(atStart?points[1]:points.at(-2))
      const direction=neighbor.sub(end).normalize()
      const up=(a.base??a.position).clone().normalize()
      const angle=Math.asin(Math.min(1,Math.max(0,Math.abs(direction.dot(up)))))
      return anchorCost({type:params.launcherMooringAnchorType?.value??'SEPLA',
        depth:Math.max(0,-(a.terrainElevationMeters??0)),angle,tension:fan.anchorTension,engineeringFactor:factor,
        steelDensity:params.launcherMassDriverRailMaterialDensity.value,
        steelPrice:params.launcherMassDriverRailMaterialCost.value,
        steelYieldStrength:params.launcherSEPLASteelYieldStrength.value,
        seplaSoilStrength:params.launcherSEPLASoilShearStrength.value,
        seplaCorrosionAllowance:params.launcherSEPLACorrosionAllowance.value,
        concreteDensity:params.densityOfConcrete.value,concretePrice:params.costOfConcrete.value,
        frictionCoefficient:params.launcherAnchorFrictionCoefficient?.value??.5,
        pulloutResistance:params.launcherAnchorPulloutResistance?.value??0,
        lateralBearingResistance:params.launcherAnchorLateralBearingResistance?.value??0})
    })
    const stationAnchorCost=anchorEstimates.reduce((sum,a)=>sum+a.cost,0)
    summary.anchorCost+=stationAnchorCost
    summary.anchorCount+=anchors.length;summary.stations.push({start:station.start,end:station.end,anchors,fans,anchorEstimates,anchorCost:stationAnchorCost})
  }
  if(!summary.anchorCount)summary.minTrunkDiameter=0
  summary.cost=summary.mass*price
  return summary
}
