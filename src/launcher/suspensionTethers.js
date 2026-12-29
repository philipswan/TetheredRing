import { stationaryRingAttachmentCurves } from '../ring/stationaryRingAttachmentCurves.js'
import * as THREE from 'three'
import { curveForkTree, forkedTether, ringEndForkLevel } from '../tethers/forkedTether.js'

// At 2x overlap each fan spans from the previous trunk to the next, so every tube location hangs from
// two independent stations. `spacing` may be a number or a function of distance along the tube
// (m -> m), so trunks can crowd together where the cables are short; shorter spans also need fewer
// fork levels to reach the same attachmentSpacing. At the default 1 km spacing a full fan has
// 512 attachment points at 1000/256 m, on EACH end (and on each stationary ring above).
// Partial end fans are clipped to the tube rather than clamping repeated leaves to one point.
export function suspensionLayout(length, spacing = 1000, attachmentSpacing = 1000 / 256, overlap = 2) {
  const spacingAt = typeof spacing === 'function' ? spacing : () => spacing
  if (!(length > 0 && attachmentSpacing > 0) || overlap !== 2) throw new RangeError('Invalid suspension layout (requires 2x overlap)')
  const positions = [0]
  while (positions.at(-1) < length) {
    const step = spacingAt(positions.at(-1))
    if (!(step > 0)) throw new RangeError('Invalid suspension layout (requires 2x overlap)')
    positions.push(Math.min(length, positions.at(-1) + step))
  }
  const stations = []
  for (let i = 0; i < positions.length; i++) {
    const start = positions[Math.max(0, i - 1)], end = positions[Math.min(positions.length - 1, i + 1)]
    if (end <= start) continue
    // curveForkTree supports up to 12 fork levels; a wider span gets coarser attachments instead.
    const count = Math.min(2 ** 12, Math.max(1, Math.ceil((end - start) / attachmentSpacing)))
    stations.push({ distance: positions[i], start, end, count, levels: Math.ceil(Math.log2(count)) })
  }
  return stations
}

// Builds the two independently forked ends for one station. Curve objects and leaf parameters are
// retained in each branch's attachment record so tests can verify exact curve incidence.
export function suspensionBranches({ tubeCurve, ringCurves, ringLength, ringPosition, station, tubeRadius = 0, mergeLevels = 0, whenToForkVertically = 2 }) {
  const length = tubeCurve.getLength(), middle = (station.start + station.end) / 2
  const tube = { getPointAt: u => {
    const at = (station.start + u * (station.end - station.start)) / length
    return tubeCurve.getPointAt(at).addScaledVector(tubeCurve.getNormalAt(at), tubeRadius)
  } }
  const upper = ringCurves.map(curve => ({ getPointAt: u => curve.getPointAt(ringPosition + (station.start + u * (station.end - station.start) - station.distance) / ringLength) }))
  const lowerCenter = tube.getPointAt(0.5), upperCenter = upper.reduce((p, curve) => p.add(curve.getPointAt(0.5)), new THREE.Vector3()).divideScalar(upper.length)
  // A taut suspension spine. Fork offsets follow the real, curved attachment geometry at both ends.
  // As for the ring tethers: binary forks spread load along the ring, then one
  // selected stage also splits n ways across the stationary rings (2*n children).
  // Keep that n-way fan even when distant LODs merge the binary forks.
  const branches = forkedTether({
    path: t => lowerCenter.clone().lerp(upperCenter, t), segments: 16,
    start: { tree: curveForkTree({ curves: [tube], levels: station.levels, count: station.count, mergeLevels }) },
    end: { tree: curveForkTree({ curves: upper, levels: station.levels, count: station.count, mergeLevels, curveLevel: ringEndForkLevel(station.levels, whenToForkVertically), preserveCurves: true }) },
  })
  return { branches, origin: lowerCenter.clone().lerp(upperCenter, 0.5), extent: lowerCenter.distanceTo(upperCenter) / 2 + station.end - middle }
}


// Shared physical station/attachment plan for rendering and engineering costs.
export function planTubeSuspension({params,tubeCurve,mainRingCurve,crv,ringToPlanet}) {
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

  const supported=stations.flatMap(station=>{
    const point=tubeCurve.getPointAt(station.distance/tubeLength),ringPosition=positionAt(point)
    const ringPoint=ringCurves[0].getPointAt(ringPosition)
    return ringPoint.length()>point.length()?[{station,point,ringPosition,ringPoint}]:[]
  })
  return {stations,supported,ringCurves,ringLength,tubeLength}
}
