import * as THREE from 'three'
import { planTubeSuspension, suspensionBranches } from './suspensionTethers.js'
import { StructureLines } from '../scene/structureLines.js'
import { PixelLOD } from '../scene/PixelLOD.js'


let material
export class TubeSuspension {
  constructor({ params, tubeCurve, mainRingCurve, crv, ringToPlanet, parent, tubeRadius, plan }) {
    this.root = new THREE.Group()
    this.root.name = 'tubeSuspensionTethers'
    this.root.userData.highlight = 'massDriverTethers'
    parent.add(this.root)
    const attachmentSpacing=params.launcherSuspensionAttachmentSpacing.value
    const {stations,supported,ringCurves,ringLength}=plan??planTubeSuspension({params,tubeCurve,mainRingCurve,crv,ringToPlanet})
    material ??= StructureLines.createMaterial(0xaaaab5, { referenceDiameter: 2 * params.launcherSuspensionTetherRadius.value, fog: true })
    material.userData.shared = true
    this.stations = stations
    this.ringCurves = ringCurves
    for (const {station,point,ringPosition,ringPoint} of supported) {
      const origin = point.clone().lerp(ringPoint, 0.5)
      const lod = new PixelLOD(1, { extent: point.distanceTo(ringPoint) / 2 + (station.end - station.start) / 2 })
      lod.position.copy(origin)
      lod.name = 'tubeSuspensionStation'
      lod.userData.distance = station.distance
      lod.userData.attachmentCount = station.count
      const build = mergeLevels => {
        const { branches } = suspensionBranches({ tubeCurve, ringCurves, ringLength, ringPosition, station, tubeRadius, mergeLevels, whenToForkVertically: params.whenToForkVertically.value })
        const positions = [], diameters = [], strands = []
        const radius = params.launcherSuspensionTetherRadius.value
        for (const branch of branches) {
          const diameter = 2 * radius * Math.sqrt(branch.fraction)
          for (let i = 1; i < branch.points.length; i++) {
            for (const p of [branch.points[i - 1], branch.points[i]]) {
              positions.push(p.x - origin.x, p.y - origin.y, p.z - origin.z)
              diameters.push(diameter); strands.push(branch.strands)
            }
          }
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
        StructureLines.constantAttributes(geometry, diameters.length, 2 * radius)
        geometry.setAttribute('diameter', new THREE.Float32BufferAttribute(diameters, 1))
        geometry.setAttribute('strands', new THREE.Float32BufferAttribute(strands, 1))
        geometry.computeBoundingSphere()
        const mesh = new THREE.LineSegments(geometry, material)
        mesh.name = 'tubeSuspensionLines'; mesh.renderOrder = 3
        return mesh
      }
      for (let merge = 0; merge <= station.levels; merge++) {
        lod.addLevel(merge === station.levels ? 0 : 0.5 / (attachmentSpacing * 2 ** merge), () => build(merge), { cost: 'expensive' })
      }
      this.root.add(lod)
    }
  }
  dispose() {
    this.root.removeFromParent()
    this.root.traverse(object => object.geometry?.dispose())
  }
}
