import { Vector3 } from 'three'
import {curveForkTree,forkedTether} from '../tethers/forkedTether.js'
const SEGMENTS_PER_FINEST=4

// Points along a catenary hanging from `top` to `bottom` (planet coordinates), in the vertical plane
// through both (`up` is the local vertical). shape: the catenary constant as a multiple of the
// distance between the ends (larger = straighter). A cable cannot hang below its anchor (that would
// be under the sea floor), so a shape that would put the lowest point between the ends is
// straightened until the lowest point is at the anchor.
export function catenaryPoints(top, bottom, up, shape, segments = 32, constantStress = null) {
  const chord = new Vector3().subVectors(top, bottom)
  const rise = chord.dot(up)                                    // H
  const across = chord.clone().addScaledVector(up, -rise)       // horizontal part
  const span = across.length()                                  // L
  const points = []
  if (span < 1e-6 || !(shape > 0)) {
    for (let i = 0; i <= segments; i++) points.push(bottom.clone().lerp(top, i / segments))
    return points
  }
  if (constantStress) {
    // Same constant-stress catenary as ring/tethers.js Eqs 10, 12 and 17.
    // In water c uses effective density; a buoyant fibre gives c < 0 and
    // therefore an upward bow. Existing callers keep their original curve.
    const {allowableStress, effectiveDensity, gravity = 9.81} = constantStress
    if (effectiveDensity === 0) return catenaryPoints(top, bottom, up, 0, segments)
    const c = allowableStress / (effectiveDensity * gravity)
    const delta = span / c
    // Algebraic endpoint fit of y = c ln(cos(theta0)/cos(theta0+x/c)).
    const theta0 = Math.atan((-2 * Math.sin(delta / 2) ** 2 - Math.expm1(-rise / c)) / Math.sin(delta))
    const theta1 = theta0 + delta
    if (Math.max(Math.abs(theta0), Math.abs(theta1)) >= Math.PI / 2) throw new Error('Catenary endpoints exceed the constant-stress curve range.')
    across.divideScalar(span)
    for (let i = 0; i <= segments; i++) {
      const x = span * i / segments
      const y = c * (Math.log(Math.cos(theta0)) - Math.log(Math.cos(theta0 + x / c)))
      points.push(bottom.clone().addScaledVector(across, x).addScaledVector(up, y))
    }
    points[segments].copy(top)
    points.constantStress = {c, theta0, theta1, span, rise}
    return points
  }
  across.divideScalar(span)
  // y = a cosh((x - x0) / a) through (0, 0) and (L, H): x0 = L/2 - a asinh(H / (2 a sinh(L / 2a))).
  const lowestPoint = (a) => span / 2 - a * Math.asinh(rise / (2 * a * Math.sinh(span / (2 * a))))
  let a = shape * chord.length()
  if (rise > 0 && lowestPoint(a) > 0) {
    // x0 decreases as a grows: bisect for x0 = 0.
    let lo = a, hi = a
    while (lowestPoint(hi) > 0) hi *= 2
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (lowestPoint(mid) > 0) lo = mid; else hi = mid }
    a = hi
  }
  const x0 = lowestPoint(a)
  const y = (x) => a * Math.cosh((x - x0) / a)
  const y0 = y(0)
  for (let i = 0; i <= segments; i++) {
    const x = span * i / segments
    points.push(bottom.clone().addScaledVector(across, x).addScaledVector(up, y(x) - y0))
  }
  points[segments].copy(top) // exact end (rounding)
  return points
}

// Existing MooringCables.branches implementation shared by rendering and sizing.
// Ring fork functions are called unchanged; no separate network solver.
export function mooringBranches(apex,anchor,attachments) {
    const levels = Math.ceil(Math.log2(attachments.length))
    const segments = SEGMENTS_PER_FINEST * 2 ** levels
    const up = apex.clone().add(anchor).normalize() // local vertical (geocentric is close enough here)
    // The leg's catenary to the apex, from the anchor (t = 0) to the tube (t = 1); forks at t = 1 - 2^-j.
    const path = catenaryPoints(apex, anchor, up, this.shape, segments, this.constantStress)
    const curve = { getPointAt: u => attachments[Math.min(attachments.length - 1, Math.floor(u * attachments.length))].clone() }
    const tree = curveForkTree({ curves: [curve], levels, count: attachments.length })
    return forkedTether({
      path: t => {
        const x = t * segments, i = Math.min(segments - 1, Math.floor(x))
        return path[i].clone().lerp(path[i + 1], x - i)
      },
      end: { tree }, segments,
      project: p => this.toLocal(p, new Vector3()),
    }).map(branch => ({ ...branch, basePath: path, radius: this.cableRadius * Math.sqrt(branch.fraction) }))
  }
