import * as THREE from 'three'
import { catenaryPoints } from './catenary.js'
import { curveForkTree, forkedTether } from '../tethers/forkedTether.js'
import { ecefToGeodetic, geodeticToECEF } from '../physics/geodesy.js'

// Geometry of the elevated evacuated tube's stabilization tethers (see TubeStabilization.js), kept
// free of renderer imports so node tests can exercise it.

// The frame and the two anchors (left and right) of one station: up is the geodetic vertical at the
// station, side is horizontal across the tube, and each anchor sits on the ground at the slope's
// horizontal reach (one re-sample settles sloped terrain). heightAt(latDeg, lonDeg) -> ground height (m).
export function stabilizationAnchors({ tubeCurve, station, ellipsoid, slopeDegrees = 60, heightAt = () => 0 }) {
  const length = tubeCurve.getLength()
  const point = tubeCurve.getPointAt(station.distance / length)
  const geo = ecefToGeodetic(point.x, point.y, point.z, ellipsoid)
  const lifted = geodeticToECEF(geo.lat, geo.lon, geo.alt + 1000, ellipsoid)
  const up = new THREE.Vector3(lifted.x - point.x, lifted.y - point.y, lifted.z - point.z).normalize()
  const side = new THREE.Vector3().crossVectors(tubeCurve.getTangentAt(station.distance / length), up)
  if (side.lengthSq() < 1e-6) return { point, up, side, legs: [] }
  side.normalize()
  const tanSlope = Math.tan(slopeDegrees * Math.PI / 180)
  const legs = []
  for (const sign of [-1, 1]) {
    let height = Math.max(0, geo.alt - heightAt(geo.lat, geo.lon))
    let anchorGeo = geo, ground = 0
    for (let pass = 0; pass < 2; pass++) {
      const guess = point.clone().addScaledVector(up, -height).addScaledVector(side, sign * height / tanSlope)
      anchorGeo = ecefToGeodetic(guess.x, guess.y, guess.z, ellipsoid)
      ground = heightAt(anchorGeo.lat, anchorGeo.lon)
      height = Math.max(0, geo.alt - ground)
    }
    if (height < 1) continue // the tube rests on (or in) the ground here
    const ecef = geodeticToECEF(anchorGeo.lat, anchorGeo.lon, ground, ellipsoid)
    legs.push({ sign, anchor: new THREE.Vector3(ecef.x, ecef.y, ecef.z), height })
  }
  return { point, up, side, legs }
}

// The branches of one leg: a catenary trunk from the anchor up to the tube's side, forking towards
// station.count attachments spread along the tube (exactly as the suspension cables fork).
export function stabilizationBranches({ tubeCurve, station, leg, up, side, tubeRadius = 0, shape = 2, mergeLevels = 0, segments = 64 }) {
  const length = tubeCurve.getLength()
  const attachments = { getPointAt: u => {
    const at = (station.start + u * (station.end - station.start)) / length
    return tubeCurve.getPointAt(at).addScaledVector(side, leg.sign * tubeRadius)
  } }
  const top = tubeCurve.getPointAt(station.distance / length).addScaledVector(side, leg.sign * tubeRadius)
  const path = catenaryPoints(top, leg.anchor, up, shape, segments)
  return forkedTether({
    path: t => {
      const x = t * segments, i = Math.min(segments - 1, Math.floor(x))
      return path[i].clone().lerp(path[i + 1], x - i)
    },
    segments,
    end: { tree: curveForkTree({ curves: [attachments], levels: station.levels, count: station.count, mergeLevels }) },
  })
}
