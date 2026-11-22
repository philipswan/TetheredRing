import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { grapplerPadMount } from '../../src/launcher/grapplerPadMount.js'
import { grapplerArmGeometry } from '../../src/launcher/grapplerArmGeometry.js'
import { estimateGrapplerPad } from '../../src/launcher/grapplerStrength.js'
import { createEngineeringContact, createEngineeringPadGeometry } from '../../src/launcher/grapplerEngineeringProfile.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { createGrapplerPlaybackGeometry } from '../../src/launcher/grapplerPlaybackGeometry.js'

const definitions = createParameterDefinitions()
applyPreset('toMarsHawaii', definitions, {})
const params = new ParameterStore(definitions).derived
const p = key => params[key].value
const middle = Math.floor(p('adaptiveNutNumGrapplers') / 2)

function checkMount(padGeometry, operatingPoint) {
  const hardware = grapplerArmGeometry(params, operatingPoint)
  const pad = new Object3D()
  pad.position.copy(hardware.origin)
  pad.scale.x = operatingPoint.padMirror ?? -operatingPoint.side
  pad.rotation.y = operatingPoint.side * operatingPoint.angle + operatingPoint.row
  pad.rotateZ(-operatingPoint.side * (operatingPoint.padTwist ?? 0))
  pad.updateMatrix()
  const { ringWidth: width, contactCorners: corners } = padGeometry.parameters
  const positions = padGeometry.getAttribute('position')
  const midplane = corner => new Vector3().fromBufferAttribute(positions, 4 * width + corner)
    .add(new Vector3().fromBufferAttribute(positions, 4 * width + width - 1 - corner))
    .multiplyScalar(0.5).applyMatrix4(pad.matrix)
  const outer = midplane(corners.at(-1)), inner = midplane(corners[0])
  const direction = outer.clone().sub(inner).normalize()
  assert.ok(hardware.postStart.distanceTo(outer) < 1e-8, 'Shaft must start at the actual outer-edge midplane')
  const shaftDirection = hardware.postEnd.clone().sub(hardware.postStart).normalize()
  assert.ok(shaftDirection.distanceTo(direction) < 1e-8, 'Shaft must follow the pad width, including its twist')
  for (const { pivot, base } of hardware.arms) {
    assert.ok(pivot.clone().sub(outer).cross(direction).length() < 1e-8, 'Ball joints must remain on the shaft')
    assert.equal(base.y, operatingPoint.anchorY)
    assert.equal(base.x, operatingPoint.side * p('adaptiveNutWidth') / 2)
  }
  return hardware
}

test('launch shafts stay on their pads through drive, lifting, neutral twist, face transfer, braking and parking', () => {
  const launch = createGrapplerLaunchPlayback(params)
  launch.atTime(0)
  const group = launch.nut.facePlan(0).groups[0]
  const frames = [[launch.motion.horizontalTime - 0.1, middle],
    ...[0.2, 0.4, 0.5, 0.6, 0.8].map(fraction =>
      [group.start + fraction * (group.end - group.start) - launch.feederTime, group.from]),
    [(launch.motion.brakingStartTime + launch.motion.screwEndTime) / 2, middle], [launch.endTime, middle]]
  for (const [time, slot] of frames) {
    const sample = launch.atTime(time, slot)
    const frame = createGrapplerPlaybackGeometry(params, sample, launch.motion, launch.threadLayout, { includeScrews: false })
    try {
      const padMount = grapplerPadMount(frame.padGeometry)
      for (const side of [-1, 1]) for (const row of [0, Math.PI]) {
        checkMount(frame.padGeometry, { radius: frame.padRadius, y: frame.padY + 0.7, anchorY: 0.7,
          angle: frame.padAngle, side, row, padMount, padTwist: frame.padTwist })
      }
    }
    finally { frame.padGeometry.dispose() }
  }
})

test('controlled-load shafts follow both profiled faces with their own mirrored pad convention', () => {
  for (const speed of [200, 5500, p('launcherMassDriverExitVelocity')]) for (const face of [-1, 1]) {
    const contact = createEngineeringContact(params, speed, middle)
    const { geometry, offset } = createEngineeringPadGeometry(params, contact, face)
    try {
      const padMount = grapplerPadMount(geometry)
      for (const side of [-1, 1]) for (const row of [0, Math.PI]) {
        const operatingPoint = { radius: offset.r, y: 2, anchorY: 2,
          angle: 0.2, side, row, padMount, padMirror: side }
        const hardware = checkMount(geometry, operatingPoint)
        const estimate = estimateGrapplerPad(params, { ...operatingPoint, radius: contact.radius,
          padRadius: offset.r, speed, forwardForce: -face * 1000 })
        assert.ok(estimate.geometry.postStart.distanceTo(hardware.postStart) < 1e-8,
          'Strength sizing and the rendered shaft must use the same attachment')
        assert.ok(estimate.geometry.postEnd.distanceTo(hardware.postEnd) < 1e-8)
      }
    }
    finally { geometry.dispose() }
  }
})
