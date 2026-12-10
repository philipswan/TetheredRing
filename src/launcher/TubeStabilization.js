import * as THREE from 'three'
import { suspensionLayout } from './suspensionTethers.js'
import { stabilizationAnchors, stabilizationBranches } from './stabilizationTethers.js'
import { StructureLines } from '../scene/structureLines.js'
import { PixelLOD } from '../scene/PixelLOD.js'
import { MooringCables } from './MooringCables.js'
import { ecefToGeodetic } from '../physics/geodesy.js'

// Stabilization tethers for the elevated evacuated tube: at each station a tether runs from the
// ground on each side (left and right) up to the tube, resisting sideways loads. Each tether's chord
// climbs at launcherStabilizationTetherSlope above horizontal, and the tether hangs as a catenary
// (like the ring's tethers; see catenaryPoints), forking on its way up to hold the tube at many
// points, like the tube's suspension cables. Station spacing and therefore forking are roughly
// proportional to the local tether length (see suspensionLayout and stabilizationTethers.js).
//
// Anchors sit on the planet's fixed ground data (Planet.sampleFixedGround), which loads as it is
// asked for: a set whose ground had not all loaded re-samples its anchors once more has arrived and
// rebuilds if they moved, piggybacking on the mooring cables' once-a-frame refresh
// (MooringCables.refreshSome: it only needs refresh(), complete, refreshedAt and root).

let material
export class TubeStabilization {
  // getSampler(): the terrain height sampler (latDeg, lonDeg) -> { heightMeters } | null, if any yet.
  constructor({ params, tubeCurve, parent, tubeRadius, ellipsoid, getSampler }) {
    this.root = new THREE.Group()
    this.root.name = 'tubeStabilizationTethers'
    this.root.userData.highlight = 'massDriverTethers'
    parent.add(this.root)
    this.params = params
    this.tubeCurve = tubeCurve
    this.tubeRadius = tubeRadius
    this.ellipsoid = ellipsoid
    this.getSampler = getSampler
    this.signature = null
    // Fainter than the main suspension cables: thinner, and their coverage is measured against the
    // suspension cables' thicker trunks (see structureLine.vert.glsl), so every strand glows less.
    material ??= StructureLines.createMaterial(0x8d8d96, { referenceDiameter: 2 * params.launcherSuspensionTetherRadius.value })
    material.userData.shared = true
    this.refresh()
    MooringCables.sets.add(this)
  }

  // Re-samples the ground and rebuilds the tethers if the anchors moved. Returns true if rebuilt.
  // `complete`: all of the ground it needed had loaded.
  refresh() {
    const params = this.params, tubeCurve = this.tubeCurve, length = tubeCurve.getLength()
    const sample = this.getSampler?.() ?? null
    let complete = !!sample
    const heightAt = (lat, lon) => {
      const height = sample?.(lat, lon)?.heightMeters
      if (height === null || height === undefined) { complete = false; return 0 }
      return height
    }
    const slopeDegrees = params.launcherStabilizationTetherSlope.value
    const sinSlope = Math.sin(slopeDegrees * Math.PI / 180)
    const attachmentSpacing = params.launcherStabilizationAttachmentSpacing.value
    const perLength = params.launcherStabilizationSpacingPerLength.value
    const tetherLengthAt = distance => {
      const point = tubeCurve.getPointAt(distance / length)
      const geo = ecefToGeodetic(point.x, point.y, point.z, this.ellipsoid)
      return Math.max(0, geo.alt - heightAt(geo.lat, geo.lon)) / sinSlope
    }
    const spacingAt = distance => Math.max(16 * attachmentSpacing, perLength * tetherLengthAt(distance))
    const stations = suspensionLayout(length, spacingAt, attachmentSpacing)
    const built = stations.map(station => ({ station,
      ...stabilizationAnchors({ tubeCurve, station, ellipsoid: this.ellipsoid, slopeDegrees, heightAt }) }))
    this.complete = complete
    const signature = built.flatMap(({ legs }) => legs.map(({ anchor }) => `${anchor.x.toFixed(1)},${anchor.y.toFixed(1)},${anchor.z.toFixed(1)}`)).join(';')
    if (signature === this.signature) return false
    this.signature = signature
    this.build(built, attachmentSpacing)
    return true
  }

  build(built, attachmentSpacing) {
    this.clear()
    const params = this.params, radius = params.launcherStabilizationTetherRadius.value
    const shape = params.launcherStabilizationCatenary.value
    for (const { station, up, side, legs } of built) {
      for (const leg of legs) {
        const top = this.tubeCurve.getPointAt(station.distance / this.tubeCurve.getLength())
        const origin = top.clone().lerp(leg.anchor, 0.5)
        const lod = new PixelLOD(1, { extent: top.distanceTo(leg.anchor) / 2 + (station.end - station.start) / 2 })
        lod.position.copy(origin)
        lod.name = 'tubeStabilizationStation'
        lod.userData.distance = station.distance
        lod.userData.attachmentCount = station.count
        const buildLevel = mergeLevels => {
          const branches = stabilizationBranches({ tubeCurve: this.tubeCurve, station, leg, up, side,
            tubeRadius: this.tubeRadius, shape, mergeLevels })
          const positions = [], diameters = [], strands = []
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
          mesh.name = 'tubeStabilizationLines'; mesh.renderOrder = 3
          return mesh
        }
        for (let merge = 0; merge <= station.levels; merge++) {
          lod.addLevel(merge === station.levels ? 0 : 0.5 / (attachmentSpacing * 2 ** merge), () => buildLevel(merge), { cost: 'expensive' })
        }
        this.root.add(lod)
      }
    }
  }

  clear() {
    for (const child of [...this.root.children]) {
      this.root.remove(child)
      child.traverse(object => object.geometry?.dispose())
    }
  }

  dispose() {
    this.clear()
    this.root.removeFromParent()
    MooringCables.sets.delete(this)
  }
}
