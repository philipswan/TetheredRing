import { grapplerPoleLayout, grapplerMagneticForces, magneticPressure } from './grapplerMagnetics.js'

// Ideal two-pole contact sizing shared by parameter derivation and the engineering report.
// forwardForce is the complete launch train's AXIAL thrust, not the lateral pad load.
export function adaptiveNutEngineering(params, specs = {}, forwardForce) {
  const p = key => params[key].value
  if (!Number.isFinite(forwardForce) || forwardForce < 0) throw new Error('Magnetic contact sizing requires nonnegative axial thrust.')
  const innerRadius = p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad')
  const outerRadius = p('launcherMassDriverScrewThreadRadius')
  const referenceRadius = (innerRadius + outerRadius) / 2
  const omega = p('launcherMassDriverScrewMaxTipSpeed') / outerRadius
  const lead = p('launcherMassDriverExitVelocity') / omega // metres per radian, not metres per turn
  const launcherScrewFlightAverageMagneticFluxDensity = p('launcherMassDriverScrewFlightSaturationFluxDensity')*p('launcherMassDriverScrewFlightMagneticFluxDensityPortion')
  // Schweitzer, Active magnetic bearings – chances and limitations (2002), Fig. 4, eqs. (4)–(5).
  // His Aa is ONE pole's area. Pressure per TOTAL pole-face area is B²/(2µ0).
  // Derivation, source links and the radial torque integrals: docs/GRAPPLER_MAGNETICS.md.
  const launcherGrapplerAttractiveForcePerMeterSquared = magneticPressure(launcherScrewFlightAverageMagneticFluxDensity,p('permeabilityOfFreeSpace'))
  const launcherGrapplerTotalContactFlights = p('launcherMassDriverNumScrews')*p('launcherMassDriverNumFlightsContactedPerScrew')
  const radialGap = p('adaptiveNutGrapplerInterPoleGap')
  if (outerRadius <= innerRadius || radialGap >= outerRadius-innerRadius) {
    // Some legacy small-launcher presets have no usable pad envelope. Keep them loadable,
    // report the missing capacity, and let ParameterStore retain configured dimensions.
    const required = forwardForce > 0 ? Infinity : 0
    for (const key of Object.keys(specs)) {
      if (key.startsWith('grapplerInnerPole') || key.startsWith('grapplerOuterPole')) delete specs[key]
    }
    const values = {
      launcherScrewFlightAverageMagneticFluxDensity: [launcherScrewFlightAverageMagneticFluxDensity,'T'],
      launcherGrapplerAttractiveForcePerMeterSquared: [launcherGrapplerAttractiveForcePerMeterSquared,'N/m^2'],
      launcherGrapplerTotalContactArea: [required,'m^2'],
      launcherGrapplerTotalContactFlights: [launcherGrapplerTotalContactFlights,''],
      grapplerPadContactWidth: [Math.max(0,outerRadius-innerRadius),'m'],
      grapplerPadContactLength: [required,'m'],
      grapplerPadInnerRadius: [innerRadius,'m'],
      grapplerPadOuterRadius: [outerRadius,'m'],
      grapplerInterPoleRadialGap: [radialGap,'m'],
      launcherGrapplerPoleLayoutValid: [0,''],
      launcherGrapplerActualContactArea: [0,'m^2'],
      launcherGrapplerAxialForceCapacity: [0,'N'],
      launcherGrapplerMagneticLoadFraction: [required,''],
      launcherGrapplerTotalNormalForce: [required,'N'],
      maxForceOnScrewFlights: [required,'N'],
      maxTorqueOnEachScrew: [p('launcherMassDriverNumScrews') > 0
        ? forwardForce*lead/p('launcherMassDriverNumScrews') : required,'N*m'],
    }
    values.adaptiveNutMassPerMeter = [p('launcherAdaptiveNutMass')/p('adaptiveNutBodyLength'),'kg/m']
    for (const [key,[value,units]] of Object.entries(values)) specs[key] = {value,units}
    return Object.fromEntries(Object.entries(values).map(([key,[value]]) => [key,value]))
  }
  const layout = grapplerPoleLayout({ innerRadius, outerRadius, referenceRadius, lead, radialGap,
    innerPoleAreaFraction: p('adaptiveNutGrapplerInnerPoleAreaFraction') })
  const unit = grapplerMagneticForces({ layout, contactLength: 1, lead,
    fluxDensity: launcherScrewFlightAverageMagneticFluxDensity, permeability: p('permeabilityOfFreeSpace') })
  const padCount = p('adaptiveNutNumGrapplers')
  const installedLength = p('adaptiveNutGrapplerLength')
  // A zero field or disabled contact must not break ParameterStore's finite-positive sizing guard.
  const available = unit.axialForce > 0 && launcherGrapplerTotalContactFlights > 0 && padCount > 0
  // Legacy name: the complete contact-strip/reference-helix length, not one pad's length.
  const grapplerPadContactLength = forwardForce === 0 ? 0 : available
    ? forwardForce / (unit.axialForce * launcherGrapplerTotalContactFlights) : Infinity
  const grapplerPadReferenceArcLength = padCount > 0 ? installedLength / padCount : 0
  const grapplerPadContactWidth = outerRadius - innerRadius
  const totalLength = padCount > 0 ? installedLength * launcherGrapplerTotalContactFlights : 0
  const launcherGrapplerTotalContactArea = Number.isFinite(grapplerPadContactLength)
    ? unit.contactArea * grapplerPadContactLength * launcherGrapplerTotalContactFlights : Infinity
  const capacity = unit.axialForce * totalLength
  const loadFraction = capacity > 0 ? forwardForce / capacity : forwardForce > 0 ? Infinity : 0
  // Normalize mechanical demand independently of field strength, including an unpowered magnet.
  const basis = unit.axialForce > 0 ? unit : grapplerMagneticForces({ layout, contactLength: 1, lead,
    fluxDensity: 1, permeability: p('permeabilityOfFreeSpace') })
  const demandScale = forwardForce / basis.axialForce
  const requiredPerPadScale = padCount * launcherGrapplerTotalContactFlights > 0
    ? demandScale / (padCount * launcherGrapplerTotalContactFlights) : 0
  const requiredFieldScale = totalLength > 0 ? Math.sqrt(demandScale / totalLength) : forwardForce > 0 ? Infinity : 0
  const maxForceOnScrewFlights = basis.tangentialForce * demandScale
  const maxTorqueOnEachScrew = p('launcherMassDriverNumScrews') > 0
    ? basis.torque * demandScale / p('launcherMassDriverNumScrews') : forwardForce > 0 ? Infinity : 0
  const launcherGrapplerTotalNormalForce = basis.normalForce * demandScale
  const adaptiveNutMassPerMeter = p('launcherAdaptiveNutMass')/p('adaptiveNutBodyLength')
  const result = {launcherScrewFlightAverageMagneticFluxDensity,launcherGrapplerAttractiveForcePerMeterSquared,
    launcherGrapplerTotalContactArea,launcherGrapplerTotalContactFlights,grapplerPadContactWidth,grapplerPadContactLength,adaptiveNutMassPerMeter}
  const units = ['T','N/m^2','m^2','','m','m','kg/m']
  Object.entries(result).forEach(([key,value],i) => { specs[key] = {value,units:units[i]} })
  const add = (key, value, units) => {
    result[key] = value
    specs[key] = {value,units}
  }
  add('grapplerPadInnerRadius',innerRadius,'m')
  add('launcherGrapplerPoleLayoutValid',1,'')
  add('grapplerPadOuterRadius',outerRadius,'m')
  add('grapplerInterPoleRadialGap',layout.radialGap,'m')
  add('grapplerPadReferenceArcLength',grapplerPadReferenceArcLength,'m')
  add('grapplerEffectiveTorqueRadius',unit.effectiveTorqueRadius,'m')
  add('launcherGrapplerActualContactArea',unit.contactArea * totalLength,'m^2')
  add('launcherGrapplerAxialForceCapacity',capacity,'N')
  add('launcherGrapplerMagneticLoadFraction',loadFraction,'')
  add('launcherGrapplerTotalNormalForce',launcherGrapplerTotalNormalForce,'N')
  add('maxForceOnScrewFlights',maxForceOnScrewFlights,'N')
  add('maxTorqueOnEachScrew',maxTorqueOnEachScrew,'N*m')
  for (const [name, pole, loadPole] of [['Inner',unit.innerPole,basis.innerPole],['Outer',unit.outerPole,basis.outerPole]]) {
    const prefix = `grappler${name}Pole`
    add(`${prefix}InnerRadius`,pole.innerRadius,'m')
    add(`${prefix}OuterRadius`,pole.outerRadius,'m')
    add(`${prefix}RadialWidth`,pole.width,'m')
    add(`${prefix}FaceAreaPerPad`,pole.area * grapplerPadReferenceArcLength,'m^2')
    add(`${prefix}FluxDensity`,pole.fluxDensity,'T')
    add(`${prefix}RequiredFluxDensity`,loadPole.fluxDensity * requiredFieldScale,'T')
    for (const [quantity, units] of [['NormalForce','N'],['AxialForce','N'],['TangentialForce','N'],['Torque','N*m']]) {
      const key = quantity[0].toLowerCase()+quantity.slice(1)
      add(`${prefix}${quantity}CapacityPerPad`,pole[key] * grapplerPadReferenceArcLength,units)
      add(`${prefix}Required${quantity}PerPad`,loadPole[key] * requiredPerPadScale,units)
    }
  }
  return result
}

export function adaptiveNutContactSizing(params) {
  const p = key => params[key].value
  const mass = ['launcherAdaptiveNutMass','launchSledMass','launchVehicleEmptyMass','launchVehiclePayloadMass','launchVehiclePropellantMass']
    .reduce((sum,key)=>sum+p(key),0)
  return adaptiveNutEngineering(params,{},mass*p('launchVehicleMassDriverForwardAcceleration'))
}
