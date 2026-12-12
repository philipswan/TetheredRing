import { addTubeCoordinates } from './tubeWallLook.js'
import * as THREE from 'three'
import { massDriverRailModel } from './MassDriverRail.js'
import { RampSuperCurve3 } from '../curves/RampSuperCurve3.js'
import { SuperCurvePath } from '../curves/SuperCurvePath.js'
import { separateNutRecovery, recoveryTrackExtension } from './separateNutRecovery.js'

// Infrastructure gets its own geometry; vehicle, sled and nut motion paths remain
// untouched by the shared tube's average centreline.
export function attachForkTubeProfile(path, fork) {
  path.tubeFork = fork
  path.tubeProfileAt = u => {
    const res = path.findRelevantCurveAt(u)
    if (['elevatedEvacuatedTube', 'coiledElevatedEvacuatedTube'].includes(res.relevantCurve.name)) {
      return {centre: path.getPointAt(u), radius: fork.rampRadius}
    }
    if (res.relevantCurve.name !== 'launchRampCurve1') return null
    const distance = u * path.getLength() - res.relevantCurveStartPosition
    return fork.tubeAt(distance)
  }
}

export function updateNutRecoveryInfrastructure(launcher, params, parent) {
  const old = launcher.nutRecoveryInfrastructure
  if (old) {
    old.removeFromParent()
    old.traverse(obj => { obj.geometry?.dispose(); if (obj.material && !obj.material.userData.shared) obj.material.dispose() })
  }
  launcher.nutRecoveryInfrastructure = null
  if (!separateNutRecovery(params) || !launcher.tubeFork) return
  const group = new THREE.Group(), fork = launcher.tubeFork
  group.name = 'separateNutRecoveryInfrastructure'
  group.userData.highlight = 'massDriver'
  const radial = params.launcherVisualRadiusScale?.value ?? 1
  const motionCurve = launcher.launchRampCurve[0]
  const physicalLength = motionCurve.getLength() + recoveryTrackExtension(params,launcher.inlineNutStorage?.capacity??0,true)
  const nut = new RampSuperCurve3({...motionCurve.profile, length: physicalLength}, motionCurve.start, motionCurve.axis)
  nut.name = 'launchRampCurve0' 
  // Build in local coordinates for stable float precision on a planet.
  const sweep = (curve, from, to, radius, material, name) => {
    const chunks = Math.max(1, Math.ceil((to - from) / 2000))
    for (let chunk = 0; chunk < chunks; chunk++) {
      const a = from + (to - from) * chunk / chunks, b = from + (to - from) * (chunk + 1) / chunks
      const origin = curve.getPointAt((a + b) / 2 / curve.getLength())
      const points = Array.from({length: 17}, (_, i) => curve.getPointAt((a + (b - a) * i / 16) / curve.getLength()).sub(origin))
      const local = new THREE.CatmullRomCurve3(points)
      const mesh = new THREE.Mesh(addTubeCoordinates(new THREE.TubeGeometry(local, 16, radius, 12, false), b-a), material)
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
  launcher.nutRecoveryInfrastructure = group
}
