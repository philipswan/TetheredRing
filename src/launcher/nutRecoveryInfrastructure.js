import {createTubeWallGeometry} from './tubeWallGeometry.js'
import { addTubeCoordinates } from './tubeWallLook.js'
import * as THREE from 'three'
import { massDriverRailModel } from './MassDriverRail.js'
import { RampSuperCurve3 } from '../curves/RampSuperCurve3.js'
import { SuperCurvePath } from '../curves/SuperCurvePath.js'
import { separateNutRecovery, recoveryTrackExtension } from './separateNutRecovery.js'
import {rampOutletRadius,createForkTubeGeometry} from './forkTubeGeometry.js'

// Infrastructure gets its own geometry; vehicle, sled and nut motion paths remain
// untouched by the shared tube's average centreline.
export function attachForkTubeProfile(path, fork, eetRadius=fork?.eetRadius??fork?.radius, nominalRadius=fork?.radius??eetRadius) {
  path.tubeFork = fork
  const rampIndex=path.superCurves.findIndex(c=>c.name==='launchRampCurve1')
  const rampEnd=rampIndex<0?0:path.superCurves.slice(0,rampIndex+1).reduce((n,c)=>n+c.getLength(),0)
  path.tubeOutlet=rampIndex<0?null:{start:rampEnd-10*nominalRadius,end:rampEnd}
  path.tubeProfileAt = u => {
    const res = path.findRelevantCurveAt(u)
    if (['elevatedEvacuatedTube', 'coiledElevatedEvacuatedTube'].includes(res.relevantCurve.name)) {
      return {centre: path.getPointAt(u), radius: eetRadius}
    }
    if (res.relevantCurve.name !== 'launchRampCurve1') return null
    const distance = u * path.getLength() - res.relevantCurveStartPosition
    if(!fork)return {centre:path.getPointAt(u),radius:rampOutletRadius(distance,res.relevantCurve.getLength(),nominalRadius,eetRadius)}
    return fork.tubeAt(distance)
  }
}

export function updateNutRecoveryInfrastructure(launcher, params, parent, createEndPretension) {
  if(launcher.recoveryEndPretension){launcher.recoveryEndPretension.dispose();launcher.recoveryEndPretension=null}
  const old = launcher.nutRecoveryInfrastructure
  if (old) {
    old.removeFromParent()
    old.traverse(obj => { obj.geometry?.dispose(); if(obj.material)for(const material of (Array.isArray(obj.material)?obj.material:[obj.material]))if(!material.userData.shared)material.dispose() })
  }
  launcher.nutRecoveryInfrastructure = null
  if (!separateNutRecovery(params) || !launcher.tubeFork) return
  const group = new THREE.Group(), fork = launcher.visualTubeFork??launcher.tubeFork
  group.name = 'separateNutRecoveryInfrastructure'
  group.userData.highlight = 'massDriver'
  const radial = params.launcherVisualRadiusScale?.value ?? 1
  const motionCurve = launcher.launchRampCurve[0]
  const physicalLength = motionCurve.getLength() + recoveryTrackExtension(params,launcher.inlineNutStorage?.capacity??0,true)
  const nut = new RampSuperCurve3({...motionCurve.profile, length: physicalLength}, motionCurve.start, motionCurve.axis)
  nut.name = 'launchRampCurve0'
  group.userData.recoveryLength=physicalLength
  group.userData.brakingStartDistance=launcher.adaptiveNutScrewBrakingStartDistance
  group.userData.compactTunnelRadius=fork.recoveryTunnelRadius
  // Build in local coordinates for stable float precision on a planet.
  const sweep = (curve, from, to, radius, material, name) => {
    const cuts=[from,to,...[fork.end+10*fork.radius,fork.recoveryCouplingStart,fork.recoveryCouplingEnd].filter(s=>Number.isFinite(s)&&s>from&&s<to)]
    for(let s=from+2000;s<to;s+=2000)cuts.push(s)
    cuts.sort((a,b)=>a-b)
    for (let chunk = 0; chunk < cuts.length-1; chunk++) {
      const a=cuts[chunk],b=cuts[chunk+1]
      const origin = curve.getPointAt((a + b) / 2 / curve.getLength())
      const points = Array.from({length: 17}, (_, i) => {const s=a+(b-a)*i/16,u=s/curve.getLength(),c=fork.recoveryCentreOffsetAt?.(s)??0,anchor=fork.recoveryAnchorOffsetAt?.(s)??0;return curve.getPointAt(u).addScaledVector(curve.getNormalAt(u),anchor+(c-anchor)*radial).sub(origin)})
      const local = new THREE.CatmullRomCurve3(points)
      const stations=Array.from({length:17},(_,i)=>{
        const distance=a+(b-a)*i/16,u=distance/curve.getLength(),centreOffset=fork.recoveryCentreOffsetAt?.(distance)??0,anchorOffset=fork.recoveryAnchorOffsetAt?.(distance)??0,centre=curve.getPointAt(u).addScaledVector(curve.getNormalAt(u),centreOffset)
        const bore=fork.recoveryRadiusAt?.(a+(b-a)*i/16)??fork.radius
        const wall=launcher.tubeModelObject.wallSectionAt(centre,bore,0,0,'recovery')
        return {centre,centreOffset,anchorOffset,radius:bore,outerRadius:wall.outerRadius,up:curve.getNormalAt(u),forward:curve.getTangentAt(u),along:i/16}
      })
      const thick=stations.some(s=>s.outerRadius>s.radius)
      const varying=stations.some(s=>Math.abs(s.radius-stations[0].radius)>1e-8)
      const geometry=thick?createTubeWallGeometry(stations,{origin,orientation:new THREE.Quaternion(),scale:radial}):varying?createForkTubeGeometry(stations,{origin,orientation:new THREE.Quaternion(),scale:radial}):new THREE.TubeGeometry(local,16,stations[0].radius*radial,12,false)
      const mesh = new THREE.Mesh(addTubeCoordinates(geometry,b-a),thick?[launcher.tubeModelObject.concreteWallMaterial,launcher.tubeModelObject.concreteWallMaterial,launcher.tubeModelObject.concreteWallRimMaterial]:material)
      mesh.position.copy(origin); mesh.name = name
      mesh.userData.calloutSection = 'ramp'
      group.add(mesh)
    }
  }
  if (params.showMassDriverTube.value) {
    const material = launcher.tubeModelObject.massDriverTubeMaterial1
    sweep(nut, fork.end, nut.getLength(), fork.radius * radial, material, 'adaptiveNutRecoveryTube')
    const radius = fork.radius * radial
    const geometry = new THREE.SphereGeometry(radius, 12, 12, 0, Math.PI * 2, 0, Math.PI / 2)
    // Sphere UVs run around first; the wall shader expects distance along first.
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 1 - uv.getY(i), uv.getX(i))
    const cap = new THREE.Mesh(addTubeCoordinates(geometry, Math.PI * radius), material)
    cap.name = 'adaptiveNutRecoveryTubeEndCap'
    cap.position.copy(nut.getPointAt(1))
    cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nut.getTangentAt(1).normalize())
    cap.userData.calloutSection = 'ramp'
    group.add(cap)
    const endWall=launcher.tubeModelObject.wallSectionAt(nut.getPointAt(1),fork.radius,0,0,'recovery')
    if(endWall.outerRadius>fork.radius) {
      const outerGeometry=new THREE.SphereGeometry(endWall.outerRadius*radial,12,12,0,Math.PI*2,0,Math.PI/2)
      const outerUv=outerGeometry.attributes.uv
      for(let i=0;i<outerUv.count;i++)outerUv.setXY(i,1-outerUv.getY(i),outerUv.getX(i))
      const outer=cap.clone();outer.geometry=addTubeCoordinates(outerGeometry,Math.PI*endWall.outerRadius*radial)
      cap.material=outer.material=launcher.tubeModelObject.concreteWallMaterial
      outer.name='adaptiveNutRecoveryTubeOuterEndCap';group.add(outer)
    }
  }

  if (params.showMassDriverRail.value) {
    const factory = new massDriverRailModel(params)
    factory.massDriverRailSegments = 128
    factory.displayZ = (1 - radial) * params.launchVehicleUpwardsOffset.value + radial * params.launchRailUpwardsOffset.value
    // These materials belong to this group, unlike the main factory's materials.
    factory.massDriverRailMaterials.forEach(m => { m.userData.shared = false })
    const path = new SuperCurvePath()
    if (launcher.queueInfrastructure) path.add(launcher.queueInfrastructure.curve)
    for (const curve of launcher.polyCurveForrf1.superCurves.slice(0, -1)) path.add(curve)
    path.add(nut); path.updateArcLengths()
    for (let i = 0; i < factory.massDriverRailSegments; i++) {
      const mesh = factory.createModel(path, i), u = (i + 0.5) / factory.massDriverRailSegments
      mesh.position.copy(path.getPointAt(u)); mesh.quaternion.copy(path.getQuaternionAt(u))
      mesh.name = 'adaptiveNutLowerRail'; group.add(mesh)
    }
  }
  parent.add(group)
  if(params.showMassDriverTube.value&&launcher.planetSpec.hasOcean)
    launcher.recoveryEndPretension=createEndPretension?.({launcher,group,nut,fork,radial})??null
  launcher.nutRecoveryInfrastructure = group
}
