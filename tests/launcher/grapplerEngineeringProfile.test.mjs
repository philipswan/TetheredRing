import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Line3 } from 'three'
import { ScrewGeometry } from '../../src/launcher/ScrewGeometry.js'
import { SledGrapplerGeometry, SledGrapplerPlacementInfo } from '../../src/launcher/SledGrapplerGeometry.js'
import { screwFlightMaterial } from '../../src/launcher/screwFlightProfile.js'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { PRESETS, applyPreset } from '../../src/presets/presets.js'
import { virtualAdaptiveNut } from '../../src/launcher/AdaptiveNut.js'
import { virtualMassDriverScrew } from '../../src/launcher/MassDriverScrew.js'
import { engineeringFlightProfile, engineeringFlightFaceAngle, createEngineeringContact,
  createEngineeringPadGeometry, createEngineeringScrewGeometry } from '../../src/launcher/grapplerEngineeringProfile.js'
import { grapplerInterfaceForce } from '../../src/launcher/grapplerStrength.js'

function params() {
  const p = createParameterDefinitions()
  for (const [key, value] of Object.entries({
    launcherMassDriverScrewShaftOuterRadius: 0.228,
    launcherMassDriverScrewThreadRadius: 0.5,
    launcherMassDriverScrewThreadThickness: 0.07,
    launcherMassDriverScrewThreadTaperRatio: 0.25,
    launcherMassDriverScrewRevolutionsPerSecond: 169,
    launcherMassDriverScrewMaterialDensity: 7850,
    launcherMassDriverScrewMaterialYieldStrength: 690e6,
    launcherMassDriverScrewEngineeringFactor: 1.5,
    adaptiveNutShaftToGrapplerPad: 0.172,
  })) p[key].value = value
  return p
}

test('flight taper carries the cumulative centrifugal load with constant thickness near the tip', () => {
  const p = params(), profile = engineeringFlightProfile(p)
  assert.ok(profile.taperStart > profile.root && profile.taperStart < 0.4)
  assert.ok(profile.rootThickness > profile.tipThickness)
  assert.equal(profile.thicknessAt(0.4), profile.tipThickness)
  assert.equal(profile.thicknessAt(0.5), profile.tipThickness)
  const omega = 2 * Math.PI * p.launcherMassDriverScrewRevolutionsPerSecond.value
  for (const radius of [0.228, 0.3, 0.4, 0.49]) {
    const count = 10000, step = (profile.tip - radius) / count
    let integrated = 0
    for (let i = 0; i < count; i++) {
      const r = radius + (i + 0.5) * step
      integrated += p.launcherMassDriverScrewMaterialDensity.value * omega ** 2 * profile.thicknessAt(r) * r * step
    }
    assert.ok(Math.abs(integrated - profile.loadAt(radius)) / integrated < 1e-7)
    assert.ok(integrated / profile.thicknessAt(radius) <= profile.allowableStress * (1 + 1e-7))
  }
})

test('rotation and material changes recompute the taper; low rotation needs no extra root thickness', () => {
  const p = params(), original = engineeringFlightProfile(p)
  p.launcherMassDriverScrewRevolutionsPerSecond.value *= 1.1
  const faster = engineeringFlightProfile(p)
  assert.ok(faster.rootThickness > original.rootThickness)
  assert.ok(faster.taperStart > original.taperStart)
  p.launcherMassDriverScrewRevolutionsPerSecond.value = 1
  assert.equal(engineeringFlightProfile(p).rootThickness, original.tipThickness)
  p.launcherMassDriverScrewMaterialDensity.value = 0
  assert.throws(() => engineeringFlightProfile(p), /requires positive/)
})

test('every preset supplies its own shared flight material and rebuilds geometry after material edits', () => {
  for (const { id } of PRESETS) {
    const definitions = createParameterDefinitions()
    applyPreset(id, definitions, {})
    const p = new ParameterStore(definitions).derived
    const material = screwFlightMaterial(p), profile = engineeringFlightProfile(p)
    const value = key => p[key].value
    const screw = new ScrewGeometry(0.1, profile.root, value('launcherMassDriverScrewShaftInnerRadius'),
      profile.tip, value('launcherMassDriverScrewThreadThickness'), value('launcherMassDriverScrewThreadTaperRatio'),
      2, 1000000, value('launcherMassDriver1InitialVelocity'), value('adaptiveNutBodyLength') / 2,
      value('launcherMassDriverScrewRevolutionsPerSecond'), value('launchVehicleMassDriverForwardAcceleration'),
      3, 1, 12, 512, -Infinity, null, structuredClone(material))
    try {
      assert.ok(screw.parameters.profileRadii.length >= 2, `${id}: centrifugal profile not enabled`)
      assert.ok([...screw.getAttribute('position').array].every(Number.isFinite), `${id}: invalid screw vertices`)
      const signature = virtualMassDriverScrew.signatureOf(p), padSignature = virtualAdaptiveNut.signatureOf(p)
      p.launcherMassDriverScrewMaterialDensity.value *= 1.01
      assert.notEqual(virtualMassDriverScrew.signatureOf(p), signature, `${id}: screw material must invalidate geometry`)
      assert.notEqual(virtualAdaptiveNut.signatureOf(p), padSignature, `${id}: pad material must invalidate geometry`)
    }
    finally { screw.dispose() }
  }
})

test('isolated and main force calculations use the same symmetric flight faces', () => {
  const p = params(), radius = 0.45, speed = 5500
  for (const r of [0.228, 0.3, 0.4, 0.5]) {
    assert.equal(engineeringFlightFaceAngle(p, r, speed, -1), -engineeringFlightFaceAngle(p, r, speed, 1))
  }
  const legacy = grapplerInterfaceForce(p, { forwardForce: 1000, speed, radius })
  assert.ok(legacy.z < 0)
  const drive = grapplerInterfaceForce(p, { forwardForce: 1000, speed, radius,
    faceAngleAt: r => engineeringFlightFaceAngle(p, r, speed, -1) })
  const brake = grapplerInterfaceForce(p, { forwardForce: -1000, speed, radius,
    faceAngleAt: r => engineeringFlightFaceAngle(p, r, speed, 1) })
  assert.ok(drive.x > 0 && brake.x < 0)
  assert.ok(drive.z < 0 && brake.z < 0)
  assert.equal(drive.y, 0)
  assert.equal(Math.abs(brake.y), 0)
  assert.ok(legacy.distanceTo(drive) < 1e-10)
})

test('main launcher pads follow both approved flight faces at every contact rib', () => {
  const p = params(), value = key => p[key].value
  for (const rps of [169, 200]) for (const side of [-1, 1]) {
    p.launcherMassDriverScrewRevolutionsPerSecond.value = rps
    const material = screwFlightMaterial(p), contact = createEngineeringContact(p, 5500, 32)
    const body = value('adaptiveNutBodyLength'), length = value('adaptiveNutGrapplerLength')
    const count = value('adaptiveNutNumGrapplers'), a = value('launchVehicleMassDriverForwardAcceleration')
    const v0 = value('launcherMassDriver1InitialVelocity'), starts = 8, radialSegments = 3
    const distance = (5500 ** 2 - v0 ** 2) / (2 * a), slot = (body - length) / 2 + 32 * length / count
    const common = [contact.root, contact.tip, value('launcherMassDriverScrewThreadThickness'), starts, rps,
      a, v0, body / 2, distance, length, count, value('adaptiveNutGrapplerMagnetThickness'),
      value('adaptiveNutBetweenGrapplerFactor'), value('adaptiveNutShaftToGrapplerPad'), 0]
    const info = new SledGrapplerPlacementInfo(...common, 0.5, 0.5, [0, 0], -Infinity, null, side, 0.25, material)
    info.generatePlacementInfo(slot, 0.01)
    const pad = new SledGrapplerGeometry(...common, slot, info.offset, -Infinity, null, side, 0.25, material)
    try {
      const positions = pad.getAttribute('position')
      for (let rib = 0; rib < 9; rib++) for (const corner of pad.parameters.contactCorners) {
        const point = new Vector3().fromBufferAttribute(positions, rib * pad.parameters.ringWidth + corner)
          .add(new Vector3(0, 0, info.offset.r)).applyAxisAngle(new Vector3(0, 1, 0), -info.offset.θ)
        point.y += info.offset.y
        const screw = new ScrewGeometry(0.01, contact.root, 0, contact.tip, value('launcherMassDriverScrewThreadThickness'),
          0.25, starts, distance + point.y, v0, body / 2, rps, a, radialSegments, 1, 12, 512, -Infinity, null, material)
        try {
          const vertices = screw.getAttribute('position'), target = new Vector3(point.x, -0.005, point.z)
          const n = screw.parameters.profileRadii.length, flightVertices = screw.parameters.flightVertices
          let gap = Infinity
          for (let flight = 0; flight < starts; flight++) for (let edge = 0; edge < n - 1; edge++) {
            const index = flight * (flightVertices + radialSegments + 1) + (side > 0 ? 2 * n : 0) + 2 * edge
            const line = new Line3(new Vector3().fromBufferAttribute(vertices, index), new Vector3().fromBufferAttribute(vertices, index + 1))
            gap = Math.min(gap, target.distanceTo(line.closestPointToPoint(target, true, new Vector3())))
          }
          assert.ok(gap < 0.00005, `Main pad ${side}, ${rps} rev/s, rib ${rib}: contact gap ${gap} m`)
        }
        finally { screw.dispose() }
      }
    }
    finally { pad.dispose() }
  }
})

test('main screw solid and hollow ends retain outward planar caps with axial normals', () => {
  const p = params(), material = screwFlightMaterial(p), contact = createEngineeringContact(p, 5500, 32)
  for (const inner of [0, 0.15]) {
    const screw = new ScrewGeometry(3, contact.root, inner, contact.tip, 0.07, 0.25, 8, contact.centre,
      p.launcherMassDriver1InitialVelocity.value, p.adaptiveNutBodyLength.value / 2, 169,
      p.launchVehicleMassDriverForwardAcceleration.value, 3, 1, 12, 512, -Infinity, null, material)
    try {
      const positions = screw.getAttribute('position'), normals = screw.getAttribute('normal')
      let capTriangles = 0
      for (let offset = 0; offset < screw.index.count; offset += 3) {
        const ids = [0, 1, 2].map(i => screw.index.getX(offset + i))
        const y = positions.getY(ids[0])
        if (Math.abs(Math.abs(y) - 1.5) > 1e-6 || ids.some(i => Math.abs(positions.getY(i) - y) > 1e-6)) continue
        const { normal } = triangle(screw, offset)
        if (normal.lengthSq() < 1e-20) continue
        assert.ok(normal.y * y > 0, `Main screw end triangle ${offset / 3} faces inward`)
        for (const i of ids) {
          assert.ok(Math.abs(normals.getX(i)) < 1e-6 && Math.abs(normals.getZ(i)) < 1e-6 &&
            Math.abs(normals.getY(i) - Math.sign(y)) < 1e-6, 'Main screw cap normal must stay axial')
        }
        capTriangles++
      }
      assert.ok(capTriangles > 0)
      assert.ok([...positions.array].every(Number.isFinite))
      assert.equal(screw.getAttribute('uv').count, positions.count)
    }
    finally { screw.dispose() }
  }
})

test('profile meshes remain finite and pad thickness is retained on both selected faces', () => {
  const p = params(), contact = createEngineeringContact(p, 5500, 32)
  for (const side of [-1, 1]) {
    const { geometry, offset } = createEngineeringPadGeometry(p, contact, side)
    const screw = createEngineeringScrewGeometry(p, contact, offset.y, 3, 8)
    try {
      assert.ok([...geometry.getAttribute('position').array].every(Number.isFinite))
      assert.ok([...screw.getAttribute('position').array].every(Number.isFinite))
      const positions = geometry.getAttribute('position')
      const a = side < 0 ? 0 : 3, b = side < 0 ? 3 : 0
      const thickness = Math.hypot(positions.getX(a) - positions.getX(b),
        positions.getY(a) - positions.getY(b), positions.getZ(a) - positions.getZ(b))
      assert.ok(Math.abs(thickness - p.adaptiveNutGrapplerMagnetThickness.value) < 1e-6)
    }
    finally { geometry.dispose(); screw.dispose() }
  }
})

function triangle(geometry, offset) {
  const positions = geometry.getAttribute('position'), indices = geometry.index
  const points = [0, 1, 2].map(i => new Vector3().fromBufferAttribute(positions, indices.getX(offset + i)))
  return {
    normal: points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])),
    centre: points.reduce((sum, point) => sum.add(point), new Vector3()).multiplyScalar(1 / 3),
  }
}

test('isolated screw flight faces, shaft, tips and both end caps face outward', () => {
  const p = params(), contact = createEngineeringContact(p, 5500, 32)
  const segments = 2, starts = 8
  const screw = createEngineeringScrewGeometry(p, contact, contact.centre, 3, starts, segments)
  try {
    const { radialSamples: count, verticesPerFlight } = screw.parameters
    const width = starts * verticesPerFlight
    const sides = segments * width * 6
    for (let offset = 0; offset < screw.index.count; offset += 3) {
      const { normal, centre } = triangle(screw, offset)
      if (normal.lengthSq() < 1e-20) continue
      let outward
      if (offset >= sides) outward = normal.y * ((offset - sides) % 6 === 0 ? -1 : 1)
      else {
        const edge = Math.floor(offset / 6) % verticesPerFlight
        if (edge < count - 1) outward = -normal.y
        else if (edge >= count && edge < 2 * count - 1) outward = normal.y
        else outward = normal.x * centre.x + normal.z * centre.z
      }
      assert.ok(outward > 0, `Screw triangle ${offset / 3} faces inward`)
    }
  }
  finally { screw.dispose() }
})

test('screw ends are planar with flat axial normals and sharp edges against the side walls', () => {
  const p = params()
  for (const rps of [169, 200]) {
    p.launcherMassDriverScrewRevolutionsPerSecond.value = rps
    const contact = createEngineeringContact(p, 5500, 32)
    const segments = 4, length = 3, starts = 8
    const screw = createEngineeringScrewGeometry(p, contact, contact.centre, length, starts, segments)
    try {
      const positions = screw.getAttribute('position'), normals = screw.getAttribute('normal')
      const width = starts * screw.parameters.verticesPerFlight
      const sides = segments * width * 6
      const sideVertices = new Set(Array.from({ length: sides }, (_, i) => screw.index.getX(i)))
      for (let offset = sides; offset < screw.index.count; offset += 3) {
        const direction = (offset - sides) % 6 === 0 ? -1 : 1
        for (let corner = 0; corner < 3; corner++) {
          const index = screw.index.getX(offset + corner)
          assert.ok(Math.abs(positions.getY(index) - direction * length / 2) < 1e-6)
          assert.ok(Math.abs(normals.getX(index)) < 1e-6 && Math.abs(normals.getZ(index)) < 1e-6 &&
            Math.abs(normals.getY(index) - direction) < 1e-6, 'End-cap lighting normal must be axial')
          assert.ok(!sideVertices.has(index), 'End caps must not share smoothed normals with side walls')
        }
      }
    }
    finally { screw.dispose() }
  }
})

test('both pad faces, radial edges and end caps face away from the pad interior', () => {
  const p = params()
  for (const rps of [169, 200]) for (const side of [-1, 1]) {
    p.launcherMassDriverScrewRevolutionsPerSecond.value = rps
    const contact = createEngineeringContact(p, 5500, 32)
    const { geometry, offset: pose } = createEngineeringPadGeometry(p, contact, side)
    try {
      const { ringWidth: width, contactCorners } = geometry.parameters
      const vertices = geometry.getAttribute('position')
      const point = index => new Vector3().fromBufferAttribute(vertices, index)
      const contactSet = new Set(contactCorners)
      const centreAt = rib => Array.from({ length: width }, (_, i) => point(rib * width + i))
        .reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / width)
      const longitudinal = centreAt(8).sub(centreAt(0))
      const sides = 8 * width * 6
      for (let offset = 0; offset < geometry.index.count; offset += 3) {
        const { normal, centre } = triangle(geometry, offset)
        if (normal.lengthSq() < 1e-20) continue
        let outward
        if (offset >= sides) {
          // Non-centred caps append one aft and one forward triangle per polygon edge.
          outward = normal.dot(longitudinal) * ((offset - sides) % 6 === 0 ? -1 : 1)
        }
        else {
          const rib = Math.floor(offset / (width * 6)), edge = Math.floor(offset / 6) % width
          const next = (edge + 1) % width
          if (contactSet.has(edge) === contactSet.has(next)) {
            const face = point(rib * width + edge).add(point(rib * width + next))
            const opposite = point(rib * width + width - 1 - edge).add(point(rib * width + width - 1 - next))
            outward = normal.dot(face.sub(opposite))
          }
          else {
            const radial = new Vector3(centre.x, 0, centre.z + pose.r)
            const inner = edge === contactCorners[0] || next === contactCorners[0]
            outward = normal.dot(radial) * (inner ? -1 : 1)
          }
        }
        assert.ok(outward > 0, `Pad ${side}, ${rps} rev/s, triangle ${offset / 3} faces inward`)
      }
    }
    finally { geometry.dispose() }
  }
})
