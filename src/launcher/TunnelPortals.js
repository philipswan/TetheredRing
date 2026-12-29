import {ecefToGeodetic} from '../physics/geodesy.js'
import {sampleTubeProfile} from './dm20Moorings.js'
import * as THREE from 'three'

export const TUNNEL_PORTAL_LENGTH_SCALE=1.25

// Locate first contact with the seabed, using the engineering tube envelope.
export function underwaterTunnelTransition(route,{exit=false,from=0,to=Infinity}={}) {
  const samples=route?.samples??[]
  for(let i=1;i<samples.length;i++){
    const a=samples[i-1],b=samples[i],x=a.bottomClearanceMeters,y=b.bottomClearanceMeters
    if(!Number.isFinite(x)||!Number.isFinite(y)||a.distanceMeters===b.distanceMeters)continue
    if(exit?!(x<0&&y>=0):!(x>=0&&y<0))continue
    const t=x/(x-y),distance=a.distanceMeters+(b.distanceMeters-a.distanceMeters)*t
    const altitude=a.alt+(b.alt-a.alt)*t,terrain=a.terrainElevationMeters+(b.terrainElevationMeters-a.terrainElevationMeters)*t
    if(distance<from||distance>to||!(terrain<0&&altitude<0))continue
    const radius=a.outerRadiusMeters+(b.outerRadiusMeters-a.outerRadiusMeters)*t
    return {distance,altitude,terrain,radius,position:a.positionMeters.map((v,j)=>v+(b.positionMeters[j]-v)*t),
      forward:b.positionMeters.map((v,j)=>v-a.positionMeters[j])}
  }
  return null
}

export function createTunnelPortalGeometry(radius,{width=20,height=40,length=100,tubeOuterRadius=radius-.25,roofClearance=1}={}) {
  const shape=new THREE.Shape()
  const top=tubeOuterRadius+roofClearance,bottom=top-height
  shape.moveTo(-width/2,bottom);shape.lineTo(width/2,bottom);shape.lineTo(width/2,top);shape.lineTo(-width/2,top);shape.closePath()
  const opening=new THREE.Path();opening.absarc(0,0,radius,0,Math.PI*2,true);shape.holes.push(opening)
  return new THREE.ExtrudeGeometry(shape,{depth:length,steps:1,bevelEnabled:false,curveSegments:32})
}

export function portalMooringDistance(plan,transitionDistance,exit=false) {
  const distances=(plan?.stations??[]).filter(s=>s.attachments.length===1).map(s=>s.attachments[0].distance)
    .filter(d=>exit?d>=transitionDistance:d<=transitionDistance)
  return distances.length?(exit?Math.min(...distances):Math.max(...distances)):transitionDistance
}

export async function fitTunnelPortalLength(coverAtLength,maxLength=3200) {
  let lo=100,hi=100,cover=await coverAtLength(hi)
  if(!Number.isFinite(cover))return {length:hi,cover:null,buried:false}
  if(cover>=0)return {length:hi,cover,buried:true}
  while(hi<maxLength&&cover<0){lo=hi;hi=Math.min(maxLength,hi*2);cover=await coverAtLength(hi);if(!Number.isFinite(cover))return {length:hi,cover:null,buried:false}}
  if(cover<0)return {length:hi,cover,buried:false}
  while(hi-lo>1){const mid=(lo+hi)/2,c=await coverAtLength(mid);if(!Number.isFinite(c))return {length:hi,cover:null,buried:false};if(c>=0)hi=mid;else lo=mid}
  const length=Math.ceil(hi),finalCover=await coverAtLength(length);return {length,cover:finalCover,buried:Number.isFinite(finalCover)&&finalCover>=0}
}

// Use the same path, fixed attachment grid, terrain sampler and planner as
// the visible moorings. Interpolated engineering stations can end too early.
async function visiblePortalMooringDistance(launcher,contact,main) {
  const path=launcher.refFrames.find(r=>r.name==='stagedLaunchTubeRefFrame')?.curve??launcher.polyCurveForrf3
  const index=path?.superCurves.indexOf(main)
  if(index===undefined||index<0)return null
  const offset=path.superCurves.slice(0,index).reduce((sum,c)=>sum+c.getLength(),0),model=launcher.tubeModelObject
  const spacing=model.mooringSpacing,centre=offset+contact.distance
  const from=Math.max(0,centre-2*spacing),to=Math.min(path.getLength(),centre+2*spacing)
  const radius=model.radius*model.exagerateNonElevatedTubeFactor*model.visualRadiusScale
  let planned
  for(let pass=0;pass<6;pass++){
    const missing=new Map()
    const sample=(lat,lon)=>{const value=model.sampleTerrainHeight?.(lat,lon);if(!value)missing.set(lat+','+lon,[lat,lon]);return value??null}
    planned=model.planMooringsForSpan(path,from,to,radius,sample)
    if(planned.complete)break
    await Promise.all([...missing.values()].map(([lat,lon])=>launcher.fixedTerrainHeight(lat,lon)))
  }
  const distances=planned.legs.filter(([, ,attachments,layout])=>attachments.length===1&&layout.attachmentDistances?.length===1)
    .map(([, , ,layout])=>layout.attachmentDistances[0]-offset)
  return distances.length?{distance:Math.max(...distances),complete:planned.complete}:null
}

export async function updateUnderwaterTunnelPortals(launcher,params,parent) {
  launcher.underwaterTunnelPortals?.removeFromParent()
  launcher.underwaterTunnelPortals?.traverse(o=>{o.geometry?.dispose();o.material?.dispose()})
  const root=new THREE.Group();root.name='underwaterTunnelPortals';root.userData.highlight='massDriver'
  root.visible=params.showMassDriverTube.value;parent.add(root);launcher.underwaterTunnelPortals=root
  if(!launcher.planetSpec.hasOcean||!launcher.terrainProfiles)return
  const profiles=launcher.terrainProfiles,main=launcher.launchRampCurve[1],fork=launcher.tubeFork
  const launch=profiles.routes.find(r=>r.name==='vehicle'),recovery=profiles.routes.find(r=>r.name==='adaptive-nut')
  const entrance=underwaterTunnelTransition(launch,{to:main.getLength()})
  const accelerationEntrance=entrance?null:underwaterTunnelTransition(profiles.accelerationRoute)
  const exit=underwaterTunnelTransition(recovery,{exit:true,from:fork?.end??0})
  for(const [name,contact,curve,isExit,route,plan] of [
    ['launchTunnelEntrance',entrance??accelerationEntrance,entrance?main:null,false,entrance?launch:profiles.accelerationRoute,entrance?profiles.moorings.ramp:profiles.moorings.massDriver],
    ['recoveryTunnelExit',exit,launcher.inlineNutStorage?.curve??launcher.launchRampCurve[0],true,recovery,profiles.moorings.recovery]]) {
    if(!contact)continue
    const visibleStation=!isExit&&curve===main?await visiblePortalMooringDistance(launcher,contact,main):null
    if(launcher.underwaterTunnelPortals!==root)return
    const distance=visibleStation?.distance??portalMooringDistance(plan,contact.distance,isExit),sample=sampleTubeProfile(route,distance)
    const transition={...contact,distance,radius:sample.outerRadius,position:sample.position.toArray()}
    let position=new THREE.Vector3(...transition.position),forward=new THREE.Vector3(...transition.forward).normalize()
    let up=position.clone().normalize(),centreOffset=0
    if(curve){
      const u=transition.distance/curve.getLength();position=curve.getPointAt(u);forward=curve.getTangentAt(u).normalize();up=curve.getNormalAt(u).normalize()
      if(isExit)centreOffset=fork?.recoveryCentreOffsetAt?.(transition.distance)??0
      else if(fork){position=fork.tubeAt(transition.distance).centre;centreOffset=fork.rampCentreOffsetAt?.(transition.distance)??0}
      if(isExit)position.addScaledVector(up,centreOffset)
    }
    const bore=isExit?(fork?.recoveryRadiusAt?.(distance)??launcher.tubeModelObject.radius):(fork&&curve===main?fork.tubeAt(distance).radius:launcher.tubeModelObject.radius)
    transition.radius=launcher.tubeModelObject.wallSectionAt(position,bore,0,0,isExit?'recovery':'ramp',!!fork&&distance<fork.end).outerRadius
    const scale=params.launcherVisualRadiusScale?.value??1
    if(isExit)forward.negate() // The block extends into the mountain at either end.
    const right=new THREE.Vector3().crossVectors(up,forward).normalize();up.crossVectors(forward,right).normalize()
    // Verify the whole back face, including both top corners, against the
    // engineering terrain. Keep the front at its mooring station; if necessary
    // lengthen the buried body rather than moving the entrance inland again.
    const coverAtLength=async length=>{
      const covers=await Promise.all([-10,0,10].flatMap(x=>[transition.radius+1,transition.radius+1-40].map(async y=>{
        const point=position.clone().addScaledVector(forward,length).addScaledVector(right,x).addScaledVector(up,y)
        const geo=ecefToGeodetic(point.x,point.y,point.z,launcher.planetSpec.ellipsoid)
        let terrain=launcher.tubeModelObject.sampleTerrainHeight?.(geo.lat,geo.lon)
        if(!terrain){await launcher.fixedTerrainHeight(geo.lat,geo.lon);terrain=launcher.tubeModelObject.sampleTerrainHeight?.(geo.lat,geo.lon)}
        return Number.isFinite(terrain?.heightMeters)?terrain.heightMeters-geo.alt:null
      })))
      return covers.every(Number.isFinite)?Math.min(...covers):null
    }
    const fitted=await fitTunnelPortalLength(coverAtLength)
    if(launcher.underwaterTunnelPortals!==root)return
    if(!fitted.buried)console.warn(`${name}: could not verify a fully buried rear face.`)
    const portalLength=fitted.length*TUNNEL_PORTAL_LENGTH_SCALE,rearCover=await coverAtLength(portalLength)
    if(launcher.underwaterTunnelPortals!==root)return
    if(curve)position.addScaledVector(up,(centreOffset-params.launchVehicleUpwardsOffset.value)*(scale-1))
    const material=new THREE.MeshStandardMaterial({color:0x989b96,roughness:.95})
    const mesh=new THREE.Mesh(createTunnelPortalGeometry(transition.radius+.25,{tubeOuterRadius:transition.radius,length:portalLength}),material)
    mesh.name=name;mesh.position.copy(position);mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right,up,forward));mesh.scale.set(scale,scale,1)
    mesh.userData={...mesh.userData,section:isExit?'recovery':'ramp',curveName:curve?.name??'massDriver2Curve',distance:transition.distance,stationBasis:visibleStation?'rendered-mooring-grid':'engineering-plan',stationTerrainComplete:visibleStation?.complete??true,terrainTransitionDistance:contact.distance,width:20,height:40,length:portalLength,terrainFitLength:fitted.length,lengthScale:TUNNEL_PORTAL_LENGTH_SCALE,rearFaceBuried:Number.isFinite(rearCover)&&rearCover>=0,rearFaceMinimumCover:rearCover,openingRadius:transition.radius+.25,tubeOuterRadius:transition.radius,roofClearance:1,costEstimated:false}
    root.add(mesh)
  }
  // Exclude the face station from drawing only. Reference planning deliberately
  // retains it, so subsequent terrain updates cannot walk the portal upstream.
  launcher.tubeModelObject.setPortalMooringStations(root.children.map(mesh=>({curveName:mesh.userData.curveName,distance:mesh.userData.distance})))
}
