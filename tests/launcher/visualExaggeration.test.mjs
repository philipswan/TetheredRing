import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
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
    store.set('visualExaggerationX', exaggeration); store.derive()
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

test('exaggeration works without a calibrated preset, defaults to 1X, and R only fattens the radius', () => {
  const store = new ParameterStore(createParameterDefinitions())
  store.derive()
  assert.equal(store.derived.launcherVisualRadiusScale.value, 1)
  assert.equal(store.derived.launcherVisualLengthScale.value, 1)
  assert.equal(store.derived.launchSledCameraRange.value, store.definitions.launchSledCameraRange.value)
  // The references default to 80 ("at 80X"), so the master acts as a direct multiplier.
  store.set('visualExaggerationX', 40); store.derive()
  assert.equal(store.derived.launcherVisualRadiusScale.value, 40)
  assert.equal(store.derived.launcherVisualLengthScale.value, 40)
  store.set('visualExaggerationR', 3); store.derive()
  assert.equal(store.derived.launcherVisualRadiusScale.value, 120)
  assert.equal(store.derived.launcherVisualLengthScale.value, 40)
  // Camera ranges grow with the rendered scale, so exaggerated hardware stays modeled from afar.
  assert.equal(store.derived.launchSledCameraRange.value, store.definitions.launchSledCameraRange.value * 120)
  assert.equal(store.derived.massDriverCameraRange.value, store.definitions.massDriverCameraRange.value * 120)
  assert.equal(store.derived.lauchVehicleCameraRange.value, store.definitions.lauchVehicleCameraRange.value * 120)
  // The exaggeration runs up to 1000X.
  store.set('visualExaggerationR', 1)
  store.set('visualExaggerationX', 1000); store.derive()
  assert.equal(store.derived.launcherVisualRadiusScale.value, 1000)
  assert.equal(store.derived.launcherVisualLengthScale.value, 1000)
  assert.equal(store.derived.vehicleInTubeCameraRange.value, store.definitions.vehicleInTubeCameraRange.value * 1000)
})

test('non-staged New Zealand trains receive an exaggeration-sized entrance extension',()=>{
  const definitions=createParameterDefinitions();applyPreset('newZealandLauncher',definitions,{})
  definitions.launcherStagedLaunches.value=0
  const store=new ParameterStore(definitions)
  const entrance=new LineSuperCurve3(new Vector3(),new Vector3(0,100,0))
  for(const x of [1,100,1000,1]) {
    store.set('visualExaggerationX',x);store.derive()
    const p=store.derived,extension=launchQueueInfrastructure(p,entrance)
    assert.equal(p.launcherStagedLaunches.value,0)
    if(x===1){assert.equal(extension,null);continue}
    const pivot=launchTrainOffsets(p).vehicleForward+(p.launchVehicleBodyLength.value+p.launchVehicleNoseconeLength.value)/2
    const rear=pivot+(adaptiveNutBodyEnvelope(p).aft-pivot)*p.launcherVisualLengthScale.value
    assert.equal(extension.physicalTubeLength,0)
    assert.ok(extension.tubeLength>0)
    assert.ok(extension.curve.startPoint.y<rear)
    assert.equal(extension.curve.endPoint.y,0)
  }
})
