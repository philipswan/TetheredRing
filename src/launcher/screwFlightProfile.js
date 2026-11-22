export function screwFlightMaterial(params) {
  const p = key => params[key].value
  return {
    density: p('launcherMassDriverScrewMaterialDensity'),
    yieldStrength: p('launcherMassDriverScrewMaterialYieldStrength'),
    engineeringFactor: p('launcherMassDriverScrewEngineeringFactor'),
    padInnerRadius: p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad'),
  }
}

// Unit-width radial strip supporting all flight material outboard of each radius.
export function screwFlightProfile(root, tip, referenceThickness, taperRatio, rps, material) {
  const omega = 2 * Math.PI * Math.abs(rps)
  const allowableStress = material.yieldStrength / material.engineeringFactor
  const tipThickness = referenceThickness * taperRatio
  if (![root, tip, material.density, omega, allowableStress, tipThickness].every(v => Number.isFinite(v) && v > 0) || tip <= root) {
    throw new Error('The centrifugal flight profile requires positive screw dimensions, rotation, density and allowable stress.')
  }
  const k = material.density * omega ** 2 / allowableStress
  const taperStart = Math.sqrt(Math.max(0, tip ** 2 - 2 / k))
  const thicknessAt = radius => tipThickness * Math.exp(k / 2 * Math.max(0, taperStart ** 2 - radius ** 2))
  const loadAt = radius => radius >= taperStart
    ? material.density * omega ** 2 * tipThickness * (tip ** 2 - radius ** 2) / 2
    : allowableStress * thicknessAt(radius)
  const rootThickness = thicknessAt(root)
  if (!Number.isFinite(rootThickness)) throw new Error('The centrifugal flight profile requires an unbounded root thickness.')
  return { root, tip, tipThickness, taperStart, allowableStress, rootThickness, thicknessAt, loadAt }
}

export function screwProfileFaceAngle(profile, radius, outerPitch, side) {
  const pitch = Math.max(1e-12, Math.abs(outerPitch))
  const rootHalfWidth = Math.min(profile.rootThickness * Math.hypot(pitch, 1) / (2 * pitch), profile.root / 2)
  return side * Math.asin(rootHalfWidth * profile.thicknessAt(radius) / (profile.rootThickness * radius))
}

export function screwProfileRadii(profile, inner = profile.root) {
  const end = Math.min(profile.tip, Math.max(inner, profile.taperStart))
  const radii = end > inner
    ? Array.from({ length: 17 }, (_, i) => inner + (end - inner) * i / 16)
    : [inner]
  if (end < profile.tip) radii.push(profile.tip)
  return radii
}
