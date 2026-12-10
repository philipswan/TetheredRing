import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { SpaceportLauncher } from '../../src/presets/SpaceportLauncher.js'
import { launchQueueInfrastructure } from '../../src/launcher/launchQueue.js'
import { adaptiveNutBodyEnvelope, launchTrainOffsets } from '../../src/launcher/launchAssemblyLayout.js'
import { LineSuperCurve3 } from '../../src/curves/SuperCurves.js'
import { spaceportDisplayDimensions } from '../../src/launcher/SpaceportCaptureSled.js'

test('master exaggeration preserves 80X, restores physical dimensions, and encloses the staged nut', () => {
  const definitions = createParameterDefinitions()
  SpaceportLauncher(definitions, {})
  const store = new ParameterStore(definitions)
  const entrance = new LineSuperCurve3(new Vector3(), new Vector3(0, 100, 0))
  let originalLength
  for (const exaggeration of [80, 1, 100, 80]) {
    store.set('visualExagertion', exaggeration); store.derive()
    const p = store.derived, value = key => p[key].value
    const radius = 1 + 999 * (exaggeration - 1) / 79
    const length = 1 + 899 * (exaggeration - 1) / 79
    assert.equal(value('launcherVisualRadiusScale'), radius)
    assert.equal(value('launcherVisualLengthScale'), length)
    assert.equal(store.get('launcherVisualLengthScale'), 900)
    assert.equal(spaceportDisplayDimensions(p).trackRadius, 3.5 * radius)
    const extension = launchQueueInfrastructure(p, entrance)
    const pivot = launchTrainOffsets(p).vehicleForward +
      (value('launchVehicleBodyLength') + value('launchVehicleNoseconeLength')) / 2
    const nutRear = pivot + (adaptiveNutBodyEnvelope(p).aft - pivot) * length
    assert.ok(extension.curve.startPoint.y < nutRear)
    assert.equal(extension.queueLength, 0)
    assert.equal(extension.curve.endPoint.y, 0)
    if (exaggeration === 80) {
      originalLength ??= extension.tubeLength
      assert.equal(extension.tubeLength, originalLength)
      assert.ok(extension.tubeLength > 40000)
    }
    if (exaggeration === 1) assert.ok(extension.tubeLength < 20)
  }
})
