import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'
import { threadTime, threadSpeed } from './launcherPhysics.js'
import { screwFlightMaterial, screwFlightProfile, screwProfileFaceAngle, screwProfileRadii } from './screwFlightProfile.js'

// Unit-width radial strip: tension at r supports all flight material outboard of r.
export function engineeringFlightProfile(params) {
  const p = key => params[key].value
  const root = p('launcherMassDriverScrewShaftOuterRadius')
  const tip = p('launcherMassDriverScrewThreadRadius')
  return screwFlightProfile(root, tip, p('launcherMassDriverScrewThreadThickness'),
    p('launcherMassDriverScrewThreadTaperRatio'), p('launcherMassDriverScrewRevolutionsPerSecond'), screwFlightMaterial(params))
}

export function engineeringFlightThickness(params, radius) {
  return engineeringFlightProfile(params).thicknessAt(radius)
}

function contactRadii(contact, profile) {
  return screwProfileRadii(profile, contact.inner)
}

export function engineeringFlightFaceAngle(params, radius, speed, side) {
  const p = key => params[key].value
  const pitch = speed / (2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond') * p('launcherMassDriverScrewThreadRadius'))
  return screwProfileFaceAngle(engineeringFlightProfile(params), radius, pitch, side)
}

function geometryFromRings(rings, closed, centreCaps = false, reverseSides = false, sharpPadEdges = false) {
  const vertices = rings.flatMap(ring => ring.flatMap(point => point.toArray()))
  const indices = [], width = rings[0].length
  for (let rib = 0; rib < rings.length - 1; rib++) {
    const edges = closed ? width : width - 1
    for (let edge = 0; edge < edges; edge++) {
      const next = (edge + 1) % width
      const a = rib * width + edge, b = (rib + 1) * width + edge
      const c = (rib + 1) * width + next, d = rib * width + next
      if (reverseSides) indices.push(a, c, b, a, d, c)
      else indices.push(a, b, c, a, c, d)
    }
  }
  if (closed && centreCaps) {
    // Keep end-cap normals separate from the curved side walls, as in ScrewGeometry.
    const start = vertices.length / 3, end = start + width
    for (const ring of [rings[0], rings.at(-1)]) {
      for (const point of ring) vertices.push(point.x, point.y, point.z)
    }
    const first = vertices.length / 3
    vertices.push(0, rings[0][0].y, 0, 0, rings.at(-1)[0].y, 0)
    for (let edge = 0; edge < width; edge++) {
      const next = (edge + 1) % width
      indices.push(first, start + edge, start + next, first + 1, end + next, end + edge)
    }
  }
  // Join corresponding pad contact/back edges instead of fanning across a concave contour.
  else if (closed) for (let edge = 0; edge < width / 2 - 1; edge++) {
    const next = edge + 1, opposite = width - 1 - edge, oppositeNext = opposite - 1
    const end = (rings.length - 1) * width
    indices.push(edge, oppositeNext, next, end + edge, end + next, end + oppositeNext)
    indices.push(edge, opposite, oppositeNext, end + edge, end + oppositeNext, end + opposite)
  }
  if (sharpPadEdges) {
    // Keep the original rib vertices on the broad faces for contact sampling and
    // face blending. Give the thin radial walls and each end cap their own copies,
    // so recomputing normals never rounds a plate's edges into its broad faces.
    const sides = (rings.length - 1) * width * 6, copies = new Map()
    for (let offset = 0; offset < indices.length; offset += 3) {
      const edge = Math.floor(offset / 6) % width
      const surface = offset >= sides ? ((offset - sides) % 6 === 0 ? 'aft' : 'forward')
        : edge === width / 2 - 1 ? 'outer' : edge === width - 1 ? 'inner' : null
      if (surface === null) continue
      for (let corner = 0; corner < 3; corner++) {
        const original = indices[offset + corner], key = `${surface}:${original}`
        if (!copies.has(key)) {
          copies.set(key, vertices.length / 3)
          vertices.push(vertices[3 * original], vertices[3 * original + 1], vertices[3 * original + 2])
        }
        indices[offset + corner] = copies.get(key)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

export function createEngineeringContact(params, speed, slotIndex) {
  const p = key => params[key].value
  const root = p('launcherMassDriverScrewShaftOuterRadius'), tip = p('launcherMassDriverScrewThreadRadius')
  const inner = root + p('adaptiveNutShaftToGrapplerPad')
  if (!(root > 0 && inner > root && inner < tip && speed > 0)) {
    throw new Error('The isolated flight profile requires a positive tapered root and pad span inside the flight.')
  }
  const radius = (inner + tip) / 2
  const rps = p('launcherMassDriverScrewRevolutionsPerSecond')
  const acceleration = p('launchVehicleMassDriverForwardAcceleration')
  const initialVelocity = p('launcherMassDriver1InitialVelocity'), initialDistance = p('adaptiveNutBodyLength') / 2
  const aftDistance = (speed ** 2 - initialVelocity ** 2) / (2 * acceleration)
  const spacing = p('adaptiveNutGrapplerLength') / p('adaptiveNutNumGrapplers')
  const gap = spacing * p('adaptiveNutBetweenGrapplerFactor')
  const span = spacing - gap
  const centre = aftDistance + (p('adaptiveNutBodyLength') - p('adaptiveNutGrapplerLength')) / 2 +
    slotIndex * spacing + gap / 2 + span / 2
  const phaseAt = distance => 2 * Math.PI * rps * threadTime(distance, initialVelocity, initialDistance, acceleration)
  const speedAt = distance => Math.abs(threadSpeed(distance, initialVelocity, initialDistance, acceleration))
  let arcLength = 0
  for (let i = 1; i <= 8; i++) {
    const a = centre - span / 2 + (i - 1) * span / 8, b = a + span / 8
    arcLength += Math.hypot(b - a, radius * (phaseAt(b) - phaseAt(a)))
  }
  return { root, tip, inner, radius, centre, span: span * spacing / arcLength, phaseAt, speedAt }
}

export function createEngineeringPadGeometry(params, contact, faceSide) {
  return createProfiledPadGeometry(engineeringFlightProfile(params), contact,
    params.adaptiveNutGrapplerMagnetThickness.value, params.launcherMassDriverScrewRevolutionsPerSecond.value, faceSide)
}

function profilePadNormal(profile, contact, distance, rps, faceSide) {
  const { radius, phaseAt, speedAt } = contact
  const speed = speedAt(distance)
  const angleAt = r => screwProfileFaceAngle(profile, r, speed / (2 * Math.PI * Math.abs(rps) * profile.tip), faceSide)
  const phi = phaseAt(distance) + angleAt(radius)
  const h = 1e-6
  const q = speed / (2 * Math.PI * Math.abs(rps) * radius)
  const radial = -q * radius * (angleAt(radius + h) - angleAt(radius - h)) / (2 * h)
  return new Vector3(-q * Math.cos(phi) - radial * Math.sin(phi),
    1, -q * Math.sin(phi) + radial * Math.cos(phi)).normalize().multiplyScalar(faceSide)
}

export function profilePadOffset(profile, contact, thickness, rps, faceSide) {
  const { radius, centre, phaseAt, speedAt } = contact
  const phi = phaseAt(centre) + screwProfileFaceAngle(profile, radius, speedAt(centre) / (2 * Math.PI * Math.abs(rps) * profile.tip), faceSide)
  const midPlane = new Vector3(-radius * Math.sin(phi), centre, radius * Math.cos(phi))
    .addScaledVector(profilePadNormal(profile, contact, centre, rps, faceSide), thickness / 2)
  return { r: Math.hypot(midPlane.x, midPlane.z), y: midPlane.y, phase: Math.atan2(-midPlane.x, midPlane.z) }
}

export function createProfiledPadGeometry(profile, contact, thickness, rps, faceSide, referenceOffset = null) {
  const { centre, span, phaseAt, speedAt } = contact
  const pointAt = (distance, r, normal) => {
    const phi = phaseAt(distance) + screwProfileFaceAngle(profile, r,
      speedAt(distance) / (2 * Math.PI * Math.abs(rps) * profile.tip), faceSide)
    const contactPoint = new Vector3(-r * Math.sin(phi), distance, r * Math.cos(phi))
    return { contactPoint, outerPoint: contactPoint.clone().addScaledVector(normal, thickness) }
  }
  const offset = referenceOffset ?? profilePadOffset(profile, contact, thickness, rps, faceSide)
  const rings = []
  const radii = contactRadii(contact, profile)
  for (let rib = 0; rib <= 8; rib++) {
    const distance = centre + span * (rib / 8 - 0.5)
    // A common extrusion direction avoids folded offsets at the taper's slope discontinuity.
    const normal = profilePadNormal(profile, contact, distance, rps, faceSide)
    const points = radii.map(r => pointAt(distance, r, normal))
    const ring = [...points.map(p => p.contactPoint), ...points.map(p => p.outerPoint).reverse()]
    if (faceSide > 0) ring.reverse()
    rings.push(ring.map(point => point.applyAxisAngle(new Vector3(0, 1, 0), offset.phase)
      .sub(new Vector3(0, offset.y, offset.r))))
  }
  // Pad contours wind opposite to the screw's shaft loops; their end caps are already outward.
  const geometry = geometryFromRings(rings, true, false, true, true)
  const ringWidth = 2 * radii.length
  geometry.parameters = { contactSide: faceSide, ringWidth,
    contactCorners: radii.map((r, i) => faceSide > 0 ? ringWidth - 1 - i : i) }
  return { geometry, offset }
}

export function createEngineeringScrewGeometry(params, contact, centre, length, starts, longitudinalSegments = 64) {
  const { root, tip, phaseAt, speedAt } = contact
  const profile = engineeringFlightProfile(params)
  const angularVelocity = 2 * Math.PI * params.launcherMassDriverScrewRevolutionsPerSecond.value
  const flatStart = Math.min(tip, Math.max(root, profile.taperStart))
  const radialSamples = [...new Set([
    ...(flatStart > root ? Array.from({ length: 17 }, (_, i) => root + (flatStart - root) * i / 16) : [root]),
    ...contactRadii(contact, profile), tip,
  ])].sort((a, b) => a - b)
  const rings = []
  for (let rib = 0; rib <= longitudinalSegments; rib++) {
    const distance = centre + length * (rib / longitudinalSegments - 0.5)
    const phase = phaseAt(distance), speed = speedAt(distance)
    const faceAngle = (r, side) => screwProfileFaceAngle(profile, r, speed / (angularVelocity * profile.tip), side)
    const ring = []
    for (let flight = 0; flight < starts; flight++) {
      const phase0 = phase + 2 * Math.PI * flight / starts
      const point = (r, side) => {
        const angle = phase0 + faceAngle(r, side)
        return new Vector3(-r * Math.sin(angle), distance - centre, r * Math.cos(angle))
      }
      for (const r of radialSamples) ring.push(point(r, -1))
      for (const r of [...radialSamples].reverse()) ring.push(point(r, 1))
      const start = phase0 + faceAngle(root, 1)
      const end = phase0 + 2 * Math.PI / starts + faceAngle(root, -1)
      for (let i = 1; i < 16; i++) {
        const angle = start + (end - start) * i / 16
        ring.push(new Vector3(-root * Math.sin(angle), distance - centre, root * Math.cos(angle)))
      }
    }
    rings.push(ring)
  }
  const geometry = geometryFromRings(rings, true, true)
  geometry.parameters = { centre, length, starts, radialSamples: radialSamples.length,
    verticesPerFlight: 2 * radialSamples.length + 15, profile: 'symmetric-flat-contact' }
  return geometry
}
