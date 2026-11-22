import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { createEngineeringContact, createEngineeringPadGeometry } from '../../src/launcher/grapplerEngineeringProfile.js'
import { blendGrapplerGeometry } from '../../src/launcher/SledGrapplerGeometry.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { createGrapplerPlaybackGeometry } from '../../src/launcher/grapplerPlaybackGeometry.js'

const definitions = createParameterDefinitions()
applyPreset('toMarsHawaii', definitions, {})
const params = new ParameterStore(definitions).derived
const middle = Math.floor(params.adaptiveNutNumGrapplers.value / 2)

function checkSurfaceNormals(geometry) {
  const width = geometry.parameters.ringWidth, sides = 8 * width * 6
  const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal')
  const surfaces = new Map(), belongsTo = new Map()
  for (let offset = 0; offset < geometry.index.count; offset += 3) {
    const edge = Math.floor(offset / 6) % width
    const surface = offset >= sides ? ((offset - sides) % 6 === 0 ? 'aft cap' : 'forward cap')
      : edge === width / 2 - 1 ? 'outer wall' : edge === width - 1 ? 'inner wall'
        : edge < width / 2 ? 'face one' : 'face two'
    const ids = [0, 1, 2].map(corner => geometry.index.getX(offset + corner))
    const points = ids.map(index => new Vector3().fromBufferAttribute(positions, index))
    const triangleNormal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0]))
    if (triangleNormal.lengthSq() < 1e-20) continue
    triangleNormal.normalize()
    surfaces.set(surface, true)
    for (const index of ids) {
      const previous = belongsTo.get(index)
      assert.ok(previous === undefined || previous === surface,
        `${surface} shares a lighting normal with ${previous}`)
      belongsTo.set(index, surface)
      const normal = new Vector3().fromBufferAttribute(normals, index)
      assert.ok(Math.abs(normal.length() - 1) < 1e-6, `${surface} normal must be a unit vector`)
      assert.ok(normal.dot(triangleNormal) > 0.98,
        `${surface} shading normal must follow its own surface, dot=${normal.dot(triangleNormal)}`)
    }
  }
  assert.equal(surfaces.size, 6)
}

test('pad faces, thin edge walls and end caps keep separate lighting normals on both screw faces', () => {
  for (const speed of [200, 5500, params.launcherMassDriverExitVelocity.value]) {
    const contact = createEngineeringContact(params, speed, middle)
    const faces = [-1, 1].map(side => createEngineeringPadGeometry(params, contact, side).geometry)
    try {
      for (const face of faces) checkSurfaceNormals(face)
      for (const mix of [0.25, 0.5, 0.75]) {
        const blend = blendGrapplerGeometry(...faces, mix)
        try { checkSurfaceNormals(blend) }
        finally { blend.dispose() }
      }
    }
    finally { faces.forEach(geometry => geometry.dispose()) }
  }
})

test('launch playback preserves sharp pad edges during drive, face handoff, braking and parking', () => {
  const launch = createGrapplerLaunchPlayback(params)
  launch.atTime(0)
  const group = launch.nut.facePlan(0).groups[0]
  for (const [time, slot] of [[launch.motion.horizontalTime / 2, middle],
    [(group.start + group.end) / 2 - launch.feederTime, group.from],
    [(launch.motion.brakingStartTime + launch.motion.screwEndTime) / 2, middle], [launch.endTime, middle]]) {
    const sample = launch.atTime(time, slot)
    const frame = createGrapplerPlaybackGeometry(params, sample, launch.motion, launch.threadLayout, { includeScrews: false })
    try { checkSurfaceNormals(frame.padGeometry) }
    finally { frame.padGeometry.dispose() }
  }
})
