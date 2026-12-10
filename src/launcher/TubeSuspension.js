import * as THREE from 'three'
import { suspensionLayout, suspensionBranches } from './suspensionTethers.js'
import { StructureLines } from '../scene/structureLines.js'
import { PixelLOD } from '../scene/PixelLOD.js'
import { stationaryRingAttachmentCurves } from '../ring/stationaryRingAttachmentCurves.js'


let material
export class TubeSuspension {
  constructor({ params, tubeCurve, mainRingCurve, crv, ringToPlanet, parent, tubeRadius }) {
    this.root = new THREE.Group()
    this.root.name = 'tubeSuspensionTethers'
    this.root.userData.highlight = 'massDriverTethers'
    parent.add(this.root)
    const spacing = params.launcherSuspensionTetherSpacing.value, attachmentSpacing = params.launcherSuspensionAttachmentSpacing.value
    const ringCurves = stationaryRingAttachmentCurves(params, crv, mainRingCurve, ringToPlanet)
    const ringLength = mainRingCurve.getLength(), planetToRing = ringToPlanet.clone().invert()
    // Parameter-to-length lookup on the actual ellipse (rather than assuming a spherical ring).
    const lengths = mainRingCurve.getLengths(8192)
    const positionAt = point => {
      const local = point.clone().applyMatrix4(planetToRing)
      let t = (Math.atan2(local.z, local.x) / (2 * Math.PI) + 1) % 1
      // Find the nearest ring point within the azimuth's neighbourhood.
      let a = t - 0.01, b = t + 0.01
      const distance = q => mainRingCurve.getPoint((q % 1 + 1) % 1).distanceToSquared(local)
      for (let i = 0; i < 28; i++) {
        const x = a + (b - a) / 3, y = b - (b - a) / 3
        if (distance(x) < distance(y)) b = y; else a = x
      }
      t = (((a + b) / 2) % 1 + 1) % 1
      const x = t * 8192, i = Math.min(8191, Math.floor(x))
      return (lengths[i] + (lengths[i + 1] - lengths[i]) * (x - i)) / lengths.at(-1)
    }
    const tubeLength = tubeCurve.getLength()
    const cableLengthAt = distance => {
      const point = tubeCurve.getPointAt(distance / tubeLength)
      return point.distanceTo(ringCurves[0].getPointAt(positionAt(point)))
    }
    // Trunk spacing tracks the local cable length, so the short cables near the ring crowd together
    // (and their narrower fans fork less); launcherSuspensionTetherSpacing caps the longest cables.
    const perLength = params.launcherSuspensionSpacingPerLength.value
    const spacingAt = distance => Math.min(spacing, Math.max(16 * attachmentSpacing, perLength * cableLengthAt(distance)))
    const stations = suspensionLayout(tubeLength, spacingAt, attachmentSpacing)
    material ??= StructureLines.createMaterial(0xaaaab5, { referenceDiameter: 2 * params.launcherSuspensionTetherRadius.value, fog: true })
    material.userData.shared = true
    this.stations = stations
    this.ringCurves = ringCurves
    for (const station of stations) {
      const point = tubeCurve.getPointAt(station.distance / tubeLength), ringPosition = positionAt(point)
      const ringPoint = ringCurves[0].getPointAt(ringPosition)
      // Only suspend a tube that is below the stationary rings (not a deployed/coiled tube above them).
      if (ringPoint.length() <= point.length()) continue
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
