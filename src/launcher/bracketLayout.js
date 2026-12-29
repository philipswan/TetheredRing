import {Vector3} from 'three'
import {quaternionFromFrame} from '../curves/SuperCurve.js'
import {createBracketProfile} from './MassDriverBracket.js'
import {upperRailOffset,recoveryTrackExtension} from './separateNutRecovery.js'
import {rampOutletRadius} from './forkTubeGeometry.js'

class BracketStation {
  constructor(frame,metadata){this.frameSource=frame;Object.assign(this,metadata)}
  get frame(){return this.cachedFrame??=(typeof this.frameSource==='function'?this.frameSource():this.frameSource)}
  get point(){return this.frame.point}
  get orientation(){return this.frame.orientation}
}

export function launcherBracketLayout(params,launcher) {
  const p=key=>params[key].value,separate=!!launcher.tubeFork,stations=[],profiles=new Map()
  const regions=Object.fromEntries(['massDriver','ramp','eet','recovery'].map(k=>[k,{volume:0,mass:0,materialCost:0,count:0}]))
  const spacing=Math.max(.1,p('launcherMassDriverScrewRoughLength')),thickness=p('launcherMassDriverScrewBracketThickness')
  const density=p('launcherMassDriverScrewBracketDensity'),price=p('launcherMassDriverScrewBracketMaterialCost')
  const radius=p('launcherMassDriverTubeInnerRadius'),eetRadius=p('elevatedEvacuatedTubeInnerRadius')
  const lower=p('launchRailUpwardsOffset'),upper=separate?upperRailOffset(params):lower
  const base={arcSegments:16,filletRadius:p('launcherMassDriverBracketFilletRadius'),rib:p('launcherMassDriverBracketRibWidth'),railWidth:p('launcherMassDriverRailWidth'),
    railHeight:p('launcherMassDriverRailHeight'),bearingWeb:p('launcherMassDriverBracketHeight')}
  const rail=(z,kind,side,centreOffset=0,anchorOffset=0)=>({point:[0,z-centreOffset],normal:[0,1],anchor:[p('launchVehicleSidewaysOffset'),p('launchVehicleUpwardsOffset')-anchorOffset],kind,side})
  const bearings=()=>[-1,1].map(sign=>({point:[sign*p('launcherMassDriverScrewSidewaysOffset'),p('launcherMassDriverScrewUpwardsOffset')],radius:p('launcherMassDriverScrewShaftOuterRadius')}))
  const descriptors=new Map()
  const descriptor=(r,rails,screws=false)=>{
    const key=r+'|'+rails.map(rail=>rail.kind+':'+rail.point.join(',')).join('|')+'|'+screws
    if(!descriptors.has(key))descriptors.set(key,{...base,rib:base.rib*r/radius,radius:r,rails,bearings:screws?bearings():[]})
    return descriptors.get(key)
  }
  const descriptorKeys=new WeakMap()
  const roundFrame=(curve,distance)=>{
    const length=curve.getLength(),u=Math.max(0,Math.min(1,distance/length))
    const point=curve.getPointAt(u),forward=curve.getTangentAt(u),up=curve.getNormalAt(u)
    if(distance<0)point.addScaledVector(forward,distance)
    return {point,forward,up,orientation:quaternionFromFrame(forward,up)}
  }
  const shiftedFrame=(frame,centreOffset,anchorOffset)=>{
    frame.point.addScaledVector(frame.up,centreOffset)
    frame.centreOffset=centreOffset;frame.anchorOffset=anchorOffset
    return frame
  }
  const add=(frame,desc,region,phase,coordinate)=>{
    let key=descriptorKeys.get(desc)
    if(!key){key=JSON.stringify(desc);descriptorKeys.set(desc,key)}
    if(!profiles.has(key))profiles.set(key,{key,descriptor:desc,profile:launcher.bracketModelObject?.createShape(params,desc.arcSegments,desc)??createBracketProfile(desc)})
    const volume=profiles.get(key).profile.area*thickness,mass=volume*density
    regions[region].volume+=volume
    regions[region].mass+=mass;regions[region].materialCost+=mass*price;regions[region].count++
    stations.push(new BracketStation(frame,{key:profiles.get(key).key,region,phase,coordinate}))
  }
  const sample=(start,end,callback,{includeEnd=false}={})=>{
    if(!(end>start))return
    const count=Math.max(1,Math.ceil((end-start)/spacing))
    for(let i=0;i<count+(includeEnd?1:0);i++)callback(start+(end-start)*i/count)
  }
  const main=launcher.launchRampCurve[1],nut=launcher.launchRampCurve[0],fork=launcher.tubeFork
  const sharedRails=separate?[rail(upper,'sled',1),rail(lower,'nut',-1)]:[rail(lower,'shared',-1)]
  // Queue, feeder and the first horizontal stage have no screw bearings.
  let cursor=0
  for(const {curve,length} of [
    {curve:launcher.queueInfrastructure?.curve,length:launcher.queueInfrastructure?.physicalTubeLength??0},
    ...[launcher.feederRailCurve,launcher.massDriver1Curve].filter(Boolean).map(curve=>({curve,length:curve.getLength()})),
  ]) {
    if(!curve||!(length>0))continue
    sample(0,length,s=>add(()=>roundFrame(curve,s*curve.getLength()/length),descriptor(radius,sharedRails),'massDriver','railOnly',cursor+s))
    cursor+=length
  }
  const screwPath=launcher.polyCurveForrf0,screwLength=screwPath.getLength(),driveLength=launcher.launcherMassDriver2Length
  const screwEnd=launcher.adaptiveNutScrewRampEndDistance
  const count=Math.max(1,launcher.massDriverScrewSegments),forkScrewDistances=[]
  let lastSharedSupport=separate?fork.start:0
  for(let i=0;i<=count;i++) {
    const s=screwLength*i/count-thickness/2,along=s-driveLength
    if(separate&&along>=fork.start&&along<=fork.end){forkScrewDistances.push(along);continue}
    const region=along<0?'massDriver':separate&&along>fork.end?'recovery':'ramp'
    const centreOffset=region==='recovery'?fork.recoveryCentreOffsetAt?.(along)??0:0
    const anchorOffset=region==='recovery'?fork.recoveryAnchorOffsetAt?.(along)??0:0
    const rails=separate&&along>fork.end?[rail(lower,'nut',-1,centreOffset,anchorOffset)]:sharedRails
    const hasScrews=!separate||along<=launcher.adaptiveNutDetachDistance||along>=(launcher.adaptiveNutScrewBrakingStartDistance??launcher.adaptiveNutDetachDistance)
    const supportRadius=region==='recovery'?fork.recoveryRadiusAt?.(along)??radius:radius
    add(()=>region==='recovery'?shiftedFrame(roundFrame(screwPath,s),centreOffset,anchorOffset):roundFrame(screwPath,s),descriptor(supportRadius,rails,hasScrews),region,
      along>=launcher.adaptiveNutDetachDistance?'braking':'drive',cursor+s)
  }
  if(separate) {
    // The Y's wall rib follows precisely the same pinched capsule section as
    // the tube. Rail faces and screw bores are projected from their real paths.
    const forkStations=new Set(forkScrewDistances)
    if(!forkStations.size)forkStations.add((fork.start+fork.end)/2)
    lastSharedSupport=Math.max(...forkStations)
    for(const s of [...forkStations].sort((a,b)=>a-b)) {
      const section=fork.at(s),forward=fork.at(Math.min(fork.end,s+.1)).centre.sub(fork.at(Math.max(fork.start,s-.1)).centre).normalize()
      const up=section.split.clone().addScaledVector(forward,-section.split.dot(forward)).normalize()
      if(up.lengthSq()<.5)up.copy(main.getNormalAt(s/main.getLength()))
      const right=new Vector3().crossVectors(forward,up).normalize()
      const to2=v=>[v.dot(right),v.dot(up)]
      const mounts=[]
      const track=(curve,point,z,kind,side,contour)=>{
        const normal=curve.getNormalAt(s/curve.getLength()),trackRight=new Vector3().crossVectors(curve.getTangentAt(s/curve.getLength()),normal)
        const axis=curve.getTangentAt(s/curve.getLength()),cosine=forward.dot(axis)
        const intersect=v=>v.clone().addScaledVector(axis,-forward.dot(v)/cosine)
        const centre=point.clone().sub(section.centre),face=intersect(centre.clone().addScaledVector(normal,z))
        const anchor=centre.clone().addScaledVector(normal,p('launchVehicleUpwardsOffset')).addScaledVector(trackRight,p('launchVehicleSidewaysOffset'))
        mounts.push({point:to2(face),normal:to2(intersect(normal)),right:to2(intersect(trackRight)),anchor:to2(intersect(anchor)),kind,side,contour})
        return {centre,normal,trackRight,intersect}
      }
      track(main,section.a,upper,'sled',1,1)
      const lowerTrack=track(nut,section.b,lower,'nut',-1,0)
      const hasScrews=s<=launcher.adaptiveNutDetachDistance||s>=(launcher.adaptiveNutScrewBrakingStartDistance??launcher.adaptiveNutDetachDistance)
      const holes=hasScrews&&forkScrewDistances.includes(s)?[-1,1].map(sign=>({point:to2(lowerTrack.intersect(lowerTrack.centre.clone()
        .addScaledVector(lowerTrack.normal,p('launcherMassDriverScrewUpwardsOffset'))
        .addScaledVector(lowerTrack.trackRight,sign*p('launcherMassDriverScrewSidewaysOffset')))),
        radius:p('launcherMassDriverScrewShaftOuterRadius'),
        right:to2(lowerTrack.intersect(lowerTrack.trackRight)),normal:to2(lowerTrack.intersect(lowerTrack.normal)),contour:0})):[]
      add({point:section.centre,orientation:quaternionFromFrame(forward,up)},
        {...base,arcSegments:64,radius,centres:[[0,-section.separation/2],[0,section.separation/2]],separation:section.separation,pinch:section.pinch,split:s>=fork.end-1e-7,rails:mounts,bearings:holes},
        'ramp','fork',cursor+driveLength+s)
    }
  }
  // Main-ramp and EET sled supports have no nut rail after the split.
  // A shared Y rib already carries both rails. Start each independent support
  // run one interval later, rather than stacking a second rib at the split.
  const mainStart=separate?lastSharedSupport+spacing:screwEnd-thickness/2+spacing
  sample(mainStart,main.getLength(),s=>{
    const r=separate?fork.tubeAt(s).radius:rampOutletRadius(s,main.getLength(),radius,eetRadius)
    const centreOffset=fork?.rampCentreOffsetAt?.(s)??0,anchorOffset=fork?.rampAnchorOffsetAt?.(s)??0
    add(()=>shiftedFrame(roundFrame(main,s),centreOffset,anchorOffset),descriptor(r,[rail(upper,separate?'sled':'shared',separate?1:-1,centreOffset,anchorOffset)]),'ramp','railOnly',cursor+driveLength+s)
  })
  // EET uses an aeronautically engineered shell and lightweight actuator
  // struts, not the transverse steel brackets used by the launch track.
  if(separate) {
    // A time-independent rail extension stores nuts in fixed slots. Its
    // displayed extension can be longer, but its engineering length stays physical.
    const extension=recoveryTrackExtension(params,launcher.inlineNutStorage?.capacity??0)
    const physicalEnd=nut.getLength()+extension
    const displayedExtension=recoveryTrackExtension(params,launcher.inlineNutStorage?.capacity??0,true)
    const curve=launcher.inlineNutStorage?.curve??nut
    const start=Math.max(lastSharedSupport+spacing,screwEnd-thickness/2+spacing)
    sample(start,physicalEnd,s=>{
      const displayed=s>nut.getLength()?nut.getLength()+(s-nut.getLength())*displayedExtension/extension:s
      const makeFrame=()=>{
      const frame=roundFrame(curve,displayed)
      // Direct evaluation also permits the last rail-reference point to lie
      // beyond a shortened display tube rim when the nut scales about the vehicle.
      if(displayed>curve.getLength()) {
        const a=curve.profile.atDistance(displayed)
        frame.point=curve.toWorld(a.px,a.py,a.pz)
      }
      return shiftedFrame(frame,fork.recoveryCentreOffsetAt?.(s)??0,fork.recoveryAnchorOffsetAt?.(s)??0)
      }
      add(makeFrame,descriptor(fork.recoveryRadiusAt?.(s)??radius,[rail(lower,'nut',-1,fork.recoveryCentreOffsetAt?.(s)??0,fork.recoveryAnchorOffsetAt?.(s)??0)]),'recovery','railOnly',cursor+driveLength+s)
    },{includeEnd:true})
  }
  const totals=Object.values(regions).reduce((a,b)=>({volume:a.volume+b.volume,mass:a.mass+b.mass,materialCost:a.materialCost+b.materialCost,count:a.count+b.count}),{volume:0,mass:0,materialCost:0,count:0})
  return {stations,profiles,regions,totals,thickness}
}

export function displayBracketDescriptor(desc,params) {
  const radial=params.launcherVisualRadiusScale?.value??1
  const bearingAnchor=bearing=>(desc.rails.find(rail=>rail.contour===bearing.contour&&rail.side<0)
    ??desc.rails.find(rail=>rail.side<0))?.anchor??[0,0]
  return {...desc,radius:desc.radius*radial,rib:desc.rib*radial,railWidth:desc.railWidth*radial,railHeight:desc.railHeight*radial,
    bearingWeb:desc.bearingWeb*radial,filletRadius:(desc.filletRadius??.05)*radial,
    bearings:desc.bearings.map(bearing=>({...bearing,radius:bearing.radius*radial,
      point:bearing.point.map((v,i)=>{const anchor=bearingAnchor(bearing)[i];return anchor+(v-anchor)*radial})})),
    rails:desc.rails.map(rail=>({...rail,
      point:rail.point.map((v,i)=>rail.anchor[i]+(v-rail.anchor[i])*radial)}))}
}

// Exaggeration enlarges transverse ribs without lengthening the route. Drawing
// every physical rib then makes their projections overlap into a solid sleeve.
// Show representative ribs at proportionally enlarged intervals; engineering
// continues to use every station above, and section endpoints remain visible.
export function bracketDisplayStations(stations,radialScale) {
  const stride=Math.max(1,Math.ceil(radialScale))
  if(stride===1)return stations
  const groups=new Map(),selected=new Set()
  for(const station of stations) {
    const key=station.region+'|'+station.phase
    const group=groups.get(key)??{count:0,last:null}
    if(group.count++%stride===0)selected.add(station)
    group.last=station;groups.set(key,group)
  }
  for(const group of groups.values())selected.add(group.last)
  return stations.filter(station=>selected.has(station))
}
