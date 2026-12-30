import { padSlant, virtualAdaptiveNut } from './AdaptiveNut.js'
import { SledGrapplerGeometry, blendGrapplerGeometry } from './SledGrapplerGeometry.js'
import { createEngineeringScrewGeometry } from './grapplerEngineeringProfile.js'
import { screwFlightMaterial } from './screwFlightProfile.js'

// Locate each physical thread-count transition, rather than drawing a single
// count through the whole moving window. startsAt is the production layout.
function screwSections(window, layout) {
  if (!window) return []
  const sections = []
  let start = window.start
  while (start < window.end) {
    const starts = layout.startsAt(start)
    if (starts === layout.startsAt(window.end)) {
      sections.push({ start, end: window.end, starts })
      break
    }
    let low = start, high = window.end
    for (let iteration = 0; iteration < 64; iteration++) {
      const middle = low + (high - low) / 2
      if (middle === low || middle === high) break
      if (layout.startsAt(middle) === starts) low = middle
      else high = middle
    }
    if (!(high > start)) break
    sections.push({ start, end: high, starts })
    start = high
  }
  return sections.filter(section => section.end - section.start > 1e-9)
}

/** Exact production pad at the sampled pose, in the selected slot's local frame.
 * Geometry is unmirrored; the view applies physical side scaling and the global
 * screw clock. The caller owns and disposes the returned pad and screw geometries.
 */
export function createGrapplerPlaybackGeometry(params, sample, motion, threadLayout,
  { includeScrews = true, screwWindow = sample.screwWindow } = {}) {
  const p = key => params[key].value
  const length = p('adaptiveNutGrapplerLength'), count = p('adaptiveNutNumGrapplers')
  const first = (p('adaptiveNutBodyLength') - length) / 2
  const grapplerDistance = first + sample.slotIndex * length / count
  // As in the launcher's screwGeometryDistance, retain the last threaded
  // profile while parked rather than shaping the pad for a zero-speed helix.
  const geometryDistance = Math.min(sample.poseDistance, motion?.screwEndDistance ?? Infinity)
  const build = side => {
    const info = virtualAdaptiveNut.placementInfo(geometryDistance, 0, side)
    info.generatePlacementInfo(grapplerDistance, p('adaptiveNutGrapplerRangeFactor'))
    return new SledGrapplerGeometry(
      p('launcherMassDriverScrewShaftOuterRadius'), p('launcherMassDriverScrewThreadRadius'),
      p('launcherMassDriverScrewThreadThickness'), info.threadStarts,
      p('launcherMassDriverScrewRevolutionsPerSecond'), p('launchVehicleMassDriverForwardAcceleration'),
      p('launcherMassDriver1InitialVelocity'), p('adaptiveNutBodyLength') / 2,
      geometryDistance, length, count, p('adaptiveNutGrapplerMagnetThickness'),
      p('adaptiveNutBetweenGrapplerFactor'), p('adaptiveNutShaftToGrapplerPad'), 0,
      grapplerDistance, info.offset, threadLayout.threadStartDistance, motion, side,
      p('launcherMassDriverScrewThreadTaperRatio'), screwFlightMaterial(params))
  }
  let padGeometry
  const screws = []
  try {
    if (sample.faceMix === 0) padGeometry = build(-1)
    else if (sample.faceMix === 1) padGeometry = build(1)
    else {
      const rear = build(-1)
      let front
      try {
        front = build(1)
        padGeometry = blendGrapplerGeometry(rear, front, sample.faceMix)
      }
      finally { rear.dispose(); front?.dispose() }
    }
    padGeometry.computeVertexNormals()
    const lift = sample.pose.lift * p('adaptiveNutGrapplerPadLiftAwayDistance')
    const pitchAngle = Math.atan(sample.threadPitch)
    const contactSide = 2 * sample.faceMix - 1
    const liftTheta = -contactSide * lift / sample.offset.r * Math.sin(pitchAngle)
    const liftY = contactSide * lift * Math.cos(pitchAngle)
    const radialActuation = (p('launcherMassDriverScrewThreadRadius') - p('launcherMassDriverScrewShaftOuterRadius')) *
      (1 + p('adaptiveNutGrapplerClearanceFactor'))
    for (const section of screwSections(includeScrews ? screwWindow : null, threadLayout)) {
      const centre = (section.start + section.end) / 2, length = section.end - section.start
      // At low speed the same two-metre window spans many turns. Bound the chord
      // error so a coarse screw mesh does not appear to detach from an exact pad.
      const sweep = Math.abs(sample.contact.phaseAt(section.end) - sample.contact.phaseAt(section.start))
      const angularStep = Math.sqrt(8 * 0.000025 / sample.contact.tip)
      const segments = Math.min(4096, Math.max(64, Math.ceil(sweep / angularStep)))
      const geometry = createEngineeringScrewGeometry(params, sample.contact, centre, length, section.starts, segments)
      screws.push({ geometry, y: centre - (sample.distance + sample.slotDistance), centre, length, starts: section.starts })
    }
    return { padGeometry,
      padRadius: sample.offset.r + sample.pose.raise * radialActuation,
      padY: sample.offset.y + liftY - sample.slotDistance,
      padAngle: sample.pose.alpha + liftTheta,
      padTwist: -sample.pose.neutral * padSlant(padGeometry), screws }
  }
  catch (error) {
    padGeometry?.dispose()
    for (const screw of screws) screw.geometry.dispose()
    throw error
  }
}
