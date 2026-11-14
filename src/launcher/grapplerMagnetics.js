// Ideal two-pole magnetic contact on a screw flight; all areas include only active pole faces.
// Source: G. Schweitzer, "Active Magnetic Bearings — Chances and Limitations" (2002),
// Figure 4 and equations (4)–(5), pp. 2–3:
// http://www.mcgs.ch/web-content/AMB-chances_and_limit.pdf
// That paper's Aa is ONE pole area. Its two equal poles produce B² Aa / μ0;
// expressed using their combined face area, pressure is B² / (2 μ0).
//
// Here the poles share series flux, with the smaller face limited to fluxDensity.
// The field is assumed uniform and normal to each face. Coil excitation, fringing,
// return-path saturation, partial engagement and screw-flight taper are not modeled.

function finite(name, value, minimum = 0, inclusive = true) {
  if (!Number.isFinite(value) || (inclusive ? value < minimum : value <= minimum)) {
    throw new RangeError(`${name} must be finite and ${inclusive ? 'at least' : 'greater than'} ${minimum}`)
  }
}

function poleBounds(name, pole) {
  finite(`${name}.innerRadius`, pole?.innerRadius, 0, false)
  finite(`${name}.outerRadius`, pole?.outerRadius, pole.innerRadius, false)
  return { innerRadius: pole.innerRadius, outerRadius: pole.outerRadius,
    width: pole.outerRadius - pole.innerRadius }
}

/** Maxwell pressure on one pole face, in N/m²; flux density is the gap-normal B. */
export function magneticPressure(fluxDensity, permeability) {
  finite('fluxDensity', fluxDensity)
  finite('permeability', permeability, 0, false)
  return fluxDensity ** 2 / (2 * permeability)
}

// Integral sqrt(h²+r²)/sqrt(h²+rm²) dr. This is true helical face area per
// unit arc length at reference radius rm. The difference form avoids subtracting
// nearly equal antiderivatives for narrow poles or large screw leads.
function faceAreaPerLength(innerRadius, outerRadius, lead, referenceRadius) {
  const width = outerRadius - innerRadius
  const denominator = Math.hypot(lead, referenceRadius)
  if (lead === 0) return width * ((innerRadius + outerRadius) / 2) / denominator
  const innerSlope = Math.hypot(lead, innerRadius)
  const outerSlope = Math.hypot(lead, outerRadius)
  const slopeDifferencePerWidth = (innerRadius + outerRadius) / (innerSlope + outerSlope)
  const logarithm = Math.log1p(width * (1 + slopeDifferencePerWidth) / (innerRadius + innerSlope))
  return (width * (outerSlope / denominator + innerRadius / denominator * slopeDifferencePerWidth) +
    lead / denominator * (lead * logarithm)) / 2
}

/**
 * Fixed radial pole boundaries, balanced by TRUE face area at the design lead.
 * lead is axial advance per radian (v/ω), not advance per revolution.
 * The radial insulating gap is centered on the solved pole split radius.
 */
export function grapplerPoleLayout({ innerRadius, outerRadius, radialGap,
  innerPoleAreaFraction, lead, referenceRadius }) {
  finite('innerRadius', innerRadius, 0, false)
  finite('outerRadius', outerRadius, innerRadius, false)
  finite('radialGap', radialGap)
  if (radialGap >= outerRadius - innerRadius) throw new RangeError('radialGap must leave room for both poles')
  finite('innerPoleAreaFraction', innerPoleAreaFraction, 0, false)
  if (innerPoleAreaFraction >= 1) throw new RangeError('innerPoleAreaFraction must be less than 1')
  finite('lead', lead)
  finite('referenceRadius', referenceRadius, innerRadius)
  if (referenceRadius > outerRadius) throw new RangeError('referenceRadius must lie inside the pad radial bounds')
  let low = innerRadius + radialGap / 2
  let high = outerRadius - radialGap / 2
  for (let iteration = 0; iteration < 96; iteration++) {
    const split = low + (high - low) / 2
    if (split === low || split === high) break
    const innerArea = faceAreaPerLength(innerRadius, split - radialGap / 2, lead, referenceRadius)
    const outerArea = faceAreaPerLength(split + radialGap / 2, outerRadius, lead, referenceRadius)
    if (innerArea / (innerArea + outerArea) < innerPoleAreaFraction) low = split
    else high = split
  }
  const split = low + (high - low) / 2
  const innerPole = poleBounds('innerPole', { innerRadius, outerRadius: split - radialGap / 2 })
  const outerPole = poleBounds('outerPole', { innerRadius: split + radialGap / 2, outerRadius })
  return { innerPole, outerPole, radialGap, referenceRadius }
}

/**
 * Ideal force and torque capacity for a fixed pole layout at an operating lead.
 * contactLength is helical ARC length at layout.referenceRadius, in metres.
 * normalForce sums scalar face attractions; axial/tangential forces are screw-local
 * components and torque is about the screw axis, with magnitudes returned here.
 */
export function grapplerMagneticForces({ layout, contactLength, lead, fluxDensity, permeability }) {
  finite('contactLength', contactLength, 0, false)
  finite('lead', lead)
  magneticPressure(fluxDensity, permeability) // Validate field and permeability even for zero field.
  const innerBounds = poleBounds('innerPole', layout?.innerPole)
  const outerBounds = poleBounds('outerPole', layout?.outerPole)
  if (innerBounds.outerRadius > outerBounds.innerRadius) throw new RangeError('Pole radial bounds must not overlap')
  const referenceRadius = layout.referenceRadius
  finite('referenceRadius', referenceRadius, innerBounds.innerRadius)
  if (referenceRadius > outerBounds.outerRadius) throw new RangeError('referenceRadius must lie inside the pad radial bounds')
  const denominator = Math.hypot(lead, referenceRadius)
  const bounds = [innerBounds, outerBounds]
  const areas = bounds.map(pole => contactLength * faceAreaPerLength(pole.innerRadius, pole.outerRadius, lead, referenceRadius))
  const smallerArea = Math.min(...areas)
  const flux = fluxDensity * smallerArea
  const poles = bounds.map((pole, index) => {
    const area = areas[index]
    const poleFluxDensity = flux / area
    const pressure = magneticPressure(poleFluxDensity, permeability)
    const radius = (pole.innerRadius + pole.outerRadius) / 2
    const moment = pole.width * radius
    return { ...pole, area, fluxDensity: poleFluxDensity, pressure,
      normalForce: pressure * area,
      axialForce: pressure * contactLength / denominator * moment,
      tangentialForce: pressure * contactLength * (lead / denominator) * pole.width,
      torque: pressure * contactLength * (lead / denominator) * moment,
      effectiveTorqueRadius: radius }
  })
  // These relative-pressure weights retain the continuous effective-radius limit
  // when field or operating lead is zero, where torque/tangentialForce is 0/0.
  const radiusWeights = bounds.map((pole, index) => (smallerArea / areas[index]) ** 2 * pole.width)
  const effectiveTorqueRadius = poles.reduce((sum, pole, index) =>
    sum + pole.effectiveTorqueRadius * radiusWeights[index], 0) / (radiusWeights[0] + radiusWeights[1])
  const sum = key => poles[0][key] + poles[1][key]
  return { innerPole: poles[0], outerPole: poles[1], contactArea: sum('area'),
    normalForce: sum('normalForce'), axialForce: sum('axialForce'),
    tangentialForce: sum('tangentialForce'), torque: sum('torque'),
    effectiveTorqueRadius, flux }
}
