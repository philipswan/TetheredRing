import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Quaternion, Scene, Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { adaptiveNutModel, virtualAdaptiveNut } from '../../src/launcher/AdaptiveNut.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { engineeringFlightProfile } from '../../src/launcher/grapplerEngineeringProfile.js'
import { screwProfileRadii } from '../../src/launcher/screwFlightProfile.js'
import { disposeModels } from '../../src/launcher/VirtualObject.js'
import { PixelLOD } from '../../src/scene/PixelLOD.js'

const nearVector = (actual, expected, label, tolerance = 1e-6) => assert.ok(
  actual.distanceTo(expected) < tolerance, `${label}: ${actual.toArray()} != ${expected.toArray()}`)

test('main-renderer mounting shafts follow actual instanced pad edges through drive, face transfer, braking and rewind', () => {
  const definitions = createParameterDefinitions()
  applyPreset('toMarsHawaii', definitions, {})
  const params = new ParameterStore(definitions).derived
  for (const [key, value] of Object.entries({
    showAdaptiveNuts: true, numVirtualAdaptiveNuts: 1, adaptiveNutNumModels: 1,
    launcherSlowDownPassageOfTime: 1, launcherStartDelayInSeconds: 0,
    launchSystemRightwardScaleFactor: 1, launchSystemForwardScaleFactor: 1, launchSystemUpwardScaleFactor: 1,
  })) params[key].value = value
  const launch = createGrapplerLaunchPlayback(params), p = key => params[key].value
  const originalBudget = PixelLOD.buildBudget
  const originalDistance = virtualAdaptiveNut.distanceAlongScrews
  const originalFactory = virtualAdaptiveNut.createPooledModel
  const models = []
  PixelLOD.buildBudget = Infinity
  try {
    new adaptiveNutModel(params, new Scene(), models)
    assert.equal(models.length, 1)
    const model = models[0], nut = new virtualAdaptiveNut(0, 0)
    const { pads, hardware } = model.grappler
    const partsPerPad = hardware.instanceIds.length / pads.instanceIds.length
    const partsPerJoint = partsPerPad / 3
    assert.equal(pads.mounts.length, p('adaptiveNutNumGrapplers'))
    const profile = engineeringFlightProfile(params)
    const radialCount = screwProfileRadii(profile,
      profile.root + p('adaptiveNutShaftToGrapplerPad')).length
    const ringWidth = 2 * radialCount, ribStart = 4 * ringWidth
    const count = p('adaptiveNutNumGrapplers'), middle = Math.floor(count / 2)
    let sample
    nut.timeLaunched = 0
    nut.clampedDeltaT = () => sample.globalTime
    nut.frameAt = () => ({ position: new Vector3(), orientation: new Quaternion(),
      f: { curve: { name: sample.distance >= launch.motion.horizontalLength ? 'launchRampCurve0' : 'massDriver2Curve' },
        egress: false, fallingBack: false } })
    virtualAdaptiveNut.distanceAlongScrews = () => sample.distance
    const referenceFrame = { curve: {} }
    // The complete pose solver runs unchanged; only its otherwise planetary
    // reference-frame lookup is replaced by the solved launch distance.
    function check(time) {
      sample = launch.atTime(time, middle)
      referenceFrame.timeSinceStart = sample.globalTime
      nut.placeAndOrientModel(model, referenceFrame)
      let checked = 0
      for (let slot = 0; slot < count; slot++) for (let row = 0; row < 2; row++) for (let side = 0; side < 2; side++) {
        const padNumber = slot * 4 + row * 2 + side
        const pad = pads.instances[pads.instanceIds[padNumber]]
        const post = hardware.instances[hardware.instanceIds[padNumber * partsPerPad + 1]]
        assert.ok(pad.visible && post.visible)
        const padMatrix = new Matrix4(), postMatrix = new Matrix4()
        pad.shape.mesh.getMatrixAt(pad.index, padMatrix)
        post.shape.mesh.getMatrixAt(post.index, postMatrix)
        // InstancedParts clones lose custom geometry.parameters. The shared
        // profile gives the rib width; read the actual mirrored mesh vertices
        // rather than the cached mounting vectors used to place the hardware.
        const position = pad.shape.mesh.geometry.getAttribute('position')
        const at = index => new Vector3().fromBufferAttribute(position, ribStart + index)
        const inner = at(0).add(at(ringWidth - 1)).multiplyScalar(0.5).applyMatrix4(padMatrix)
        const outer = at(radialCount - 1).add(at(radialCount)).multiplyScalar(0.5).applyMatrix4(padMatrix)
        const padAxis = outer.clone().sub(inner).normalize()
        const postOrigin = new Vector3().setFromMatrixPosition(postMatrix)
        const postAxis = new Vector3(0, 1, 0).transformDirection(postMatrix)
        const label = `${sample.phase} t=${time} slot=${slot} row=${row} side=${side}`
        // GPU instance matrices are Float32. Bound their rounding at the full
        // nut's longitudinal extent (over 200 m in the current Hawaii design).
        const pointTolerance = Math.max(1e-6, outer.length() * 2 ** -22)
        nearVector(postOrigin, outer, `${label} shaft start`, pointTolerance)
        nearVector(postAxis, padAxis, `${label} shaft direction`)
        for (let joint = 0; joint < 3; joint++) {
          const pivot = hardware.instances[hardware.instanceIds[padNumber * partsPerPad + joint * partsPerJoint]]
          const pivotMatrix = new Matrix4()
          pivot.shape.mesh.getMatrixAt(pivot.index, pivotMatrix)
          const relative = new Vector3().setFromMatrixPosition(pivotMatrix).sub(outer)
          assert.ok(relative.dot(padAxis) > 0, `${label} pivot ${joint} must lie beyond the outer edge`)
          const lateral = relative.clone().addScaledVector(padAxis, -relative.dot(padAxis))
          assert.ok(lateral.length() < pointTolerance, `${label} pivot ${joint} must remain on the mounting shaft`)
        }
        checked++
      }
      assert.equal(checked, count * 4)
      return pads.instances.map(instance => [...instance.matrix.elements])
    }
    const driveTime = launch.motion.horizontalTime - 0.1
    const drive = check(driveTime)
    assert.ok(sample.poses.grapplerPoses.some(pose => pose.attached))
    const group = launch.nut.facePlan(0).groups[0]
    check((group.start + group.end) / 2 - launch.feederTime)
    assert.ok(sample.poses.grapplerFaceMix.some(mix => mix > 0 && mix < 1), 'Exercise a real face transfer')
    assert.ok(sample.poses.grapplerPoses.some(pose => pose.neutral > 0), 'Exercise the pad untwisting transform')
    check((launch.motion.brakingStartTime + launch.motion.screwEndTime) / 2)
    assert.equal(sample.phase, 'deceleration')
    check((launch.motion.screwEndTime + launch.endTime) / 2)
    assert.equal(sample.phase, 'electromagnetic')
    assert.ok(sample.poses.grapplerPoses.every(pose => pose.neutral === 1))
    assert.deepEqual(check(driveTime), drive, 'Rewinding must restore the same actual pad transforms')
  }
  finally {
    virtualAdaptiveNut.distanceAlongScrews = originalDistance
    virtualAdaptiveNut.createPooledModel = originalFactory
    PixelLOD.buildBudget = originalBudget
    disposeModels(models, { geometries: true, materials: true, includeShared: true })
  }
})
