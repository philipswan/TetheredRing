import { Vector3 } from 'three'
import { offset_r, offset_y } from './ringGeometry.js'

// The same centerline offsets and vertical stack as RingInstancedLayer.offsetPoint/update.
// The returned curves are in planet coordinates, including the ring's actual transform.
export function stationaryRingAttachmentCurves(params, crv, mainRingCurve, ringToPlanet) {
  const dr = offset_r(params.mainRingOutwardOffset.value, params.mainRingUpwardOffset.value, crv.currentEquivalentLatitude)
  const dy = offset_y(params.mainRingOutwardOffset.value, params.mainRingUpwardOffset.value, crv.currentEquivalentLatitude)
  const count = params.numMainRings.value, spacing = params.mainRingSpacing.value
  return Array.from({ length: count }, (_, k) => ({
    getPointAt(u) {
      const wrapped = ((u % 1) + 1) % 1, t = mainRingCurve.getUtoTmapping(wrapped), angle = 2 * Math.PI * t
      return mainRingCurve.getPoint(t, new Vector3()).add(new Vector3(dr * Math.cos(angle), dy + (k - (count - 1) / 2) * spacing, dr * Math.sin(angle))).applyMatrix4(ringToPlanet)
    },
  }))
}
