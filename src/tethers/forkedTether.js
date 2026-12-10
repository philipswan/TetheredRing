import { Vector3 } from 'three'

// The ring's whenToForkVertically counts backwards from the attachment end, whereas
// tree levels count forwards from the trunk. Share this conversion with tube suspension.
export function ringEndForkLevel(levels, whenToForkVertically) {
  return levels + 1 - Math.max(1, Math.min(Math.max(1, levels), Math.round(whenToForkVertically)))
}

// A fan attaches to actual curve samples, not a tangent line approximating those curves.
// Each lateral fork halves its interval; curveLevel also fans out to every supplied curve.
// Merged levels keep their represented strand count for distant-view coverage and sizing.
export function curveForkTree({ curves, levels = 0, curveLevel = 1, mergeLevels = 0, mergeCurves = false, preserveCurves = false, count = 2 ** levels }) {
  if (!curves?.length || !Number.isInteger(levels) || levels < 0 || levels > 12) throw new RangeError('Invalid tether fan')
  if (!Number.isInteger(count) || count < 1 || count > 2 ** levels) throw new RangeError('Invalid tether attachment count')
  const leaves = curves.map((curve, curveIndex) => Array.from({ length: count }, (_, index) => {
    const parameter = (index + 0.5) / count
    return { point: curve.getPointAt(parameter).clone(), curve, curveIndex, parameter }
  }))
  const total = curves.length * count
  function node(first, size, indices, depth, strands) {
    const targets = indices.flatMap(k => leaves[k].slice(first, first + size))
    const target = targets.reduce((sum, a) => sum.add(a.point), new Vector3()).divideScalar(targets.length)
    const result = { target, fraction: targets.length / total / strands, strands, children: [] }
    if (depth === levels) {
      if (targets.length === 1) result.attachment = targets[0]
      else if (levels === 0 && !mergeCurves) {
        result.children = targets.map(attachment => ({ target: attachment.point.clone(), fraction: 1 / total, strands: 1, children: [], attachment }))
      }
      return result
    }
    const vertical = depth + 1 === curveLevel && indices.length > 1
    const merged = depth >= levels - mergeLevels
    const mergeAcrossCurves = vertical && (mergeCurves || (merged && !preserveCurves))
    const groups = vertical && !mergeAcrossCurves ? indices.map(k => [k]) : [indices]
    const ranges = merged ? [[first, size]] : size > 1 ? [[first, Math.floor(size / 2)], [first + Math.floor(size / 2), Math.ceil(size / 2)]] : [[first, size]]
    const multiplier = (merged && size > 1 ? 2 : 1) * (mergeAcrossCurves ? indices.length : 1)
    for (const group of groups) for (const [a, n] of ranges) result.children.push(node(a, n, group, depth + 1, strands * multiplier))
    return result
  }
  return node(0, count, curves.map((_, i) => i), 0, 1)
}

// Shared tether geometry for ring tethers, moorings and tube suspension. path(t) defines the
// unbranched catenary in any coordinate system; project converts that system to Cartesian points.
// Each end independently supplies a curveForkTree and optional forkAt(depth), in [0,1]. With
// both ends forked the fans grow outwards from join; with one fan the trunk starts at the other end.
// The returned strips carry their exact junctions, endpoint curve/parameter, area fraction and
// represented strand count. Renderers retain ownership of materials, LOD, stress and terrain logic.
export function forkedTether({ path, start, end, segments = 32, join = 0.5, project = p => p, includeCoordinates = false }) {
  if (!Number.isInteger(segments) || segments < 1 || !(join > 0 && join < 1)) throw new RangeError('Invalid tether sampling')
  const strips = []
  const both = start && end
  function fan(config, endpoint, origin) {
    const baseEnd = path(endpoint)
    const forkAt = config.forkAt ?? (depth => 1 - 2 ** (-depth - 1))
    function grow(node, from, base, depth, parent = null) {
      const target = node.target.clone().sub(baseEnd)
      const to = node.children.length ? origin + (endpoint - origin) * forkAt(depth) : endpoint
      if (node.children.length && Math.abs(endpoint - to) < 1e-12) throw new RangeError('A fork must precede its attachments')
      if ((to - from) * (endpoint - origin) < -1e-12 || (endpoint - to) * (endpoint - origin) < -1e-12) throw new RangeError('Tether forks must progress towards their attachment curves')
      const at = t => base.clone().lerp(target, (t - from) / (endpoint - from))
      const parameters = [from]
      const first = Math.floor(Math.min(from, to) * segments) + 1
      const last = Math.ceil(Math.max(from, to) * segments) - 1
      for (let i = first; i <= last; i++) {
        const t = i / segments
        if (t > Math.min(from, to) + 1e-12 && t < Math.max(from, to) - 1e-12) parameters.push(t)
      }
      parameters.push(to)
      parameters.sort((a, b) => endpoint === 1 ? a - b : b - a)
      const coordinates = parameters.map(t => path(t).clone().add(at(t)))
      const points = coordinates.map(p => project(p.clone()))
      const index = strips.length
      strips.push({ parent, points, coordinates: includeCoordinates ? coordinates : undefined, parameters, fraction: node.fraction, strands: node.strands, attachment: node.attachment, end: endpoint, isTrunk: depth === 0 })
      for (const child of node.children) grow(child, to, at(to), depth + 1, index)
    }
    grow(config.tree, origin, new Vector3(), 0)
  }
  if (start) fan(start, 0, both ? join : 1)
  if (end) fan(end, 1, both ? join : 0)
  if (!start && !end) {
    const parameters = Array.from({ length: segments + 1 }, (_, i) => i / segments)
    strips.push({ points: parameters.map(t => project(path(t))), parameters, fraction: 1, strands: 1, isTrunk: true })
  }
  return strips
}
