import {filletBracketShapes} from './bracketFillets.js'
import * as THREE from 'three'
import { ShapeUtils } from 'three'
import {capsuleContour} from './forkTubeGeometry.js'
import {upperRailOffset} from './separateNutRecovery.js'
const {ExtrudeGeometry}=THREE

export class massDriverBracketModel {
  constructor(dParamWithUnits) {

    this.update(dParamWithUnits)
    this.massDriverBracketMaterial = new THREE.MeshPhongMaterial( {color: 0x71797E})

  }
  
  update(dParamWithUnits) {

    this.bracketThickness = dParamWithUnits['launcherMassDriverScrewBracketThickness'].value
    this.shape = this.createShape(dParamWithUnits)
    this.lowDetailShape = this.createShape(dParamWithUnits, 4)

  }

  // Mesh adapter for diagnostics that use the original segment/rail-relative
  // placement. The production instancer uses the same geometry at tube centre.
  createModel(segmentSpacing, shape = this.shape) {

    const massDriverBracketGeometry = this.createGeometry(shape)
    // The legacy virtual-object placement is rail-relative and half a segment aft.
    massDriverBracketGeometry.translate(0, -segmentSpacing / 2, -shape.placementOffset)
    massDriverBracketGeometry.name = "massDriverBracketGeometry"
    const massDriverBracketMesh = new THREE.Mesh(massDriverBracketGeometry, this.massDriverBracketMaterial)
    massDriverBracketMesh.name = "massDriverBracket"
    return massDriverBracketMesh
  }

  // The original wall arcs, screw-seat arcs and rail faces form one continuous
  // cross-section. All families use this path; only the centres and mounts vary.
  // Profiles use tube-centred coordinates. Placement belongs to the mesh caller.
  createShape(params, arcSegments = 16, section = null) {
    const p = key => params[key].value
    if (!section) {
      const separate = params.launcherArchitecture?.value === 1
      section = {
        radius: p('launcherMassDriverTubeInnerRadius'), rib: p('launcherMassDriverBracketRibWidth'),
        railWidth: p('launcherMassDriverRailWidth'), railHeight: p('launcherMassDriverRailHeight'),
        bearingWeb: p('launcherMassDriverBracketHeight'), filletRadius: p('launcherMassDriverBracketFilletRadius'),
        placementOffset: p('launchRailUpwardsOffset'),
        rails: [{point: [0, p('launchRailUpwardsOffset')], side: -1, kind: separate ? 'nut' : 'shared'}],
        bearings: [-1, 1].map(sign => ({point: [sign * p('launcherMassDriverScrewSidewaysOffset'),
          p('launcherMassDriverScrewUpwardsOffset')], radius: p('launcherMassDriverScrewShaftOuterRadius')})),
      }
      if (separate) section.rails.push({point: [0, upperRailOffset(params)], side: 1, kind: 'sled'})
    }
    const centres = section.centres ?? (section.separation > 0
      ? [[0, -section.separation / 2], [0, section.separation / 2]] : [[0, 0]])
    const separation = centres.length === 2 ? centres[1][1] - centres[0][1] : 0
    section = {...section, centres, separation, rails: section.rails ?? [], bearings: section.bearings ?? []}
    const {radius, rib, railWidth, railHeight, bearingWeb} = section
    if (!(radius > rib && rib > 0) || centres.length < 1 || centres.length > 2 || separation < 0) {
      throw new Error('Invalid bracket wall dimensions or tube centres.')
    }
    const innerRibRadius = radius - rib
    const middle = centres.length === 2
      ? [(centres[0][0] + centres[1][0]) / 2, (centres[0][1] + centres[1][1]) / 2] : centres[0]
    // Screw brackets previously used 64 segments on each half of the wall.
    // Rail-only rings used 64 around the full circle. Do not reduce either at LOD.
    const wallSegments = section.bearings.length ? 128 : 64
    const circle = (r, centre) => Array.from({length: wallSegments}, (_, i) => {
      const a = i * Math.PI * 2 / wallSegments
      return new THREE.Vector2(centre[0] + r * Math.cos(a), centre[1] + r * Math.sin(a))
    })
    const contour = r => capsuleContour(r, separation, 64, section.pinch ?? 0)
      .slice(0, -1).map(([x, y]) => new THREE.Vector2(x + middle[0], y + middle[1]))
    const split = separation >= 2 * radius
    const outlines = split ? centres.map(c => circle(radius, c))
      : [separation ? contour(radius) : circle(radius, centres[0])]
    const openings = separation >= 2 * innerRibRadius ? centres.map(c => circle(innerRibRadius, c))
      : [separation ? contour(innerRibRadius) : circle(innerRibRadius, centres[0])]
    const cuts = openings.map(() => [])
    const vector = a => new THREE.Vector2(...a)
    const mounts = [], corners = []
    // A mount replaces an interval of the INNER wall with its rail face or
    // screw-seat arc. It is never a separate overlapping solid.
    const attach = (points, outward) => {
      const roots = [points[0], points.at(-1)].map(point => {
        let hit = null
        openings.forEach((loop, hole) => loop.forEach((a, edge) => {
          const d = loop[(edge + 1) % loop.length].clone().sub(a), offset = a.clone().sub(point)
          const cross = outward.cross(d)
          if (Math.abs(cross) < 1e-12) return
          const t = offset.cross(d) / cross, u = offset.cross(outward) / cross
          if (t < -1e-9 || u < -1e-9 || u > 1 + 1e-9 || (hit && t >= hit.t)) return
          hit = {hole, t, station: edge + Math.max(0, Math.min(1, u)), point: point.clone().addScaledVector(outward, t)}
        }))
        if (!hit) throw new Error('Bracket support does not meet the inner tube wall.')
        return hit
      })
      const [start, end] = roots
      if (start.hole !== end.hole) throw new Error('Bracket support crosses separate tube openings.')
      const length = openings[start.hole].length
      const from = start.station % length, to = end.station % length + (end.station % length < from ? length : 0)
      if (to - from > length / 2) throw new Error('Bracket support faces away from its tube wall.')
      cuts[start.hole].push({from, to, points: [start.point, ...points, end.point]})
      corners.push(start.point, points[0], points.at(-1), end.point)
      return roots.map(r => r.point.toArray())
    }
    for (const rail of section.rails) {
      // Projected fork axes need not be unit length: their scale represents
      // the oblique intersection of the rail with this bracket plane.
      const normal = vector(rail.normal ?? [0, 1]), right = vector(rail.right ?? [1, 0])
      const face = vector(rail.point).addScaledVector(normal, rail.side * railHeight / 2)
      const points = [rail.side, -rail.side].map(sign => face.clone().addScaledVector(right, sign * railWidth / 4))
      const wall = attach(points, normal.clone().multiplyScalar(rail.side))
      mounts.push({kind: rail.kind, side: rail.side, face: face.toArray(), wall})
    }
    for (const bearing of section.bearings) {
      const centre = vector(bearing.point), tubeCentre = centres[bearing.contour ?? 0]
      const sign = Math.sign(centre.x - tubeCentre[0]) || 1
      const right = vector(bearing.right ?? [1, 0]), normal = vector(bearing.normal ?? [0, 1])
      const shaftRadius = bearing.radius, halfWeb = bearingWeb / 2
      if (!(shaftRadius > halfWeb)) throw new Error('Bracket screw web must be narrower than the screw seat diameter.')
      // Original clockwise screw-seat arc, mirrored for the left screw.
      const angle = Math.asin(halfWeb / shaftRadius)
      const startAngle = (sign > 0 ? 0 : Math.PI) - angle
      const endAngle = startAngle - Math.PI * 2 + angle * 2
      const points = []
      for (let i = 0; i <= arcSegments; i++) {
        const a = startAngle + i * (endAngle - startAngle) / arcSegments
        points.push(centre.clone().addScaledVector(right, shaftRadius * Math.cos(a))
          .addScaledVector(normal, shaftRadius * Math.sin(a)))
      }
      attach(points, right.clone().multiplyScalar(sign))
    }
    const shapes = outlines.map(points => new THREE.Shape(points))
    openings.forEach((loop, hole) => {
      const length = loop.length
      const intervals = cuts[hole].flatMap(c => [-length, 0, length].map(shift => ({from: c.from + shift, to: c.to + shift})))
        .sort((a, b) => a.from - b.from)
      for (let i = 1; i < intervals.length; i++) {
        if (intervals[i].from < intervals[i - 1].to - 1e-8) throw new Error('Bracket support roots overlap.')
      }
      const events = loop.flatMap((point, station) => intervals.some(c => station >= c.from - 1e-8 && station <= c.to + 1e-8)
        ? [] : [{station, points: [point]}])
      events.push(...cuts[hole].map(c => ({station: c.from, points: c.points})))
      const points = events.sort((a, b) => a.station - b.station).flatMap(e => e.points)
      shapes[split ? hole : 0].holes.push(new THREE.Path(points.reverse()))
    })
    // Keep the established 50 mm fillets on circular screw brackets. Fork
    // fillet clearances remain a separate engineering decision.
    const filletRadius = section.bearings.length && centres.length === 1 ? (section.filletRadius ?? .05) : 0
    const rounded = filletBracketShapes(shapes, filletRadius, corners)
    const area = rounded.shapes.reduce((sum, shape) => sum + Math.abs(ShapeUtils.area(shape.getPoints(1)))
      - shape.holes.reduce((a, h) => a + Math.abs(ShapeUtils.area(h.getPoints(1))), 0), 0)
    return {...section, placementOffset: section.placementOffset ?? 0, shapes: rounded.shapes,
      parts: rounded.shapes.map(s => s.getPoints(1).map(p => p.toArray())), mounts, fillets: rounded.fillets, area}
  }

  createGeometry(profile,thickness=this.bracketThickness) {
    return extrudeBracketProfile(profile,thickness)
  }

  genSpecs(dParamWithUnits, specs) {
    const bracketArea = this.createShape(dParamWithUnits).area
    console.log("bracketArea:", bracketArea)
    specs['massDriverBracketArea'] = {value: bracketArea, units: "m2"}
    const bracketThickness = dParamWithUnits['launcherMassDriverScrewBracketThickness'].value
    const bracketVolume = bracketArea * bracketThickness
    specs['massDriverBracketVolume'] = {value: bracketVolume, units: "m3"}
    const densityOfMaterial = dParamWithUnits['launcherMassDriverScrewBracketDensity'].value
    const bracketMass = bracketVolume * densityOfMaterial
    specs['massDriverBracketMass'] = {value: bracketMass, units: "kg"}
    const costOfMaterial = dParamWithUnits['launcherMassDriverScrewBracketMaterialCost'].value
    const bracketCost = bracketMass * costOfMaterial
    specs['massDriverBracketMaterialCost'] = {value: bracketCost, units: "USD"}

  }
}

export function extrudeBracketProfile(profile,thickness) {
  if(profile.shapes) {
    const geometry=new ExtrudeGeometry(profile.shapes,{depth:thickness,steps:2,bevelEnabled:false})
    geometry.rotateX(Math.PI/2)
    geometry.translate(0,thickness/2,0)
    geometry.computeBoundingSphere()
    return geometry
  }
  throw new Error('Bracket geometry requires shapes created by MassDriverBracket.createShape().')
}

// Compatibility for engineering callers and saved diagnostics. Shape dispatch
// remains in createShape(), alongside the original bracket implementation.
export function createBracketProfile(descriptor) {
  return massDriverBracketModel.prototype.createShape(null,descriptor.arcSegments??16,descriptor)
}
