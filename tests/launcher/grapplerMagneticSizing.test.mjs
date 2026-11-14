import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { adaptiveNutEngineering } from '../../src/launcher/adaptiveNutEngineering.js'

const near = (actual, expected) => assert.ok(
  Math.abs(actual-expected) < 1e-10*Math.max(1,Math.abs(expected)), `${actual} != ${expected}`)

test('absolute nut sizing agrees with pressure integrated over a gapless ideal helicoid', () => {
  const params = createParameterDefinitions(), p = key => params[key].value
  params.launcherMassDriverScrewFlightSaturationFluxDensity.value = 1
  params.launcherMassDriverScrewFlightMagneticFluxDensityPortion.value = 1
  params.adaptiveNutGrapplerInterPoleGap.value = 0
  const thrust = 1e6, result = adaptiveNutEngineering(params,{},thrust)
  const inner = p('launcherMassDriverScrewShaftOuterRadius')+p('adaptiveNutShaftToGrapplerPad')
  const outer = p('launcherMassDriverScrewThreadRadius')
  const omega = p('launcherMassDriverScrewMaxTipSpeed')/outer
  const lead = p('launcherMassDriverExitVelocity')/omega
  const referenceScale = Math.hypot(lead,(inner+outer)/2)
  const pressure = 397887.35772973835
  const tracks = p('launcherMassDriverNumScrews')*p('launcherMassDriverNumFlightsContactedPerScrew')
  const expectedLength = thrust*referenceScale/(tracks*pressure*(outer**2-inner**2)/2)
  near(result.launcherGrapplerAttractiveForcePerMeterSquared,pressure)
  near(result.grapplerPadContactLength,expectedLength)
  near(result.maxTorqueOnEachScrew,thrust*lead/p('launcherMassDriverNumScrews'))
})

test('per-pad pole forces and torque recover total launch thrust and per-screw power', () => {
  const params = new ParameterStore(createParameterDefinitions()).derived
  const thrust = 2e6, specs = {}, result = adaptiveNutEngineering(params,specs,thrust)
  const padCount = params.adaptiveNutNumGrapplers.value
  const tracks = result.launcherGrapplerTotalContactFlights
  near((result.grapplerInnerPoleRequiredAxialForcePerPad+result.grapplerOuterPoleRequiredAxialForcePerPad)*padCount*tracks,thrust)
  near((result.grapplerInnerPoleRequiredTorquePerPad+result.grapplerOuterPoleRequiredTorquePerPad)*padCount*
    params.launcherMassDriverNumFlightsContactedPerScrew.value,result.maxTorqueOnEachScrew)
  const omega = params.launcherMassDriverScrewMaxTipSpeed.value/params.launcherMassDriverScrewThreadRadius.value
  near(result.maxTorqueOnEachScrew*params.launcherMassDriverNumScrews.value*omega,
    thrust*params.launcherMassDriverExitVelocity.value)
  assert.ok(result.grapplerOuterPoleRequiredTorquePerPad > result.grapplerInnerPoleRequiredTorquePerPad)
  assert.ok(result.launcherGrapplerTotalNormalForce > result.maxForceOnScrewFlights)
  assert.deepEqual(specs.grapplerOuterPoleRequiredTorquePerPad,{value:result.grapplerOuterPoleRequiredTorquePerPad,units:'N*m'})
})

test('pole gap increases required nut length and unequal areas retain equal series flux', () => {
  const params = createParameterDefinitions()
  const withGap = adaptiveNutEngineering(params,{},1e6)
  params.adaptiveNutGrapplerInterPoleGap.value = 0
  const withoutGap = adaptiveNutEngineering(params,{},1e6)
  assert.ok(withGap.grapplerPadContactLength > withoutGap.grapplerPadContactLength)
  params.adaptiveNutGrapplerInnerPoleAreaFraction.value = 0.3
  const uneven = adaptiveNutEngineering(params,{},1e6)
  near(uneven.grapplerInnerPoleFluxDensity*uneven.grapplerInnerPoleFaceAreaPerPad,
    uneven.grapplerOuterPoleFluxDensity*uneven.grapplerOuterPoleFaceAreaPerPad)
  near(uneven.grapplerInnerPoleFluxDensity,1.52)
  near(uneven.grapplerOuterPoleFluxDensity,1.52*0.3/0.7)
  assert.ok(uneven.grapplerPadContactLength > withoutGap.grapplerPadContactLength)
})

test('zero thrust produces finite zero load and invalid thrust is rejected', () => {
  const params = createParameterDefinitions(), result = adaptiveNutEngineering(params,{},0)
  for (const key of ['grapplerPadContactLength','launcherGrapplerTotalContactArea',
    'maxForceOnScrewFlights','maxTorqueOnEachScrew','launcherGrapplerTotalNormalForce']) near(result[key],0)
  assert.throws(() => adaptiveNutEngineering(params,{},-1),/axial thrust/)
  assert.throws(() => adaptiveNutEngineering(params,{},NaN),/axial thrust/)
})

test('manual-size capacity uses installed pad dimensions and distinguishes the required design', () => {
  const params = createParameterDefinitions()
  params.adaptiveNutAutoSize.value = false
  const result = adaptiveNutEngineering(params,{},1e6)
  near(result.grapplerPadReferenceArcLength,20/64)
  const capacityPerPad = result.grapplerInnerPoleAxialForceCapacityPerPad+result.grapplerOuterPoleAxialForceCapacityPerPad
  near(capacityPerPad*64*result.launcherGrapplerTotalContactFlights,result.launcherGrapplerAxialForceCapacity)
  near(result.launcherGrapplerMagneticLoadFraction,1e6/result.launcherGrapplerAxialForceCapacity)
  params.adaptiveNutGrapplerLength.value *= 2
  const longer = adaptiveNutEngineering(params,{},1e6)
  near(longer.launcherGrapplerAxialForceCapacity,2*result.launcherGrapplerAxialForceCapacity)
  near(longer.grapplerPadContactLength,result.grapplerPadContactLength)
})

test('disabled field or contact preserves configured dimensions through automatic derivation', () => {
  for (const key of ['launcherMassDriverScrewFlightMagneticFluxDensityPortion','launcherMassDriverNumScrews',
    'launcherMassDriverNumFlightsContactedPerScrew','adaptiveNutNumGrapplers']) {
    const params = createParameterDefinitions()
    params[key].value = 0
    const derived = new ParameterStore(params).derived
    near(derived.adaptiveNutBodyLength.value,params.adaptiveNutBodyLength.value)
    near(derived.adaptiveNutGrapplerLength.value,params.adaptiveNutGrapplerLength.value)
    const result = adaptiveNutEngineering(derived,{},1e6)
    assert.equal(result.grapplerPadContactLength,Infinity)
    near(result.launcherGrapplerAxialForceCapacity,0)
    assert.ok(Object.values(result).every(value => !Number.isNaN(value)))
  }
})

test('legacy small-screw presets with no pole envelope retain manual dimensions and report unavailable capacity', () => {
  const params = createParameterDefinitions()
  const specs = {}
  adaptiveNutEngineering(params,specs,1e6)
  assert.ok('grapplerInnerPoleInnerRadius' in specs)
  params.launcherMassDriverScrewThreadRadius.value = 0.15
  params.launcherMassDriverScrewShaftOuterRadius.value = 0.01875
  const derived = new ParameterStore(params).derived
  near(derived.adaptiveNutBodyLength.value,params.adaptiveNutBodyLength.value)
  const result = adaptiveNutEngineering(derived,specs,1e6)
  assert.equal(result.launcherGrapplerPoleLayoutValid,0)
  assert.equal(result.grapplerPadContactLength,Infinity)
  assert.equal(result.launcherGrapplerAxialForceCapacity,0)
  assert.ok(!('grapplerInnerPoleInnerRadius' in result))
  assert.ok(!('grapplerInnerPoleInnerRadius' in specs))
  const lead = derived.launcherMassDriverExitVelocity.value*0.15/derived.launcherMassDriverScrewMaxTipSpeed.value
  near(result.maxTorqueOnEachScrew,1e6*lead/derived.launcherMassDriverNumScrews.value)
  assert.ok(Object.values(result).every(value => !Number.isNaN(value)))
})
