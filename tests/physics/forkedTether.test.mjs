import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, CatmullRomCurve3, Group } from 'three'
import { curveForkTree, forkedTether } from '../../src/tethers/forkedTether.js'
import { suspensionLayout, suspensionBranches } from '../../src/launcher/suspensionTethers.js'
import { TetherGeometry } from '../../src/ring/tethers.js'
import { commonRingVariables, commonTetherVariables } from '../../src/ring/ringGeometry.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { getPlanetSpec } from '../../src/physics/planets.js'

const curve = (y, bend = 0) => ({ getPointAt: u => new Vector3(100 * u, y, bend * Math.sin(u * Math.PI)) })
function checkJunctions(branches) {
  for (let i = 0; i < branches.length; i++) {
    const parent = branches[i], children = branches.filter(b => b.parent === i)
    if (!children.length) continue
    for (const child of children) assert.ok(child.points[0].distanceTo(parent.points.at(-1)) < 1e-8, 'fork is continuous')
    assert.ok(Math.abs(children.reduce((s, b) => s + b.fraction * b.strands, 0) - parent.fraction * parent.strands) < 1e-10, 'area is conserved at each fork')
  }
}
function checkAttachments(branches) {
  const leaves = branches.filter(b => b.attachment)
  for (const leaf of leaves) assert.ok(leaf.points.at(-1).distanceTo(leaf.attachment.curve.getPointAt(leaf.attachment.parameter)) < 1e-8, 'leaf terminates exactly on its attachment curve')
  return leaves
}

test('one tether independently forks onto curved attachments at both ends', () => {
  const bottom = [curve(0, 25)], top = [curve(1000, 40), curve(1010, 50)]
  const branches = forkedTether({
    path: t => new Vector3(50, 1005 * t, 0), segments: 32,
    start: { tree: curveForkTree({ curves: bottom, levels: 2 }), forkAt: d => 1 - 0.7 ** (d + 1) },
    end: { tree: curveForkTree({ curves: top, levels: 3, curveLevel: 2 }), forkAt: d => 1 - 0.4 ** (d + 1) },
  })
  checkJunctions(branches)
  const leaves = checkAttachments(branches)
  assert.equal(leaves.filter(b => b.end === 0).length, 4)
  assert.equal(leaves.filter(b => b.end === 1).length, 16)
  assert.equal(new Set(leaves.map(b => b.attachment.curve)).size, 3)
  const roots = branches.filter(b => b.parent === null)
  assert.ok(roots[0].points[0].distanceTo(roots[1].points[0]) < 1e-10)
  assert.notEqual(roots[0].parameters.at(-1), 1 - roots[1].parameters.at(-1), 'fork timing differs by end')
})

test('one-ended fans and merged LOD strands preserve load distribution', () => {
  const curves = [curve(1000), curve(1010), curve(1020)]
  for (const mergeLevels of [0, 1, 2, 3]) {
    const branches = forkedTether({ path: t => new Vector3(50, 1010 * t, 0), end: {
      tree: curveForkTree({ curves, levels: 3, curveLevel: 2, mergeLevels, mergeCurves: mergeLevels > 0 }),
    } })
    checkJunctions(branches)
    const leaves = branches.filter((_, i) => !branches.some(b => b.parent === i))
    assert.ok(Math.abs(leaves.reduce((s, b) => s + b.fraction * b.strands, 0) - 1) < 1e-12)
    if (mergeLevels === 0) assert.equal(checkAttachments(branches).length, 24)
  }
})

test('suspension has two independent paths at every tube location, 1 km trunks and 3.90625 m attachments', () => {
  const stations = suspensionLayout(10500)
  for (let x = 1; x < 10500; x += 17) assert.equal(stations.filter(s => s.start < x && x < s.end).length, 2, `coverage at ${x}`)
  for (let i = 1; i < stations.length - 1; i++) assert.equal(stations[i].distance - stations[i - 1].distance, 1000)
  const station = stations.find(s => s.distance === 5000)
  assert.equal(station.count, 512)
  assert.equal((station.end - station.start) / station.count, 1000 / 256)
  const tubeCurve = new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(5500, 1500, 300), new Vector3(11000, 3000, 0)])
  tubeCurve.getNormalAt = () => new Vector3(0, 1, 0)
  const ringCurves = [curve(32000, 100), curve(32010, 100), curve(32020, 100)]
  const { branches } = suspensionBranches({ tubeCurve, ringCurves, ringLength: 100000, ringPosition: 0.2, station, tubeRadius: 5 })
  checkJunctions(branches)
  const leaves = checkAttachments(branches)
  assert.equal(leaves.filter(b => b.end === 0).length, 512)
  assert.equal(leaves.filter(b => b.end === 1).length, 1536)
  assert.equal(new Set(leaves.filter(b => b.end === 1).map(b => b.attachment.curve)).size, 3)
})

test('clipped suspension fans have unique curve attachments at both finite tube ends', () => {
  const tubeCurve = { getLength: () => 10500, getPointAt: u => new Vector3(u * 10500, 0, 0), getNormalAt: () => new Vector3(0, 1, 0) }
  const stations = suspensionLayout(10500)
  for (const station of [stations[0], stations.at(-2), stations.at(-1)]) {
    const { branches } = suspensionBranches({ tubeCurve, ringCurves: [curve(32000)], ringLength: 100000, ringPosition: 0.5, station })
    checkJunctions(branches)
    const bottom = checkAttachments(branches).filter(b => b.end === 0)
    assert.equal(bottom.length, station.count)
    assert.equal(new Set(bottom.map(b => b.points.at(-1).x.toFixed(8))).size, station.count)
    for (const b of bottom) assert.ok(b.points.at(-1).x > 0 && b.points.at(-1).x < 10500)
  }
})

test('suspension spacing can track the local cable length, with less forking for shorter spans', () => {
  // Cable length shrinks from 30 km to 1 km along the tube; spacing follows it (with a floor).
  const cableLength = d => 30000 - d * 29000 / 10000
  const stations = suspensionLayout(10000, d => Math.max(62.5, 0.17 * cableLength(d)), 1000 / 256)
  for (let x = 1; x < 10000; x += 7) assert.equal(stations.filter(s => s.start < x && x < s.end).length, 2, `coverage at ${x}`)
  for (let i = 2; i < stations.length; i++) {
    assert.ok(stations[i].distance - stations[i - 1].distance <= stations[i - 1].distance - stations[i - 2].distance + 1e-9, 'trunks crowd together as the cables shorten')
  }
  assert.ok(stations[1].levels > stations.at(-2).levels, 'shorter spans fork less')
  for (const s of stations) {
    assert.ok(s.levels <= 12 && s.count <= 2 ** s.levels)
    assert.ok((s.end - s.start) / s.count <= 1000 / 256 + 1e-9, 'attachment spacing is preserved')
  }
})

test('stabilization tethers anchor on the ground on both sides at the configured slope and fork onto the tube', async () => {
  const { stabilizationAnchors, stabilizationBranches } = await import('../../src/launcher/stabilizationTethers.js')
  const { geodeticToECEF, ecefToGeodetic } = await import('../../src/physics/geodesy.js')
  const ellipsoid = getPlanetSpec('Earth').ellipsoid
  // A roughly straight tube at 10 km altitude above the equator, with the ground at 500 m.
  const points = [0, 0.025, 0.05, 0.075, 0.1].map(dlon => {
    const p = geodeticToECEF(0, 174 + dlon, 10000, ellipsoid)
    return new Vector3(p.x, p.y, p.z)
  })
  const tubeCurve = new CatmullRomCurve3(points)
  const length = tubeCurve.getLength(), ground = 500
  const station = { distance: length / 2, start: length / 4, end: 3 * length / 4, count: 64, levels: 6 }
  const { point, up, side, legs } = stabilizationAnchors({ tubeCurve, station, ellipsoid, slopeDegrees: 60, heightAt: () => ground })
  assert.equal(legs.length, 2)
  assert.ok(legs[0].anchor.distanceTo(legs[1].anchor) > 2 * (10000 - ground) / Math.tan(Math.PI / 3) * 0.99, 'anchors on opposite sides')
  for (const leg of legs) {
    const geo = ecefToGeodetic(leg.anchor.x, leg.anchor.y, leg.anchor.z, ellipsoid)
    assert.ok(Math.abs(geo.alt - ground) < 1, 'anchor sits on the ground')
    const chord = point.clone().sub(leg.anchor)
    const rise = chord.dot(up), run = chord.clone().addScaledVector(up, -rise).length()
    assert.ok(Math.abs(rise / run - Math.tan(Math.PI / 3)) < 0.05, 'chord climbs at the configured slope')
    const branches = stabilizationBranches({ tubeCurve, station, leg, up, side, tubeRadius: 2, shape: 2 })
    checkJunctions(branches)
    assert.equal(checkAttachments(branches).length, 64)
    const trunk = branches.find(b => b.isTrunk)
    assert.ok(trunk.points[0].distanceTo(leg.anchor) < 1e-6, 'trunk starts at the anchor')
    // The tether is a catenary: the trunk sags below the straight line between its ends.
    const ends = [trunk.points[0], trunk.points.at(-1)]
    const sag = Math.max(...trunk.points.map(p => {
      const t = p.clone().sub(ends[0]), d = ends[1].clone().sub(ends[0])
      return t.clone().addScaledVector(d, -t.dot(d) / d.lengthSq()).length()
    }))
    assert.ok(sag > 10, 'trunk hangs as a catenary')
  }
})

test('ring tether stress, spool and LOD outputs retain their pre-extraction reference values', () => {
  const store = new ParameterStore(createParameterDefinitions())
  for (const [k, v] of Object.entries({ numForkLevels: 4, numTethers: 16, whenToForkVertically: 2 })) store.set(k, v)
  store.derive()
  const planet = getPlanetSpec('Earth'), crv = new commonRingVariables(planet.ellipsoid.a, 32000, store.derived.equivalentLatitude.value, 1)
  const specs = {}, geometry = new TetherGeometry(planet, crv, new commonTetherVariables(), store.derived, specs, true, false, '', true, new Group(), new Group(), { separateRoots: true })
  assert.equal(geometry.attributes.position.count, 636)
  assert.deepEqual(geometry.mergedForkGeometries.map(g => g.attributes.position.count), [188, 156, 116, 76, 38])
  assert.ok(Math.abs(specs.tetherBranchesLength0.value / 23607925.912884824 - 1) < 1e-12)
  assert.ok(Math.abs(specs.tetherFiberTotalMass.value / 1450740111254.7354 - 1) < 1e-12)
  for (const g of [geometry, ...geometry.mergedForkGeometries]) {
    for (const diameter of g.attributes.diameter.array) assert.ok(Number.isFinite(diameter) && diameter > 0)
    g.dispose()
  }
})

test('partially raised rings retain the original spool clipping and tether volumes', () => {
  const store = new ParameterStore(createParameterDefinitions())
  for (const [k, v] of Object.entries({ numForkLevels: 4, numTethers: 16, whenToForkVertically: 2 })) store.set(k, v)
  store.derive()
  const planet = getPlanetSpec('Earth')
  for (const [raised, count, length, volume] of [[0.5, 636, 23559089.727560215, 23804981.685393978], [0.1, 560, 21100545.84010179, 9234248.441472877]]) {
    const crv = new commonRingVariables(planet.ellipsoid.a, 32000, store.derived.equivalentLatitude.value, raised)
    const specs = {}, geometry = new TetherGeometry(planet, crv, new commonTetherVariables(), store.derived, specs, true, false, '', true, new Group(), new Group())
    assert.equal(geometry.attributes.position.count, count)
    assert.ok(Math.abs(specs.tetherBranchesLength0.value / length - 1) < 1e-12)
    assert.ok(Math.abs(specs.tetherVolume_0.value / volume - 1) < 1e-12)
    for (const g of [geometry, ...geometry.mergedForkGeometries]) g.dispose()
  }
})

test('forks can attach to multiple curves without lateral subdivision', () => {
  const branches = forkedTether({ path: t => new Vector3(50, t * 1010, 0), end: {
    tree: curveForkTree({ curves: [curve(1000), curve(1020)], levels: 0 }),
  } })
  assert.equal(checkAttachments(branches).length, 2)
  checkJunctions(branches)
})

test('stationary-ring attachment curves match the renderer offsets, stack and planet transform', async () => {
  const { stationaryRingAttachmentCurves } = await import('../../src/ring/stationaryRingAttachmentCurves.js')
  const { RingInstancedLayer } = await import('../../src/ring/RingInstancedLayer.js')
  const { tetheredRingSystem } = await import('../../src/ring/tetheredRingSystem.js')
  const { offset_r, offset_y } = await import('../../src/ring/ringGeometry.js')
  const store = new ParameterStore(createParameterDefinitions())
  store.set('mainRingOutwardOffset', 2); store.set('mainRingUpwardOffset', -3); store.derive()
  const p = store.derived, planet = getPlanetSpec('Earth')
  const ring = new tetheredRingSystem(p, {}, planet, { locationSpec: { buildLat: 14.5377333444, finalLat: 14.5377333444, buildLon: 186.5737977816, finalLon: 186.5737977816 } }, 0, false, '')
  const transform = ring.getMesh().matrixWorld
  const curves = stationaryRingAttachmentCurves(p, ring.crv, ring.mainRingCurve, transform)
  const layer = { dr: offset_r(2, -3, ring.crv.currentEquivalentLatitude), dy: offset_y(2, -3, ring.crv.currentEquivalentLatitude) }
  for (const u of [0, 0.123, 0.76, 0.999]) for (let k = 0; k < curves.length; k++) {
    const t = ring.mainRingCurve.getUtoTmapping(u)
    const expected = RingInstancedLayer.prototype.offsetPoint.call(layer, ring.mainRingCurve, t, new Vector3())
    expected.y += (k - (curves.length - 1) / 2) * p.mainRingSpacing.value
    expected.applyMatrix4(transform)
    assert.ok(expected.distanceTo(curves[k].getPointAt(u)) < 1e-6)
  }
})
