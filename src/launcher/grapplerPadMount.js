import { Vector3 } from 'three'
import { engineeringFlightProfile, profilePadOffset } from './grapplerEngineeringProfile.js'
import { screwProfileFaceAngle } from './screwFlightProfile.js'

const Y_AXIS = new Vector3(0, 1, 0)

function mountFromEdges(inner, outer) {
  const direction = outer.clone().sub(inner)
  if (![...inner.toArray(), ...outer.toArray()].every(Number.isFinite) || direction.lengthSq() <= 1e-20) {
    throw new Error('The grappler pad requires distinct, finite inner and outer mounting edges.')
  }
  return { point: outer.clone(), direction: direction.normalize() }
}

/** Mounting point and outward width direction in the pad's unmirrored local frame.
 * Read the centre rib's inner/outer midplanes, not a radial approximation. The
 * returned vectors belong to the caller; apply the pad's mirror, rotation and
 * twist when placing the post and its joints.
 */
export function grapplerPadMount(geometry) {
  const position = geometry.getAttribute('position')
  const { ringWidth, contactCorners } = geometry.parameters ?? {}
  const vertex = index => new Vector3().fromBufferAttribute(position, index)
  if (!position) throw new Error('A grappler pad mounting frame requires position vertices.')
  let inner, outer
  if (ringWidth !== undefined) {
    if (!Number.isInteger(ringWidth) || ringWidth < 4 || ringWidth % 2 || position.count < 9 * ringWidth ||
      !Array.isArray(contactCorners) || contactCorners.length < 2 ||
      contactCorners.some(index => !Number.isInteger(index) || index < 0 || index >= ringWidth)) {
      throw new Error('The profiled grappler pad has an invalid centre-rib layout.')
    }
    const middle = corner => vertex(4 * ringWidth + corner)
      .add(vertex(4 * ringWidth + ringWidth - 1 - corner)).multiplyScalar(0.5)
    inner = middle(contactCorners[0])
    outer = middle(contactCorners.at(-1))
  }
  else {
    // Legacy SledGrapplerGeometry has eight cap vertices followed by nine ribs
    // with duplicated corners [inner, outer, outer, backOuter, backOuter,
    // backInner, backInner, inner]. Face reversal preserves these edge pairs.
    if (position.count < 80) throw new Error('The legacy grappler pad has an invalid centre-rib layout.')
    const middle = 8 + 4 * 8
    inner = vertex(middle).add(vertex(middle + 5)).multiplyScalar(0.5)
    outer = vertex(middle + 1).add(vertex(middle + 3)).multiplyScalar(0.5)
  }
  return mountFromEdges(inner, outer)
}

/** The same local mounting frame evaluated at a speed and loaded flight face.
 * This samples only the two width endpoints, so strength reports can follow the
 * production flight profile without allocating a complete pad mesh per load.
 */
export function grapplerPadMountAt(params, speed, faceSide) {
  if (!Number.isFinite(speed) || speed < 0 || ![-1, 1].includes(faceSide)) {
    throw new Error('A grappler mounting frame requires a nonnegative speed and flight face -1 or 1.')
  }
  const p = key => params[key].value
  const profile = engineeringFlightProfile(params)
  const inner = profile.root + p('adaptiveNutShaftToGrapplerPad')
  if (!(inner > profile.root && inner < profile.tip)) {
    throw new Error('The grappler mounting edges must lie inside the flight span.')
  }
  const radius = (inner + profile.tip) / 2
  const rps = p('launcherMassDriverScrewRevolutionsPerSecond')
  const pitch = speed / (2 * Math.PI * Math.abs(rps) * profile.tip)
  const contact = { radius, centre: 0, phaseAt: () => 0, speedAt: () => speed }
  const offset = profilePadOffset(profile, contact, p('adaptiveNutGrapplerMagnetThickness'), rps, faceSide)
  const contactPoint = r => {
    const angle = screwProfileFaceAngle(profile, r, pitch, faceSide)
    return new Vector3(-r * Math.sin(angle), 0, r * Math.cos(angle))
  }
  // profilePadOffset already computes the central contact normal and half of the
  // pad's extrusion. Recover that displacement rather than duplicating its law.
  const halfThickness = new Vector3(-offset.r * Math.sin(offset.phase), offset.y,
    offset.r * Math.cos(offset.phase)).sub(contactPoint(radius))
  const localOrigin = new Vector3(0, offset.y, offset.r)
  const midplane = r => contactPoint(r).add(halfThickness)
    .applyAxisAngle(Y_AXIS, offset.phase).sub(localOrigin)
  return mountFromEdges(midplane(inner), midplane(profile.tip))
}
