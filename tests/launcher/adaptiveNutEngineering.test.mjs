import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { adaptiveNutEngineering,adaptiveNutContactSizing } from '../../src/launcher/adaptiveNutEngineering.js'
import { launchSledLayout } from '../../src/launcher/LaunchSledGeometry.js'
import { adaptiveNutBodyEnvelope,launchBodyColors } from '../../src/launcher/launchAssemblyLayout.js'

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`)
test('magnetic sizing returns all contact dimensions and responds to force and flux density', () => {
  const p = createParameterDefinitions(), specs = {}
  const sizing = adaptiveNutEngineering(p,specs,1e6)
  near((sizing.grapplerInnerPoleFaceAreaPerPad+sizing.grapplerOuterPoleFaceAreaPerPad)*
    p.adaptiveNutNumGrapplers.value*sizing.launcherGrapplerTotalContactFlights,sizing.launcherGrapplerActualContactArea)
  near(adaptiveNutEngineering(p,{},2e6).grapplerPadContactLength,2*sizing.grapplerPadContactLength)
  p.launcherMassDriverScrewFlightSaturationFluxDensity.value *= 2
  near(adaptiveNutEngineering(p,{},1e6).grapplerPadContactLength,sizing.grapplerPadContactLength/4)
  assert.equal(specs.grapplerPadContactLength.units,'m')
})
test('mass per meter uses the effective body length for manual and automatic sizing', () => {
  const p = createParameterDefinitions()
  p.adaptiveNutAutoSize.value = false
  p.launcherAdaptiveNutMass.value = 9000
  p.adaptiveNutBodyLength.value = 20
  const store = new ParameterStore(p), specs = {}
  const report = () => adaptiveNutEngineering(store.derived,specs,1e6)
  near(report().adaptiveNutMassPerMeter,450)
  assert.deepEqual(specs.adaptiveNutMassPerMeter,{value:450,units:'kg/m'})
  p.adaptiveNutBodyLength.value = 40
  store.derive()
  near(report().adaptiveNutMassPerMeter,225)
  p.launcherAdaptiveNutMass.value = 0
  store.derive()
  near(report().adaptiveNutMassPerMeter,0)
  p.launcherAdaptiveNutMass.value = 9000
  p.adaptiveNutAutoSize.value = true
  store.derive()
  const length = store.derived.adaptiveNutBodyLength.value
  assert.notEqual(length,p.adaptiveNutBodyLength.value)
  near(report().adaptiveNutMassPerMeter,9000/length)
})
test('automatic contact sizing moves vehicle and sled together and preserves grappler density', () => {
  const p = createParameterDefinitions(), store = new ParameterStore(p), d = store.derived
  const sizing = adaptiveNutContactSizing(d)
  near(d.adaptiveNutBodyLength.value,sizing.grapplerPadContactLength)
  near(d.adaptiveNutGrapplerLength.value,sizing.grapplerPadContactLength)
  const aft = launchSledLayout(d).aft
  near(d.launchVehicleForwardsOffset.value,aft*d.launchSystemForwardScaleFactor.value)
  near(aft-adaptiveNutBodyEnvelope(d).front,0)
  assert.ok(d.adaptiveNutGrapplerLength.value/d.adaptiveNutNumGrapplers.value <= p.adaptiveNutGrapplerLength.value/p.adaptiveNutNumGrapplers.value)
  p.launchVehiclePayloadMass.value *= 2
  store.derive()
  near(d.launchVehicleForwardsOffset.value,launchSledLayout(d).aft*d.launchSystemForwardScaleFactor.value)
  p.adaptiveNutAutoSize.value = false
  store.derive()
  near(d.adaptiveNutBodyLength.value,p.adaptiveNutBodyLength.value)
  near(d.adaptiveNutNumGrapplers.value,p.adaptiveNutNumGrapplers.value)
  assert.notEqual(launchBodyColors.sled,launchBodyColors.adaptiveNut)
})
test('automatic grappler count is the smallest odd count above the sizing requirement', () => {
  for (const configured of [64,65,66]) {
    const p = createParameterDefinitions()
    p.adaptiveNutNumGrapplers.value = configured
    for (const length of [20,10000]) {
      p.adaptiveNutGrapplerLength.value = length
      const store = new ParameterStore(p), d = store.derived
      const required = Math.max(configured,configured*d.adaptiveNutGrapplerLength.value/length)
      const count = d.adaptiveNutNumGrapplers.value
      assert.equal(count%2,1)
      assert.ok(count>required)
      assert.ok(count-2<=required)
      near((Math.floor(count/2)+.5)*d.adaptiveNutGrapplerLength.value/count,d.adaptiveNutGrapplerLength.value/2)
      store.derive()
      assert.equal(d.adaptiveNutNumGrapplers.value,count)
    }
  }
})
