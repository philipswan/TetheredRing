import {Vector3} from 'three'
import {ecefToGeodetic,geodeticToECEF} from '../physics/geodesy.js'
import {mooringAnchor,MOORING_ANCHOR_LENGTH} from './mooringAnchor.js'

// Physical site frame shared by steel inventory and rendering. Foundation
// dimensions reuse the anchor visual baseline; foundation costs remain unsized.
export function trestleSite(at,params,ellipsoid,terrainSampler,beamRadius=0) {
  if(!ellipsoid||!at.position||!at.forward)return null
  const vector=p=>new Vector3(p.x,p.y,p.z)
  const tube=new Vector3(...at.position),geo=ecefToGeodetic(tube.x,tube.y,tube.z,ellipsoid)
  if(!at.exactFrame)tube.copy(vector(geodeticToECEF(geo.lat,geo.lon,at.altitude,ellipsoid)))
  const phi=geo.lat*Math.PI/180,lambda=geo.lon*Math.PI/180
  const up=new Vector3(Math.cos(phi)*Math.sin(lambda),Math.sin(phi),Math.cos(phi)*Math.cos(lambda))
  const axis=new Vector3(...at.forward).normalize(),forward=axis.clone().addScaledVector(up,-axis.dot(up)).normalize()
  const right=new Vector3().crossVectors(up,forward).normalize(),normal=up.clone().addScaledVector(axis,-up.dot(axis)).normalize()
  const deck=tube.clone().addScaledVector(normal,-at.outerRadius-beamRadius),deckGeo=ecefToGeodetic(deck.x,deck.y,deck.z,ellipsoid)
  let terrain=terrainSampler?.(deckGeo.lat,deckGeo.lon)?.heightMeters??at.terrain,known=true
  const ground=vector(geodeticToECEF(deckGeo.lat,deckGeo.lon,terrain,ellipsoid)),width=2*at.outerRadius
  const referenceHeight=at.height??at.altitude-at.terrain-at.outerRadius
  const sizingWidth=Math.max(2*(at.radius??at.outerRadius),referenceHeight*params.launcherTrussWidthHeightRatio.value)
  const footprint=sizingWidth+Math.max(0,referenceHeight)/6
  let height=deckGeo.alt-terrain,head=0,baseWidth=footprint,sites=[]
  for(let pass=0;pass<2;pass++){
    baseWidth=footprint
    sites=[]
    for(const x of [-baseWidth/2,0,baseWidth/2])for(const z of [-baseWidth/2,0,baseWidth/2]){
      const point=ground.clone().addScaledVector(right,x).addScaledVector(forward,z),g=ecefToGeodetic(point.x,point.y,point.z,ellipsoid)
      const value=terrainSampler?.(g.lat,g.lon)?.heightMeters
      if(!Number.isFinite(value))known=false
      sites.push({x,z,geo:g,terrain:Number.isFinite(value)?value:at.terrain})
    }
    terrain=Math.max(...sites.map(s=>s.terrain));head=Math.min(MOORING_ANCHOR_LENGTH*.2,Math.max(0,(deckGeo.alt-terrain)/4));height=deckGeo.alt-terrain-head
  }
  const origin=vector(geodeticToECEF(deckGeo.lat,deckGeo.lon,terrain+head,ellipsoid))
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]]
  const foundations=corners.map(([x,z])=>sites.find(s=>s.x*x>0&&s.z*z>0)).map(s=>{
    const base=vector(geodeticToECEF(s.geo.lat,s.geo.lon,s.terrain,ellipsoid))
    const reference=mooringAnchor(base,base.clone().addScaledVector(up,1000),1)
    const bottom=vector(geodeticToECEF(s.geo.lat,s.geo.lon,s.terrain-MOORING_ANCHOR_LENGTH*.8,ellipsoid))
    const top=origin.clone().addScaledVector(right,s.x).addScaledVector(forward,s.z).addScaledVector(up,s.terrain-terrain)
    return {bottom,top,radius:reference.radius,terrain:s.terrain,ground:base,steelFootOffset:s.terrain-terrain}
  })
  return {origin,up,forward,right,normal,height,baseWidth,width,sizingWidth,foundations,footOffsets:foundations.map(f=>f.steelFootOffset),terrainKnown:known,
    deckSlope:axis.dot(up)/Math.max(.01,axis.dot(forward)),terrainElevation:terrain,head}
}
