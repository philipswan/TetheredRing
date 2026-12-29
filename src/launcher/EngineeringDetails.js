import {sectionEngineeringRows} from './sectionEngineeringOutput.js'
import {tubeConcreteInventory} from './tubeConcreteInventory.js'
import {recoveryTrackExtension} from './separateNutRecovery.js'
import {estimateDM20Moorings} from './dm20Moorings.js'
import {terrainConstructionEstimate} from './terrainConstructionCosts.js'
import {launcherRailInventory} from './railInventory.js'
import {suspensionCableEstimate,tubeSupportCosts} from './tubeSupportCosts.js'
import { nutRecoveryCosts, allocateNutDecelerationHardware } from './nutRecoveryCosts.js'
import { dailyStashingCapacity, TRANSFER_SEASON_DAYS } from './stashingFacility.js'
import { adaptiveNutEngineering } from './adaptiveNutEngineering.js'
import { grapplerStrengthReport } from './grapplerLoadSampling.js'
import { virtualAdaptiveNut } from './AdaptiveNut.js'
import { GrapplerEstimateError } from './GrapplerEstimateError.js'
import { massDriverBracketModel } from "./MassDriverBracket.js"
import { massDriverScrewModel } from "./MassDriverScrew.js"
import * as tram from '../utils/tram.js'
import { myFormat } from '../utils/tram.js'
import * as progCosts from './MarsHumanOutpostProgramCost.js'
import { print as logEngineeringLine } from '../utils/print.js'

// How far before the elevated evacuated tube's exit the exit airlock's doors are (the airlock runs from them to
// the exit). Air rushes into the tube at the speed of sound when the launched vehicle bursts through the disk at
// the exit. The doors need to start closing immediately after the vehicle passes them and be finished closing
// before the ambient air rushing into the tube reaches them, so
//   exitAirlockDoorCloseTime = distance / vehicleSpeedAtExit + distance / speedOfSoundAtTubeExit
// (Without an atmosphere no air rushes in, and no airlock is needed.)
export const exitAirlockDoorCloseTime = 1 // s
export function exitAirlockDistanceFromTubeExit(dParamWithUnits, planetSpec, vehicleSpeedAtExit) {
  const adiabaticIndex = 1.4
  const launcherEvacuatedTubeExitAltitude = dParamWithUnits['launcherEvacuatedTubeExitAltitude'].value
  const airPressure = planetSpec.airPressureAtAltitude(launcherEvacuatedTubeExitAltitude)
  const airDensity = planetSpec.airDensityAtAltitude(launcherEvacuatedTubeExitAltitude)
  if (!(airPressure > 0) || !(airDensity > 0)) return 0
  const speedOfSoundAtTubeExit = Math.sqrt(adiabaticIndex * airPressure / airDensity) // m/s
  return (exitAirlockDoorCloseTime * speedOfSoundAtTubeExit * vehicleSpeedAtExit) / (speedOfSoundAtTubeExit + vehicleSpeedAtExit)
}

export function define_genLauncherSpecs() {

  return function (dParamWithUnits, specs, planetSpec, {quiet=false,costOnly=false,diagnostics=false}={}) {
    let tableOutput=false
    const print=(...args)=>{if(!quiet&&(diagnostics||tableOutput))logEngineeringLine(...args)}

    const mooringSummary={},concreteSummary={},constructionSummary={}
    const recordMoorings=(region,massPerMeter)=>{
      const route=region==='massDriver'?this.terrainProfiles?.accelerationRoute:this.terrainProfiles?.routes.find(r=>r.name===(region==='ramp'?'vehicle':'adaptive-nut'))
      const concrete=tubeConcreteInventory(planetSpec.hasOcean?route:null,dParamWithUnits,massPerMeter,{from:region==='recovery'?(this.tubeFork?.end??0):0,
        to:region==='ramp'?this.launcherRampLength:route?.lengthMeters??0,includeEndCap:region==='recovery'})
      concreteSummary[region]=concrete
      const summary=estimateDM20Moorings(this.terrainProfiles?.moorings?.[region],dParamWithUnits,()=>massPerMeter,{supportedSpans:constructionSummary[region]?.trusses??[]})
      mooringSummary[region]=summary
      summary.concreteCost=concrete.cost
      const prefix='launcher'+({massDriver:'MassDriver',ramp:'Ramp',recovery:'Recovery'}[region])+'Mooring'
      for(const [suffix,key,units] of [['Mass','mass','kg'],['BallastMass','ballastMass','kg'],['MaterialCost','cost','USD'],['Length','totalLength','m'],
        ['NetUplift','netUplift','N'],['GrossBuoyancy','grossBuoyancy','N'],['MaxNetBuoyancyPerMeter','maxUpliftPerMeter','N/m'],
        ['MinTrunkDiameter','minTrunkDiameter','m'],['MaxTrunkDiameter','maxTrunkDiameter','m'],['MaxTipDiameter','maxTipDiameter','m'],
        ['AnchorCost','anchorCost','USD'],['MaxAnchorTension','maxAnchorTension','N'],['AnchorCount','anchorCount',''],['UnknownLength','unknownLength','m'],
        ['UnusableLength','unusableLength','m'],['NonBuoyantLength','nonBuoyantLength','m']])specs[prefix+suffix]={value:summary[key],units}
      for(const [suffix,key,units] of [['ConcreteWallVolume','volume','m3'],['ConcreteWallMass','mass','kg'],['ConcreteWallMaterialCost','cost','USD'],['ConcreteWallMaxThickness','maxThickness','m']])specs[prefix+suffix]={value:concrete[key],units}
      return summary
    }

    const ro = dParamWithUnits['launcherMassDriverScrewShaftOuterRadius'].value
    const ri = dParamWithUnits['launcherMassDriverScrewShaftInnerRadius'].value
    const σ_y = dParamWithUnits['launcherMassDriverScrewMaterialYieldStrength'].value
    const ρ = dParamWithUnits['launcherMassDriverScrewMaterialDensity'].value
    const f = dParamWithUnits['launcherMassDriverScrewEngineeringFactor'].value
    const s2gp = dParamWithUnits['adaptiveNutShaftToGrapplerPad'].value
    const tr = dParamWithUnits['launcherMassDriverScrewThreadRadius'].value
    const mVehicle = dParamWithUnits['launchVehicleEmptyMass'].value
    const mPayload = dParamWithUnits['launchVehiclePayloadMass'].value
    const initialPropellantMass = dParamWithUnits['launchVehiclePropellantMass'].value
    const launchSledCoastBackToRampTime = this.launchSledCoastBackToRampTime ?? 0
    specs['launchSledCoastBackToRampTime'] = {value: launchSledCoastBackToRampTime, units: 's'}
    print('launchSledCoastBackToRampTime:', myFormat(launchSledCoastBackToRampTime/60, 2), 'min')
    if (this.adaptiveNutElectromagneticBrakingProfile) {
      print('Third electromagnetic nut braking section:', myFormat(this.adaptiveNutElectromagneticEntrySpeed), 'm/s to rest over',
        myFormat(this.adaptiveNutElectromagneticBrakingProfile.stopDistance), 'm in',
        myFormat(this.adaptiveNutElectromagneticBrakingProfile.duration), 's')
    }
    const mSled = dParamWithUnits['launchSledMass'].value
    const mAdaptiveNut = dParamWithUnits['launcherAdaptiveNutMass'].value

    const launcherMassDriverLength = this.launcherMassDriver1Length+this.launcherMassDriver2Length
    specs['launcherMassDriverLength'] = {value: launcherMassDriverLength, units: "m"}
    print("launcherMassDriverLength", myFormat(launcherMassDriverLength/1000, 2), "km")
    const launcherRampLength = this.launcherRampLength
    specs['launcherRampLength'] = {value: launcherRampLength, units: "m"}
    print("launcherRampLength", myFormat(launcherRampLength/1000, 2), "km")
    const launcherElevatedEvacuatedTubeLength = this.launcherElevatedEvacuatedTubeLength
    specs['launcherElevatedEvacuatedTubeLength'] = {value: launcherElevatedEvacuatedTubeLength, units: "m"}
    print("launcherElevatedEvacuatedTubeLength", myFormat(launcherElevatedEvacuatedTubeLength/1000, 2), "km")
    const launcherRecoveryTubeLength=this.tubeFork?Math.max(0,this.launchRampCurve[0].getLength()-this.tubeFork.end)+
      recoveryTrackExtension(dParamWithUnits,this.inlineNutStorage?.capacity??0):0
    specs.launcherRecoveryTubeLength={value:launcherRecoveryTubeLength,units:'m'}
    print('Recovery Tube Length',myFormat(launcherRecoveryTubeLength/1000,2),'km')

    const massDriverNumBrackets = this.massDriverAccelerationScrewSegments + 1
    const nutDecelerationNumBrackets = this.nutDecelerationScrewSegments + 1
    
    const brackets=this.bracketInfrastructure?.layout
    const bracketDensity=dParamWithUnits.launcherMassDriverScrewBracketDensity.value
    const bracketPrice=dParamWithUnits.launcherMassDriverScrewBracketMaterialCost.value
    if(brackets) {
      const representative=[...brackets.profiles.values()].find(entry=>entry.descriptor.bearings.length)?.profile
      const area=representative?.area??0,volume=area*brackets.thickness
      specs.massDriverBracketArea={value:area,units:'m2'}
      specs.massDriverBracketVolume={value:volume,units:'m3'}
      specs.massDriverBracketMass={value:volume*bracketDensity,units:'kg'}
      specs.massDriverBracketMaterialCost={value:volume*bracketDensity*bracketPrice,units:'USD'}
      specs.launcherTotalBracketMass={value:brackets.totals.volume*bracketDensity,units:'kg'}
      specs.launcherTotalBracketCost={value:brackets.totals.volume*bracketDensity*bracketPrice,units:'USD'}
    } else {
      const tempBracketObject = new massDriverBracketModel(dParamWithUnits)
      tempBracketObject.genSpecs(dParamWithUnits, specs)
    }
    const launcherMassDriverBracketsTotalMass = brackets?brackets.regions.massDriver.volume*bracketDensity:specs['massDriverBracketMass'].value * massDriverNumBrackets
    specs['launcherMassDriverBracketsTotalMass'] = {value: launcherMassDriverBracketsTotalMass, units: "kg"}
    const launcherMassDriverBracketsCostOfMaterials = dParamWithUnits['launcherMassDriverScrewBracketMaterialCost'].value * launcherMassDriverBracketsTotalMass
    specs['launcherMassDriverBracketsCostOfMaterials'] = {value: launcherMassDriverBracketsCostOfMaterials, units: "USD"}

    this.railModelObject.genSpecs(dParamWithUnits, specs,{quiet:quiet||!diagnostics})
    const rails=launcherRailInventory(dParamWithUnits,this,specs.massDriverRailCrosssectionalArea.value)
    const recoveryCosts = nutRecoveryCosts(dParamWithUnits, this, specs.massDriverRailCrosssectionalArea.value,rails)
    specs.launcherTotalRailLength={value:rails.total.length,units:'m'}
    specs.launcherTotalRailMass={value:rails.total.mass,units:'kg'}
    specs.launcherTotalRailCost={value:rails.total.cost,units:'USD'}
    specs.launcherEntranceRailMass={value:rails.sections.entrance.mass,units:'kg'}
    specs.launcherHorizontalRailLength={value:rails.sections.horizontal.length,units:'m'}
    specs.launcherHorizontalRailMass={value:rails.sections.horizontal.mass,units:'kg'}
    specs.launcherElevatedTubeRailMass={value:rails.eet.mass,units:'kg'}
    specs.launcherElevatedTubeRailCost={value:rails.eet.cost,units:'USD'}
    const massDriverRailMaterialDensity = dParamWithUnits['launcherMassDriverRailMaterialDensity'].value
    const launcherMassDriverRailTotalMass = rails.massDriver.mass
    specs['launcherMassDriverRailTotalMass'] = {value: launcherMassDriverRailTotalMass, units: "kg"}
    const launcherMassDriverRailsCostOfMaterials = launcherMassDriverRailTotalMass * dParamWithUnits['launcherMassDriverRailMaterialCost'].value
    specs['launcherMassDriverRailsCostOfMaterials'] = {value: launcherMassDriverRailsCostOfMaterials, units: "USD"}
    
    const tempScrewObject = new massDriverScrewModel()
    tempScrewObject.genSpecs(dParamWithUnits, specs)
    //const massDriverScrewCrosssectionalArea = specs['massDriverScrewCrosssectionalArea'].value
    const massDriverScrewCrosssectionalArea = 0.1384 + 0.0155 // Value from vpslScrewSim for a screw segment near the end of acceleration section
    print("massDriverScrewCrosssectionalArea", myFormat(massDriverScrewCrosssectionalArea, 2), "m2")

    specs['massDriverAccelerationScrewSegmentExactLength'] = {value: this.massDriverAccelerationScrewSegmentExactLength, units: "m"}
    print("massDriverAccelerationScrewSegmentExactLength", myFormat(this.massDriverAccelerationScrewSegmentExactLength, 2), "m")

    specs['nutDecelerationScrewSegmentExactLength'] = {value: this.nutDecelerationScrewSegmentExactLength, units: "m"}
    print("nutDecelerationScrewSegmentExactLength", myFormat(this.nutDecelerationScrewSegmentExactLength, 2), "m")

    const launcherMassDriverScrewMaterialDensity = dParamWithUnits['launcherMassDriverScrewMaterialDensity'].value
    const launcherMassDriverScrewMaterialPricePerKgBuy = dParamWithUnits['launcherMassDriverScrewMaterialPricePerKgBuy'].value
    const launcherMassDriverScrewMaterialPricePerKgSell = dParamWithUnits['launcherMassDriverScrewMaterialPricePerKgSell'].value
    const launcherMassDriverNumScrews = dParamWithUnits['launcherMassDriverNumScrews'].value

    // Need to improve:
    // 1) The pitch and number of starts will effect the volume of individual screws.
    // 2) During manufacture, there may be some waste as surface material is removed during finishing. Presumably the scrap will be recycled.
    const launcherMassDriverScrewVolume = massDriverScrewCrosssectionalArea * this.massDriverAccelerationScrewSegmentExactLength
    specs['launcherMassDriverScrewVolume'] = {value: launcherMassDriverScrewVolume, units: "m3"}
    print("launcherMassDriverScrewVolume", myFormat(launcherMassDriverScrewVolume), "m3")

    const launcherMassDriverScrewMass = launcherMassDriverScrewVolume * launcherMassDriverScrewMaterialDensity
    specs['launcherMassDriverScrewMass'] = {value: launcherMassDriverScrewMass, units: "kg"}
    print("launcherMassDriverScrewMass", myFormat(launcherMassDriverScrewMass), "kg")

    const launcherMassDriverScrewMaterialCost = launcherMassDriverScrewMass * launcherMassDriverScrewMaterialPricePerKgBuy
    specs['launcherMassDriverScrewMaterialCost'] = {value: launcherMassDriverScrewMaterialCost, units: "USD"}
    print("launcherMassDriverScrewMaterialCost", myFormat(launcherMassDriverScrewMaterialCost), "USD")

    const launcherMassDriverScrewMaterialProceedsFromRecycling = launcherMassDriverScrewMass * launcherMassDriverScrewMaterialPricePerKgSell
    specs['launcherMassDriverScrewMaterialProceedsFromRecycling'] = {value: launcherMassDriverScrewMaterialProceedsFromRecycling, units: "USD"}
    print("launcherMassDriverScrewMaterialProceedsFromRecycling", myFormat(launcherMassDriverScrewMaterialProceedsFromRecycling), "USD")

    const launcherMassDriverScrewsTotalMass =  this.massDriverAccelerationScrewSegments * launcherMassDriverNumScrews * launcherMassDriverScrewMass
    specs['launcherMassDriverScrewsTotalMass'] = {value: launcherMassDriverScrewsTotalMass, units: "kg"}
    print("launcherMassDriverScrewsTotalMass", myFormat(launcherMassDriverScrewsTotalMass/1e9, 2), "B kg")

    const launcherMassDriverScrewsCostOfMaterials  = launcherMassDriverScrewMaterialCost * this.massDriverAccelerationScrewSegments * launcherMassDriverNumScrews
    specs['launcherMassDriverScrewsCostOfMaterials'] = {value: launcherMassDriverScrewsCostOfMaterials, units: "USD"}
    print('launcherMassDriverScrewsCostOfMaterials', myFormat(launcherMassDriverScrewsCostOfMaterials/1e9, 3), "B USD")

    const launcherMassDriverScrewsProceedsFromRecycling = launcherMassDriverScrewMaterialProceedsFromRecycling * this.massDriverAccelerationScrewSegments * 2
    specs['launcherMassDriverScrewsProceedsFromRecycling'] = {value: launcherMassDriverScrewsProceedsFromRecycling, units: "USD"}
    print('launcherMassDriverScrewsProceedsFromRecycling', myFormat(launcherMassDriverScrewsProceedsFromRecycling/1e9, 3), "B USD")

    // Steel vacuum tube. Currently the assumption is that this steel tube is directly imersed in the sea water. Another possibility is that
    // The steel tube is housed inside a concrete tube which is then imersed in the sea water. This would allow for maintenance access to the
    // outside of the smaller steel tube, would protect the steel tube from sea water, and would allow the position of the steel tube to be adjusted
    // within the concrete tube.
    this.tubeModelObject.genSpecs(dParamWithUnits, specs)
    const massDriverTubeWallTotalVolume = specs['massDriverTubeWallCrosssectionalArea'].value * launcherMassDriverLength
    specs['massDriverTubeWallTotalVolume'] = {value: massDriverTubeWallTotalVolume, units: "m3"}
    const launcherMassDriverTubeMaterial0Density = dParamWithUnits['launcherMassDriverTubeMaterial0Density'].value
    const launcherMassDriverTubeWallTotalMass = launcherMassDriverTubeMaterial0Density * massDriverTubeWallTotalVolume
    specs['launcherMassDriverTubeWallTotalMass'] = {value: launcherMassDriverTubeWallTotalMass, units: "kg"}
    const launcherMassDriverTubeMaterial0Cost = dParamWithUnits['launcherMassDriverTubeMaterial0Cost'].value
    const launcherMassDriverTubeWallCostOfMaterials = launcherMassDriverTubeWallTotalMass * launcherMassDriverTubeMaterial0Cost
    specs['launcherMassDriverTubeWallCostOfMaterials'] = {value: launcherMassDriverTubeWallCostOfMaterials, units: "USD"}

    const massDriverTubeLinerTotalVolume = specs['massDriverTubeLinerCrosssectionalArea'].value * launcherMassDriverLength
    specs['massDriverTubeLinerTotalVolume'] = {value: massDriverTubeLinerTotalVolume, units: "m3"}
    const launcherMassDriverTubeMaterial1Density = dParamWithUnits['launcherMassDriverTubeMaterial1Density'].value
    const launcherMassDriverTubeLinerTotalMass = launcherMassDriverTubeMaterial1Density * massDriverTubeLinerTotalVolume
    specs['launcherMassDriverTubeLinerTotalMass'] = {value: launcherMassDriverTubeLinerTotalMass, units: "kg"}
    const launcherMassDriverTubeMaterial1Cost = dParamWithUnits['launcherMassDriverTubeMaterial1Cost'].value
    const launcherMassDriverTubeLinerCostOfMaterials = launcherMassDriverTubeLinerTotalMass * launcherMassDriverTubeMaterial1Cost
    specs['launcherMassDriverTubeLinerCostOfMaterials'] = {value: launcherMassDriverTubeLinerCostOfMaterials, units: "USD"}

    print("launcherMassDriver1Length, ", myFormat(this.launcherMassDriver1Length), "m")
    print("launcherMassDriver2Length, ", myFormat(this.launcherMassDriver2Length), "m")
    print("launcherRampLength, ", myFormat(this.launcherRampLength), "m")
    print("launcherElevatedEvacuatedTubeLength, ", myFormat(launcherElevatedEvacuatedTubeLength), "m")
    print("upwardAngleAtEndOfRamp", myFormat(this.upwardAngleAtEndOfRamp*180/Math.PI, 2), "degrees")

    print("launcherMassDriverBracketsCostOfMaterials, ", myFormat(specs['launcherMassDriverBracketsCostOfMaterials'].value/1e9, 3), "B USD")
    print("launcherMassDriverRailsCostOfMaterials, ", myFormat(specs['launcherMassDriverRailsCostOfMaterials'].value/1e9, 3), "B USD")
    print("launcherMassDriverScrewsCostOfMaterials, ", myFormat(specs['launcherMassDriverScrewsCostOfMaterials'].value/1e9, 3), "B USD")
    print("launcherMassDriverTubeWallCostOfMaterials, ", myFormat(specs['launcherMassDriverTubeWallCostOfMaterials'].value/1e9, 3), "B USD")
    print("launcherMassDriverTubeLinerCostOfMaterials, ", myFormat(specs['launcherMassDriverTubeLinerCostOfMaterials'].value/1e9, 3), "B USD")

    // Flywheels: one energy-storage flywheel is coaxial with each screw and runs the full length of the mass driver.
    const flywheelsCrosssectionalArea = Math.PI * (dParamWithUnits['launcherMassDriverFlywheelOuterRadius'].value**2 - dParamWithUnits['launcherMassDriverFlywheelInnerRadius'].value**2)
    const launcherMassDriverFlywheelsTotalMass = flywheelsCrosssectionalArea * dParamWithUnits['launcherMassDriverFlywheelLengthFactor'].value * dParamWithUnits['launcherMassDriverFlywheelMaterialDensity'].value * this.launcherMassDriver2Length * launcherMassDriverNumScrews
    specs['launcherMassDriverFlywheelsTotalMass'] = {value: launcherMassDriverFlywheelsTotalMass, units: "kg"}
    print("launcherMassDriverFlywheelsTotalMass", myFormat(launcherMassDriverFlywheelsTotalMass/1e9, 2), "B kg")

    const launcherMassDriverTotalMass = 
      launcherMassDriverTubeWallTotalMass +
      launcherMassDriverTubeLinerTotalMass +
      launcherMassDriverBracketsTotalMass + 
      launcherMassDriverRailTotalMass +
      launcherMassDriverScrewsTotalMass +
      launcherMassDriverFlywheelsTotalMass

    specs['launcherMassDriverTotalMass'] = {value: launcherMassDriverTotalMass, units: "kg"}
    print("launcherMassDriverTotalMass", myFormat(launcherMassDriverTotalMass/1e9, 2), " B kg")

    const launcherMassDriverTotalMassPerMeter = launcherMassDriverTotalMass / launcherMassDriverLength
    specs['launcherMassDriverTotalMassPerMeter'] = {value: launcherMassDriverTotalMassPerMeter, units: "kg"}
    print("launcherMassDriverTotalMassPerMeter", launcherMassDriverTotalMassPerMeter, "kg")

    const steelTubeOuterRadius = dParamWithUnits['launcherMassDriverTubeInnerRadius'].value + dParamWithUnits['launcherMassDriverTubeWallThickness'].value + dParamWithUnits['launcherMassDriverTubeLinerThickness'].value
    const massDriverTubeTotalVolume = Math.PI * steelTubeOuterRadius**2 * launcherMassDriverLength
    const densityOfSeaWater = 1025 // kg/m3
    const massOfDisplacedSeaWaterPerMeter = massDriverTubeTotalVolume / launcherMassDriverLength * densityOfSeaWater
    specs['massOfDisplacedSeaWaterPerMeter'] = {value: massOfDisplacedSeaWaterPerMeter, units: "kg/m"}
    print("massOfDisplacedSeaWaterPerMeter", massOfDisplacedSeaWaterPerMeter, "kg/m")

    const massDriverMoorings=recordMoorings('massDriver',launcherMassDriverTotalMass/
      Math.max(1,this.terrainProfiles?.accelerationRoute?.lengthMeters??launcherMassDriverLength))
    const accelerationLength=this.terrainProfiles?.accelerationRoute?.lengthMeters??launcherMassDriverLength
    const massDriverConstruction=terrainConstructionEstimate(this.terrainProfiles?.accelerationRoute,{
      massPerMeter:launcherMassDriverTotalMass/Math.max(1,accelerationLength),radius:dParamWithUnits.launcherMassDriverTubeInnerRadius.value,
      tunnelRate:tram.tunnelingCostPerMeter(dParamWithUnits.launcherMassDriverTubeInnerRadius.value+1),params:dParamWithUnits,hasOcean:planetSpec.hasOcean===true,sectionName:'massDriver',ellipsoid:planetSpec.ellipsoid,terrainSampler:this.tubeModelObject.sampleTerrainHeight})
    constructionSummary.massDriver=massDriverConstruction
    const launcherMassDriverTotalMaterialsCost = 
      launcherMassDriverTubeWallCostOfMaterials +
      launcherMassDriverTubeLinerCostOfMaterials +
      launcherMassDriverBracketsCostOfMaterials + 
      launcherMassDriverRailsCostOfMaterials +
      launcherMassDriverScrewsCostOfMaterials + massDriverMoorings.concreteCost

    specs['launcherMassDriverTotalMaterialsCost'] = {value: launcherMassDriverTotalMaterialsCost, units: "USD"}
    print("launcherMassDriverTotalMaterialsCost, ", myFormat(launcherMassDriverTotalMaterialsCost/1e9, 3), "B USD")

    const launcherMassDriverTotalMaterialsCostPerMeter = launcherMassDriverTotalMaterialsCost / launcherMassDriverLength
    specs['launcherMassDriverTotalMaterialsCostPerMeter'] = {value: launcherMassDriverTotalMaterialsCostPerMeter, units: "USD/m"}
    print("launcherMassDriverTotalMaterialsCostPerMeter, ", myFormat(launcherMassDriverTotalMaterialsCostPerMeter), "USD/m")

    const screwMotorUnitCost = dParamWithUnits['launcherMassDriverScrewMotorCost'].value
    const launcherMassDriverScrewMotorsCost = screwMotorUnitCost * this.massDriverAccelerationScrewSegments * launcherMassDriverNumScrews
    specs['launcherMassDriverScrewMotorsCost'] = {value: launcherMassDriverScrewMotorsCost, units: "USD"}
    print("launcherMassDriverScrewMotorsCost, ", myFormat(launcherMassDriverScrewMotorsCost/1e9, 3), "B USD")

    const launcherMassDriverTotalCost = launcherMassDriverTotalMaterialsCost + launcherMassDriverScrewMotorsCost + massDriverMoorings.cost+massDriverMoorings.anchorCost+(massDriverConstruction?.tunnelCost??0)+(massDriverConstruction?.supportCost??0)
    specs['launcherMassDriverTotalCost'] = {value: launcherMassDriverTotalCost, units: "USD"}
    print("launcherMassDriverTotalCost, ", myFormat(launcherMassDriverTotalCost/1e9, 3), "B USD")

    const recoverySpecKeys = ['adaptiveNutInlineStorageCapacity','adaptiveNutStowingSpeed','adaptiveNutInlineStorageLength','adaptiveNutRecoveryTunnelLength', 'adaptiveNutRecoveryTunnelCost', 'adaptiveNutRecoveryTubeCost',
      'launcherAdditionalTrackLength', 'launcherAdditionalTrackCost', 'launcherAdditionalTrackMass', 'launcherRecoveryTrackLength', 'launcherRecoveryTrackMass', 'launcherRecoveryTrackCost', 'launcherForkTransitionTunnelCost',
      'launcherRampTunnelSavings', 'launcherRecoveryInfrastructureCost', 'launcherRecoveryDecelerationHardwareMass', 'launcherRecoveryDecelerationHardwareCost', 'adaptiveNutRecoveryGrapplerForce',
      'adaptiveNutRecoveryDeceleration', 'launcherRampBranchTubeDiameter', 'launcherForkTransitionHeight', 'launcherForkTransitionWidth']
    for (const key of recoverySpecKeys) delete specs[key]
    if (recoveryCosts) Object.assign(specs, recoveryCosts.specs)

    // Ramp costs
    // Tube walls
    // Todo: Borrowing the tube wall cross-section from the massdriver for the ramp, but ramp should probably have its own unique design.
    const rampTubeWallTotalVolume = recoveryCosts?.rampWallVolume ?? specs['massDriverTubeWallCrosssectionalArea'].value * this.launcherRampLength
    specs['rampTubeWallTotalVolume'] = {value: rampTubeWallTotalVolume, units: "m3"}
    const rampTubeWallTotalMass = launcherMassDriverTubeMaterial0Density * rampTubeWallTotalVolume
    const rampTubeLinerVolume=recoveryCosts?.rampLinerVolume??specs.massDriverTubeLinerCrosssectionalArea.value*this.launcherRampLength
    const rampTubeLinerMass=rampTubeLinerVolume*dParamWithUnits.launcherMassDriverTubeMaterial1Density.value
    const rampTubeLinerCost=rampTubeLinerMass*dParamWithUnits.launcherMassDriverTubeMaterial1Cost.value
    specs['rampTubeWallTotalMass'] = {value: rampTubeWallTotalMass, units: "kg"}
    const launcherRampTubeWallCostOfMaterials = rampTubeWallTotalMass * launcherMassDriverTubeMaterial0Cost
    specs['launcherRampTubeWallCostOfMaterials'] = {value: launcherRampTubeWallCostOfMaterials, units: "USD"}
    print("launcherRampTubeWallCostOfMaterials, ", myFormat(launcherRampTubeWallCostOfMaterials/1e9, 3), "B USD")

    // Brackets
    // Todo: Borrowing the bracket cross-section from the massdriver for the ramp, but ramp should probably have its own unique design.
    const nutDecelerationBracketsTotalMass = brackets?brackets.stations.reduce((mass,station)=>{
      const entry=brackets.profiles.get(station.key)
      return mass+((station.phase==='braking'||station.phase==='fork')&&entry.descriptor.bearings.length
        ?entry.profile.area*brackets.thickness*bracketDensity:0)
    },0):specs['massDriverBracketMass'].value * nutDecelerationNumBrackets
    const rampBracketMass=(brackets?.regions.ramp.volume??0)*bracketDensity
    const rampBracketMaterialCost=rampBracketMass*bracketPrice
    const recoveryBracketMass=(brackets?.regions.recovery.volume??0)*bracketDensity
    const recoveryBracketCost=recoveryBracketMass*bracketPrice
    const eetBracketMass=(brackets?.regions.eet.volume??0)*bracketDensity
    const eetBracketCost=eetBracketMass*bracketPrice
    specs.launcherRampBracketMass={value:rampBracketMass,units:'kg'}
    specs.launcherRampBracketCost={value:rampBracketMaterialCost,units:'USD'}
    specs.launcherRecoveryBracketMass={value:recoveryBracketMass,units:'kg'}
    specs.launcherRecoveryBracketCost={value:recoveryBracketCost,units:'USD'}
    specs.launcherElevatedTubeBracketMass={value:eetBracketMass,units:'kg'}
    specs.launcherElevatedTubeBracketCost={value:eetBracketCost,units:'USD'}
    specs['nutDecelerationBracketsTotalMass'] = {value: nutDecelerationBracketsTotalMass, units: "kg"}
    const launcherNutDecelerationBracketsCostOfMaterials = dParamWithUnits['launcherMassDriverScrewBracketMaterialCost'].value * nutDecelerationBracketsTotalMass
    specs['launcherNutDecelerationBracketsCostOfMaterials'] = {value: launcherNutDecelerationBracketsCostOfMaterials, units: "USD"}
    print("launcherNutDecelerationBracketsCostOfMaterials, ", myFormat(launcherNutDecelerationBracketsCostOfMaterials/1e9, 3), "B USD")

    // Rails
    // Todo: Borrowing the rail cross-section from the massdriver for the ramp, but ramp should probably have its own unique design.
    const rampRailsTotalVolume = specs['massDriverRailCrosssectionalArea'].value * rails.ramp.length
    specs['rampRailsTotalVolume'] = {value: rampRailsTotalVolume, units: "m3"}
    const rampRailsTotalMass = rampRailsTotalVolume * massDriverRailMaterialDensity
    specs['rampRailsTotalMass'] = {value: rampRailsTotalMass, units: "kg"}
    const launcherRampRailsCostOfMaterials = rampRailsTotalMass * dParamWithUnits['launcherMassDriverRailMaterialCost'].value
    specs['launcherRampRailsCostOfMaterials'] = {value: launcherRampRailsCostOfMaterials, units: "USD"}
    print("launcherRampRailsCostOfMaterials, ", myFormat(launcherRampRailsCostOfMaterials/1e9, 3), "B USD")

    // Deceleration Screws
    // Borrowing the ramp values for screws from launcherMassDriver...
    const launcherNutDecelerationScrewMass = massDriverScrewCrosssectionalArea * this.nutDecelerationScrewSegmentExactLength * launcherMassDriverScrewMaterialDensity
    const launcherNutDecelerationScrewMaterialCost = launcherNutDecelerationScrewMass * launcherMassDriverScrewMaterialPricePerKgBuy
    const launcherNutDecelerationScrewMaterialProceedsFromRecycling = launcherNutDecelerationScrewMass * launcherMassDriverScrewMaterialPricePerKgSell

    const launcherNutDecelerationScrewsTotalMass =  this.nutDecelerationScrewSegments * launcherMassDriverNumScrews * launcherNutDecelerationScrewMass
    specs['launcherNutDecelerationScrewsTotalMass'] = {value: launcherNutDecelerationScrewsTotalMass, units: "kg"}
    print("launcherNutDecelerationScrewsTotalMass", myFormat(launcherNutDecelerationScrewsTotalMass/1e9, 2), "B kg")

    const launcherNutDecelerationScrewsCostOfMaterials = launcherNutDecelerationScrewMaterialCost * this.nutDecelerationScrewSegments * launcherMassDriverNumScrews
    specs['launcherNutDecelerationScrewsCostOfMaterials'] = {value: launcherNutDecelerationScrewsCostOfMaterials, units: "USD"}
    print('launcherNutDecelerationScrewsCostOfMaterials', myFormat(launcherNutDecelerationScrewsCostOfMaterials/1e9, 3), "B USD")

    const launcherNutDecelerationScrewsProceedsFromRecycling = launcherNutDecelerationScrewMaterialProceedsFromRecycling * this.nutDecelerationScrewSegments * 2
    specs['launcherNutDecelerationScrewsProceedsFromRecycling'] = {value: launcherNutDecelerationScrewsProceedsFromRecycling, units: "USD"}
    print('launcherNutDecelerationScrewsProceedsFromRecycling', myFormat(launcherNutDecelerationScrewsProceedsFromRecycling/1e9, 3), "B USD")

    const decelerationHardware=allocateNutDecelerationHardware({separateRecovery:!!recoveryCosts,
      bracketMass:brackets?0:nutDecelerationBracketsTotalMass,screwMass:launcherNutDecelerationScrewsTotalMass,
      bracketMaterialCost:brackets?0:launcherNutDecelerationBracketsCostOfMaterials,
      screwMaterialCost:launcherNutDecelerationScrewsCostOfMaterials})
    if(recoveryCosts) {
      recoveryCosts.total+=decelerationHardware.recoveryCost+recoveryBracketCost
      specs.launcherRecoveryInfrastructureCost.value=recoveryCosts.total
      specs.launcherRecoveryDecelerationHardwareMass={value:decelerationHardware.recoveryMass+recoveryBracketMass,units:'kg'}
      specs.launcherRecoveryDecelerationHardwareCost={value:decelerationHardware.recoveryCost+recoveryBracketCost,units:'USD'}
    }

    // Only hardware physically allocated to the ramp contributes to ramp mass and cost.
    const totalRampMass = decelerationHardware.rampMass + rampBracketMass + rampRailsTotalMass + rampTubeWallTotalMass + rampTubeLinerMass
    specs.launcherRampTotalMass={value:totalRampMass,units:'kg'}

    const rampMassPerMeter = totalRampMass / this.launcherRampLength
    specs['rampMassPerMeter'] = {value: rampMassPerMeter, units: "kg/m"}
    print("rampMassPerMeter, ", myFormat(rampMassPerMeter), "kg/m")

    // Tunneling costs
    const tunnelRadius = dParamWithUnits['launcherMassDriverTubeInnerRadius'].value + 1.0
    const tunnelingCostPerMeter = tram.tunnelingCostPerMeter(tunnelRadius)
    const rampTerrainProfile=this.terrainProfiles?.routes.find(route=>route.name==='vehicle')
    const nutTerrainProfile=this.terrainProfiles?.routes.find(route=>route.name==='adaptive-nut')
    const fork=this.tubeFork
    const rampTunnelRate=(distance,radius)=>tram.tunnelingCostPerMeter(radius+1)
    const rampConstruction=terrainConstructionEstimate(rampTerrainProfile,{to:this.launcherRampLength,
      massPerMeter:totalRampMass/this.launcherRampLength,radius:fork?.rampRadius??dParamWithUnits.launcherMassDriverTubeInnerRadius.value,
      rampMotion:this.launchRampCurve[1].profile,tunnelRate:rampTunnelRate,params:dParamWithUnits,hasOcean:planetSpec.hasOcean===true,sectionName:'ramp',ellipsoid:planetSpec.ellipsoid,terrainSampler:this.tubeModelObject.sampleTerrainHeight})
    const launcherRampTunnelingCost=rampConstruction?.tunnelCost??0
    constructionSummary.ramp=rampConstruction
    const rampMoorings=recordMoorings('ramp',totalRampMass/this.launcherRampLength)
    const rampSupportCost=(rampConstruction?.supportCost??0)+rampMoorings.cost+rampMoorings.anchorCost
    const writeTerrainSpecs=(prefix,construction,length)=>{
      for(const [suffix,key,units] of [['UndergroundLength','tunnelLength','m'],['AboveGroundLength','supportedLength','m'],
        ['UnderwaterSupportedLength','underwaterLength','m'],['TerrainUnknownLength','unknownLength','m'],
        ['TubeSupportCost','supportCost','USD'],['TubeSupportMass','supportMass','kg']])
        specs[prefix+suffix]={value:construction?.[key]??(key==='unknownLength'?length:0),units}
    }
    writeTerrainSpecs('launcherRamp',rampConstruction,this.launcherRampLength)
    if(!recoveryCosts)writeTerrainSpecs('launcherRecovery',null,0)
    if(recoveryCosts) {
      const length=recoveryCosts.specs.adaptiveNutRecoveryTunnelLength.value
      const shellMass=(recoveryCosts.recoveryWallVolume??length*specs.massDriverTubeWallCrosssectionalArea.value)*launcherMassDriverTubeMaterial0Density+
        (recoveryCosts.recoveryLinerVolume??length*specs.massDriverTubeLinerCrosssectionalArea.value)*dParamWithUnits.launcherMassDriverTubeMaterial1Density.value
      const recoveryMassPerMeter=(shellMass+rails.recovery.mass+decelerationHardware.recoveryMass+recoveryBracketMass)/length
      const recoveryMoorings=recordMoorings('recovery',recoveryMassPerMeter)
      const construction=terrainConstructionEstimate(nutTerrainProfile,{from:fork.end,
        massPerMeter:recoveryMassPerMeter,
        radius:fork.radius,tunnelRate:(distance,radius)=>tram.tunnelingCostPerMeter(radius+1),params:dParamWithUnits,hasOcean:planetSpec.hasOcean===true,sectionName:'recovery',ellipsoid:planetSpec.ellipsoid,terrainSampler:this.tubeModelObject.sampleTerrainHeight})
      constructionSummary.recovery=construction
      writeTerrainSpecs('launcherRecovery',construction,length)
      if(construction) {
        const oldTunnelCost=specs.adaptiveNutRecoveryTunnelCost.value
        const tunnelCost=construction.tunnelCost
        recoveryCosts.total+=tunnelCost-oldTunnelCost+construction.supportCost+recoveryMoorings.cost+recoveryMoorings.anchorCost+recoveryMoorings.concreteCost
        specs.adaptiveNutRecoveryTubeCost.value+=recoveryMoorings.concreteCost
        specs.adaptiveNutRecoveryTunnelCost.value=tunnelCost
        specs.adaptiveNutRecoveryTunnelLength.value=construction.tunnelLength
        specs.launcherRecoveryInfrastructureCost.value=recoveryCosts.total
      }
    }
    if(!recoveryCosts)recordMoorings('recovery',0)
    this.constructionEngineering=constructionSummary
    this.concreteEngineering=concreteSummary
    this.engineeringSectionRows=sectionEngineeringRows({construction:constructionSummary,moorings:mooringSummary,concrete:concreteSummary})
    this.mooringEngineering=mooringSummary
    const allMoorings=Object.values(mooringSummary)
    specs.launcherMooringMaterialMass={value:allMoorings.reduce((n,m)=>n+m.mass,0),units:'kg'}
    specs.launcherMooringMaterialCost={value:allMoorings.reduce((n,m)=>n+m.cost,0),units:'USD'}
    specs.launcherMooringAnchorCount={value:allMoorings.reduce((n,m)=>n+m.anchorCount,0),units:''}
    specs.launcherMooringAnchorCost={value:allMoorings.reduce((n,m)=>n+m.anchorCost,0),units:'USD'}
    specs.launcherMooringDM20Price={value:mooringSummary.massDriver.price,units:'USD/kg'}
    specs.launcherMooringBallastMass={value:Object.values(concreteSummary).reduce((n,m)=>n+m.mass,0),units:'kg'}
    specs.launcherMooringBallastCost={value:Object.values(concreteSummary).reduce((n,m)=>n+m.cost,0),units:'USD'}
    specs.launcherSubmergedTubeConcreteVolume={value:Object.values(concreteSummary).reduce((n,m)=>n+m.volume,0),units:'m3'}
    specs.launcherSubmergedTubeConcreteMass={value:Object.values(concreteSummary).reduce((n,m)=>n+m.concreteMass,0),units:'kg'}
    specs.launcherSubmergedTubeReinforcementMass={value:Object.values(concreteSummary).reduce((n,m)=>n+m.steelMass,0),units:'kg'}
    specs.launcherMooringEngineeringFactor={value:dParamWithUnits.launcherMooringEngineeringFactor.value,units:''}
    specs['launcherRampTunnelingCost'] = {value: launcherRampTunnelingCost, units: "USD"}
    print("launcherRampTunnelingCost, ", myFormat(launcherRampTunnelingCost/1e9, 3), "B USD")

    // ToDo: Tunnelling isn't really a "materials cost"...
    const launcherRampTotalMaterialsCost = 
      launcherRampTubeWallCostOfMaterials + rampTubeLinerCost +
      decelerationHardware.rampMaterialCost + rampBracketMaterialCost +
      launcherRampRailsCostOfMaterials + (mooringSummary.ramp?.concreteCost??0)
    specs['launcherRampTotalMaterialsCost'] = {value: launcherRampTotalMaterialsCost, units: "USD"}
    print("launcherRampTotalMaterialsCost, ", myFormat(launcherRampTotalMaterialsCost/1e9, 2), "B USD/m")
      
    const launcherRampTotalCost = launcherRampTotalMaterialsCost + launcherRampTunnelingCost + rampSupportCost
    specs['launcherRampTotalCost'] = {value: launcherRampTotalCost, units: "USD"}
    print("launcherRampTotalCost, ", myFormat(launcherRampTotalCost/1e9, 3), "B USD")

    // Elevated Evacuated Tube (EVT) - Aeronautically Supported Case  
    // The launch sled brakes along the track in the tube from the end of the ramp until it stops short of the
    // exit airlock (see the trajectory's launchSledBrakingCurve and trackBraking.js; gravity helps as it climbs).
    const breakingGuidwayLength = this.launchSledBrakingDistance ?? launcherElevatedEvacuatedTubeLength
    const launchSledInitialSpeed = this.launcherRampExitSpeed
    const launchSledDeceleration = this.launchSledBrakingDeceleration ?? launchSledInitialSpeed**2 / (2 * breakingGuidwayLength)
    specs['launchSledDeceleration'] = {value: launchSledDeceleration, units: "m/s²"}
    print("launchSledDeceleration, ", myFormat(launchSledDeceleration), "m/s²")

    const launchSledBrakingForce = mSled * launchSledDeceleration
    specs['launchSledBrakingForce'] = {value: launchSledBrakingForce, units: "N"}
    print("launchSledBrakingForce, ", myFormat(launchSledBrakingForce/1e6, 3), "MN")

    const launchSledBrakingGuidewayCrosssectionalArea = rails.eet.area

    const launchSledBrakingGuidewayDiameter = Math.sqrt(4 * launchSledBrakingGuidewayCrosssectionalArea / Math.PI)
    specs['launchSledBrakingGuidewayDiameter'] = {value: launchSledBrakingGuidewayDiameter, units: "m"}
    print("launchSledBrakingGuidewayDiameter, ", myFormat(launchSledBrakingGuidewayDiameter*100, 2), "cm")

    const launchSledBrakingGuidewayMassPerMeter = rails.eet.massPerMeter
    specs['launchSledBrakingGuidewayMassPerMeter'] = {value: launchSledBrakingGuidewayMassPerMeter, units: "kg/m"}
    print("launchSledBrakingGuidewayMassPerMeter, ", myFormat(launchSledBrakingGuidewayMassPerMeter, 2), "kg/m")

    const launchSledKineticEnergy = 0.5 * mSled * launchSledInitialSpeed**2
    specs['launchSledKineticEnergy'] = {value: launchSledKineticEnergy, units: "J"}
    print("launchSledKineticEnergy, ", myFormat(launchSledKineticEnergy/1e9, 3), "GJ")

    const launchSledBreakingGuidewayEnergyPerMeter = launchSledKineticEnergy / breakingGuidwayLength
    specs['launchSledBreakingGuidewayEnergyPerMeter'] = {value: launchSledBreakingGuidewayEnergyPerMeter, units: "J/m"}
    print("launchSledBreakingGuidewayEnergyPerMeter, ", myFormat(launchSledBreakingGuidewayEnergyPerMeter/1e6, 3), "MJ/m")

    const launchSledBrakingGuidewayHeatCapacity = 930 // J/kg-K - Assume Aluminum 7075-T6
    const launchSledBrakingGuidewayTemperatureRisePerLaunch = launchSledBreakingGuidewayEnergyPerMeter / (launchSledBrakingGuidewayMassPerMeter * launchSledBrakingGuidewayHeatCapacity)
    specs['brakingGuidewayTemperatureRise'] = {value: launchSledBrakingGuidewayTemperatureRisePerLaunch, units: "K"}
    print("launchSledBrakingGuidewayTemperatureRisePerLaunch, ", myFormat(launchSledBrakingGuidewayTemperatureRisePerLaunch, 2), "K")

    // Evacuated Tube
    const launcherElevatedEvacuatedTubeTubeCostPerMeter = 6047.9 * 1e6 / 52582 // "Spirit Aerosystems Annual Report and Form 10-K", https://investor.spiritaero.com/filings-financials/FinancialDocs/default.aspx net revenues divided by meters of fuselage they produced in 2023.
    specs['launcherElevatedEvacuatedTubeTubeCostPerMeter'] = {value: launcherElevatedEvacuatedTubeTubeCostPerMeter, units: "USD/m"}
    print("launcherElevatedEvacuatedTubeTubeCostPerMeter, ", myFormat(launcherElevatedEvacuatedTubeTubeCostPerMeter), "USD/m")

    const launcherElevatedEvacuatedTubeTubeCost = launcherElevatedEvacuatedTubeTubeCostPerMeter * launcherElevatedEvacuatedTubeLength
    specs['launcherElevatedEvacuatedTubeTubeCost'] = {value: launcherElevatedEvacuatedTubeTubeCost, units: "USD"}
    print("launcherElevatedEvacuatedTubeTubeCost, ", myFormat(launcherElevatedEvacuatedTubeTubeCost/1e9, 3), "B USD")

    const id = dParamWithUnits['elevatedEvacuatedTubeInnerRadius'].value
    const od = id + dParamWithUnits['elevatedEvacuatedTubeThickness'].value
    const elevatedEvacuatedTubeCrosssectionalArea = Math.PI * (od**2 - id**2)
    const launcherElevatedEvacuatedTubeTubeMass = launcherElevatedEvacuatedTubeLength * elevatedEvacuatedTubeCrosssectionalArea * rails.eet.density // aeronautical aluminum shell, not the launch tunnel material
    specs['launcherElevatedEvacuatedTubeTubeMass'] = {value: launcherElevatedEvacuatedTubeTubeMass, units: "kg"}
    print("launcherElevatedEvacuatedTubeTubeMass, ", myFormat(launcherElevatedEvacuatedTubeTubeMass), "kg")

    const launcherElevatedEvacuatedTubeBuoyancyPerMeter = od**2 * Math.PI * planetSpec.airDensityAtAltitude(dParamWithUnits['launcherRampExitAltitude'].value) 
    specs['launcherElevatedEvacuatedTubeBuoyancyPerMeter'] = {value: launcherElevatedEvacuatedTubeBuoyancyPerMeter, units: "kg/m"}
    print("launcherElevatedEvacuatedTubeBuoyancyPerMeter, ", myFormat(launcherElevatedEvacuatedTubeBuoyancyPerMeter), "kg/m")

    // Lift Nacells
    // Cost per kg supported calculation for a quadcopter (https://www.tytorobotics.com/blogs/articles/the-drone-design-loop-for-brushless-motors-and-propellers?srsltid=AfmBOooBz13gKru7SlW1_dhMBbeBSmaH4XScp-2CpOyOJeFcZDF39_9m)
    // const motorMass = 0.148
    // const propellerMass = 0.0135
  
    // Payload mass is calculated by subtracting dry mass (not including batteries) from maximum takeoff mass
    // Base this on XAGV40, which has a maximum takeoff mass of 44 kg, a dry mass of 20 kg, and costs $5000
    const XAGV40MaxTakeoffMass = 44 // kg
    const XAGV40DryMass = 20 // kg
    const XAGV40VehicleCost = 5000 // USD
    const XAGV40PayloadMass = XAGV40MaxTakeoffMass - XAGV40DryMass
    const aeronauticLiftCapitalCostPerKgOfPayload = XAGV40VehicleCost / XAGV40PayloadMass
    specs['aeronauticLiftCapitalCostPerKgOfPayload'] = {value: aeronauticLiftCapitalCostPerKgOfPayload, units: "USD/kg"}
    print("aeronauticLiftCapitalCostPerKgOfPayload, ", myFormat(aeronauticLiftCapitalCostPerKgOfPayload), "USD/kg")
    const suspension=this.tubeSuspensionEngineering
    const cableGeometry=suspension?(suspension.estimate??=suspensionCableEstimate(suspension)):null
    // Geometry can be cached; material density and price follow their current controls.
    const cableMass=(cableGeometry?.volume??0)*dParamWithUnits.tetherFiberDensityCarbonFiber.value
    const cables=cableGeometry?{...cableGeometry,mass:cableMass,cost:cableMass*dParamWithUnits.tetherFiberCostCarbonFiber.value}:null
    const elevatedTubeSupportedMass=launcherElevatedEvacuatedTubeTubeMass+rails.eet.mass+eetBracketMass
    const support=tubeSupportCosts({tubeMass:elevatedTubeSupportedMass,
      baselineFanMass:elevatedTubeSupportedMass*XAGV40DryMass/XAGV40PayloadMass,
      baselineFanCapitalCost:aeronauticLiftCapitalCostPerKgOfPayload*elevatedTubeSupportedMass,cables})
    specs.launcherElevatedEvacuatedTubeRingSupportedFraction={value:cables?.supportedFraction??0,units:''}
    specs.launcherSuspensionCableLength={value:cables?.length??0,units:'m'}
    specs.launcherSuspensionCableMass={value:cables?.mass??0,units:'kg'}
    specs.launcherSuspensionCableCost={value:support.cableCost,units:'USD'}
    specs.launcherLiftFanMass={value:support.fanMass,units:'kg'}
    const launcherAeronauticLiftTotalCapitalCost = support.fanCapitalCost
    specs['launcherAeronauticLiftTotalCapitalCost'] = {value: launcherAeronauticLiftTotalCapitalCost, units: "USD"}
    print("launcherAeronauticLiftTotalCapitalCost, ", myFormat(launcherAeronauticLiftTotalCapitalCost/1e9, 3), "B USD")

    const elevatedEvacuatedTubeTotalMass = support.totalMass
    specs['elevatedEvacuatedTubeTotalMass'] = {value: elevatedEvacuatedTubeTotalMass, units: "kg"}
    print("elevatedEvacuatedTubeTotalMass, ", myFormat(elevatedEvacuatedTubeTotalMass/1e6, 2), "M kg")

    const elevatedEvacuatedTubeTotalMassPerMeter = elevatedEvacuatedTubeTotalMass / launcherElevatedEvacuatedTubeLength
    specs['elevatedEvacuatedTubeTotalMassPerMeter'] = {value: elevatedEvacuatedTubeTotalMassPerMeter, units: "kg/m"}
    print("elevatedEvacuatedTubeTotalMassPerMeter, ", myFormat(elevatedEvacuatedTubeTotalMassPerMeter), "kg/m")

    const launcherElevatedEvacuatedTubeTotalCost = launcherElevatedEvacuatedTubeTubeCost + launcherAeronauticLiftTotalCapitalCost + support.cableCost + rails.eet.cost + eetBracketCost
    specs['launcherElevatedEvacuatedTubeTotalCost'] = {value: launcherElevatedEvacuatedTubeTotalCost, units: "USD"}
    print("launcherElevatedEvacuatedTubeTotalCost, ", myFormat(launcherElevatedEvacuatedTubeTotalCost/1e9, 3), "B USD")

    // Total Launcher Capital Cost
    const recoveryLength=this.terrainProfiles?.routes.find(r=>r.name==='adaptive-nut')?.lengthMeters??1
    this.tubeCostModel={nominalRadius:dParamWithUnits.launcherMassDriverTubeInnerRadius.value,
      forkEnd:this.tubeFork?.end??Infinity,rampRadius:this.tubeFork?.rampRadius??dParamWithUnits.launcherMassDriverTubeInnerRadius.value,
      hasOcean:planetSpec.hasOcean===true,eet:launcherElevatedEvacuatedTubeTotalCost/launcherElevatedEvacuatedTubeLength,
      massDriver:{hardware:(launcherMassDriverBracketsCostOfMaterials+launcherMassDriverRailsCostOfMaterials+launcherMassDriverScrewsCostOfMaterials+launcherMassDriverScrewMotorsCost)/launcherMassDriverLength,
        installedMass:this.tubeWallMassPerMeter.massDriver},
      ramp:{hardware:(rampBracketMaterialCost+launcherRampRailsCostOfMaterials+decelerationHardware.rampMaterialCost)/this.launcherRampLength,installedMass:totalRampMass/this.launcherRampLength},
      recovery:recoveryCosts?{hardware:(rails.recovery.cost+decelerationHardware.recoveryCost+recoveryBracketCost)/Math.max(1,recoveryLength-(this.tubeFork?.end??0)),
        installedMass:this.tubeWallMassPerMeter.recovery,endCap:concreteSummary.recovery.endCapCost/Math.max(1,recoveryLength-(this.tubeFork?.end??0))}:null,
      construction:constructionSummary,moorings:mooringSummary}
    if(costOnly)return
    const launcherTotalCapitalCost = launcherMassDriverTotalCost + launcherRampTotalCost + launcherElevatedEvacuatedTubeTotalCost + (recoveryCosts?.total ?? 0)
    specs['launcherTotalCapitalCost'] = {value: launcherTotalCapitalCost, units: "USD"}
    print("launcherTotalCapitalCost, ", myFormat(launcherTotalCapitalCost/1e9, 3), "B USD")

    // Per Meter Costs
    const launcherMassDriverTotalCostPerMeter = launcherMassDriverTotalCost / launcherMassDriverLength
    specs['launcherMassDriverTotalCostPerMeter'] = {value: launcherMassDriverTotalCostPerMeter, units: "USD/m"}
    print("launcherMassDriverTotalCostPerMeter, ", myFormat(launcherMassDriverTotalCostPerMeter), "USD/m")

    const launcherRampTotalCostPerMeter = launcherRampTotalCost / launcherRampLength
    specs['launcherRampTotalCostPerMeter'] = {value: launcherRampTotalCostPerMeter, units: "USD/m"}
    print("launcherRampTotalCostPerMeter, ", myFormat(launcherRampTotalCostPerMeter), "USD/m")

    const launcherElevatedEvacuatedTubeTotalCostPerMeter = launcherElevatedEvacuatedTubeTotalCost / launcherElevatedEvacuatedTubeLength
    specs['launcherElevatedEvacuatedTubeTotalCostPerMeter'] = {value: launcherElevatedEvacuatedTubeTotalCostPerMeter, units: "USD/m"}
    print("launcherElevatedEvacuatedTubeTotalCostPerMeter, ", myFormat(launcherElevatedEvacuatedTubeTotalCostPerMeter), "USD/m")

    // Total proceeds from recycling
    const launcherTotalProceedsFromRecycling =
      launcherMassDriverScrewsProceedsFromRecycling + 
      launcherNutDecelerationScrewsProceedsFromRecycling
    specs['launcherTotalProceedsFromRecycling'] = {value: launcherTotalProceedsFromRecycling, units: "USD"}
    print("launcherTotalProceedsFromRecycling, ", myFormat(launcherTotalProceedsFromRecycling/1e9, 3), "B USD")

    // Total Capital Cost after subtracting proceeds from recycling
    const launcherTotalCapitalCostAfterRecycling = launcherTotalCapitalCost - launcherTotalProceedsFromRecycling
    specs['launcherTotalCapitalCostAfterRecycling'] = {value: launcherTotalCapitalCostAfterRecycling, units: "USD"}
    print("launcherTotalCapitalCostAfterRecycling, ", myFormat(launcherTotalCapitalCostAfterRecycling/1e9, 3), "B USD")

    // Operating costs
    const marsTransferWindowDurationInHours = 2 // hours
    const marsTransferSeasonDurationInDays = TRANSFER_SEASON_DAYS // days
    const numLaunchesPerMarsTransferSeason = dParamWithUnits['numLaunchesPerMarsTransferSeason'].value
    const marsTransferWindowDuration = marsTransferWindowDurationInHours * 3600 // sec
    const marsTransferSeasonDuration = marsTransferSeasonDurationInDays * 24 * 3600 // sec
    const averageLaunchesPerMarsTransferWindow = numLaunchesPerMarsTransferSeason / marsTransferSeasonDurationInDays
    specs['averageLaunchesPerMarsTransferWindow'] = {value: averageLaunchesPerMarsTransferWindow, units: 'launches'}
    const numLaunchesPerDay = dailyStashingCapacity(dParamWithUnits)
    specs['numLaunchesPerDay'] = {value: numLaunchesPerDay, units: 'launches/day'}
    const maxLaunchesPerMarsTransferWindow = numLaunchesPerDay
    specs['stashingFacilityDailyCapacity'] = {value: maxLaunchesPerMarsTransferWindow, units: 'launches'}
    specs['maxLaunchesPerMarsTransferWindow'] = {value: maxLaunchesPerMarsTransferWindow, units: "launches"}
    print("maxLaunchesPerMarsTransferWindow, ", myFormat(maxLaunchesPerMarsTransferWindow), "launches")
    const numberOfMarsTransferSeasons = dParamWithUnits['numberOfMarsTransferSeasons'].value
    const launchSpacingDuringWindow = (maxLaunchesPerMarsTransferWindow > 1) ? marsTransferWindowDuration / (maxLaunchesPerMarsTransferWindow-1) : marsTransferWindowDuration // sec // Note: Subtracting 1 because we can launch at the begining and end of the window.
    specs['launchSpacingDuringWindow'] = {value: launchSpacingDuringWindow, units: "sec"}
    print("launchSpacingDuringWindow, ", myFormat(launchSpacingDuringWindow), "sec")
    const launchVehicleMassDriverForwardAcceleration = dParamWithUnits['launchVehicleMassDriverForwardAcceleration'].value
    const launchVehicleRampUpwardAcceleration = dParamWithUnits['launchVehicleRampUpwardAcceleration'].value

    // Air friction of screw flights
    const P = dParamWithUnits['evacuatedTubeInteriorPressure'].value // Pa
    const T = dParamWithUnits['evacuatedTubeInteriorTemperature'].value // K
    const R = 287 // J/kg-K
    const airDensityInTube = P / (R * T) // kg/m3
    const fri = ro  // flight inner radius
    const fro = tr  // flight outer radius
    const threadLayout = this.threadLayout ?? tram.screwThreadLayout(dParamWithUnits)
    let totalFlightSpan = 0
    const dStep = 1000 // m
    const screwEndDistance = this.screwMotion?.screwEndDistance ?? launcherMassDriverLength + launcherRampLength
    for (let d = this.launcherMassDriver1Length; d<screwEndDistance; d+=dStep) {
      const starts = threadLayout.flightsAt(d)
      totalFlightSpan += launcherMassDriverNumScrews * starts * Math.min(dStep, screwEndDistance - d)
    }
    const Cd = 1.2 // Drag coefficient of flat plate perpendicular to flow
    // Fusion360 stress simulations determined that the screw flight tips can travel at 530 m/s with an engineering factor of 1.5
    const launcherMassDriverScrewAngularVelocity = dParamWithUnits['launcherMassDriverScrewMaxTipSpeed'].value / tr

    // dτ=dD⋅r=0.5 ρ C_d l ω^2 r^3 dr
    // Integrating from r=fri to r=fro:
    // τ=0.5 ρ C_d l ω^2 (fro^4 - fri^4)/4
    const torqueToOvercomeScrewFlightAirFriction = 0.5 / 4 * airDensityInTube * Cd * totalFlightSpan * launcherMassDriverScrewAngularVelocity**2 * (fro**4 - fri**4)
    const powerToOvercomeScrewFlightAirFriction = torqueToOvercomeScrewFlightAirFriction * launcherMassDriverScrewAngularVelocity
    specs['powerToOvercomeScrewFlightAirFriction'] = {value: powerToOvercomeScrewFlightAirFriction, units: "W"}
    print("powerToOvercomeScrewFlightAirFriction", myFormat(powerToOvercomeScrewFlightAirFriction/1e9, 2), "GW")
    // Note this is really just an upper bound based on a still air assumption.
    // In practice the screws will circulate the rarified air within the tube rather than pushing against still air
    // resulting in much less drag and much lower power requirements.

    // Aeronautic lift
    const wholesaleCostOfElectricity = dParamWithUnits['wholesaleCostOfElectricity'].value
    print("wholesaleCostOfElectricity, ", myFormat(wholesaleCostOfElectricity, 6), "USD/J")

    const costOfGeneratingLiftAeronautically = 7e-7 * support.powerFactor // USD/N/s  From below Eq.42 in "The Techno-Economic Viability of Actively Supported Structures for Terrestrial Transit and Space Launch"
    const forceOfGravityOnTube = elevatedTubeSupportedMass * 9.81
    const liftForceRequired = forceOfGravityOnTube
    const costOfAeronauticLiftPerSeason = liftForceRequired * marsTransferSeasonDuration * costOfGeneratingLiftAeronautically
    specs['costOfAeronauticLiftPerSeason'] = {value: costOfAeronauticLiftPerSeason, units: "USD"}
    print("costOfAeronauticLiftPerSeason, ", myFormat(costOfAeronauticLiftPerSeason/1e9, 3), "B USD")
    const liftDuration = numberOfMarsTransferSeasons * marsTransferSeasonDuration // 10 mars transfer seasons times 14 days per season
    const launcherAeronauticLiftTotalOperatingCost = liftForceRequired * liftDuration * costOfGeneratingLiftAeronautically
    specs['launcherAeronauticLiftTotalOperatingCost'] = {value: launcherAeronauticLiftTotalOperatingCost, units: "USD"}
    print("launcherAeronauticLiftTotalOperatingCost", myFormat(launcherAeronauticLiftTotalOperatingCost/1e9, 3), "B USD")

    const powerDrawOfLiftNacels = liftForceRequired * costOfGeneratingLiftAeronautically / wholesaleCostOfElectricity
    specs['powerDrawOfLiftNacels'] = {value: powerDrawOfLiftNacels, units: "W"}
    print("powerDrawOfLiftNacels", myFormat(powerDrawOfLiftNacels/1e9, 2), "GW")

    const hvdcCableVoltage = dParamWithUnits['elevatedEvacuatedTubeHvdcCableVoltage'].value
    const hvdcCableCurrent = powerDrawOfLiftNacels / hvdcCableVoltage // A
    const hvdcCableAllowableCurrentDensity = dParamWithUnits['elevatedEvacuatedTubeHvdcCableCurrentDensity'].value // Ohm/m
    const hvdcCableCrossSectionalArea = hvdcCableCurrent / hvdcCableAllowableCurrentDensity // m^2
    const hvdcCableDiameter = Math.sqrt(hvdcCableCrossSectionalArea / Math.PI) * 2 // m
    specs['hvdcCableDiameter'] = {value: hvdcCableDiameter, units: "m"}
    print("hvdcCableDiameter", myFormat(hvdcCableDiameter, 3), "m")

    const hvdcCableMaterialDensity = dParamWithUnits['elevatedEvacuatedTubeHvdcCableMaterialDensity'].value // kg/m^3
    const hvdcCableMaterialCost = dParamWithUnits['elevatedEvacuatedTubeHvdcCableMaterialCost'].value // USD/kg
    // Multiply by two for the two cables (one for each direction of current), or by one if we use the elevated evacuated tube itself as a return path for the current
    // Divide by two because we can taper the cables down to almost zero at the ends of the tube
    const hvdcCablesMass = hvdcCableMaterialDensity * Math.PI * (hvdcCableDiameter/2)**2 * launcherElevatedEvacuatedTubeLength * 2 / 2 // kg
    specs['hvdcCablesMass'] = {value: hvdcCablesMass, units: "kg"}
    print("hvdcCablesMass", myFormat(hvdcCablesMass), "kg")
    const hvdcCablesCost = hvdcCablesMass * hvdcCableMaterialCost // USD
    specs['hvdcCablesCost'] = {value: hvdcCablesCost, units: "USD"}
    print("hvdcCablesCost", myFormat(hvdcCablesCost/1e9, 3), "B USD")

    const hvdcCableMassPortion = hvdcCablesMass / (hvdcCablesMass+launcherElevatedEvacuatedTubeTubeMass)
    specs['hvdcCableMassPortion'] = {value: hvdcCableMassPortion, units: "kg/kg"}
    print("hvdcCableMassPortion", myFormat(hvdcCableMassPortion, 2), "kg/kg")

    // Initial creation of the vacuum in the vacuum tubes
    // Vacuum Pump specs from: https://www.growinglabs.com/products/rvp-110-two-stage-rotary-vane-vacuum-pump?gad_source=1&gclid=CjwKCAjwl6-3BhBWEiwApN6_kj5CbITtjhMf7N07NNGxm2SC6dTHPM1wDLe9_f_T0EQ-Wnv4t35kShoCtz4QAvD_BwE
    const vacuumPumpPower = 3700 // W
    const vacuumPumpPumpingSpeed = 108/3600 // m^3/s
    const vacuumPumpUltimateTotalPressure = 3.75e-3 * 133.322 // torr converted to Pa
    const vacuumPumpUnitCost = 12129 // USD

    const entranceAirlockInnerRadius = dParamWithUnits['launcherMassDriverTubeInnerRadius'].value
    const launchVehicleLength = dParamWithUnits['launchVehicleBodyLength'].value + dParamWithUnits['launchVehicleNoseconeLength'].value
    const adaptiveNutLength = dParamWithUnits['adaptiveNutBodyLength'].value
    const entranceAirlockLength = launchVehicleLength + adaptiveNutLength + dParamWithUnits['launcherEntranceAirlockAdditionalLength'].value
    specs['entranceAirlockLength'] = {value: entranceAirlockLength, units: "m"}
    print("entranceAirlockLength, ", myFormat(entranceAirlockLength), "m")
    const entranceAirlockVolume = Math.PI * entranceAirlockInnerRadius**2 * entranceAirlockLength
    specs['entranceAirlockVolume'] = {value: entranceAirlockVolume, units: "m3"}
    print("entranceAirlockVolume, ", myFormat(entranceAirlockVolume), "m3")
    //const entranceAirlockPumpDownTime = entranceAirlockVolume / vacuumPumpingSpeed * Math.log(outsidePressure/vacuumPumpUltimateTotalPressure)  // https://www.youtube.com/watch?v=bb7E2HAIqp4
    const launcherMassDriverExitVelocity = dParamWithUnits['launcherMassDriverExitVelocity'].value
    const clutchActivationTimeAtExit = adaptiveNutLength / launcherMassDriverExitVelocity // s
    specs['clutchActivationTimeAtExit'] = {value: clutchActivationTimeAtExit, units: "s"}
    print("clutchActivationTimeAtExit, ", myFormat(clutchActivationTimeAtExit, 5), "s")

    const launcherMassDriverScrewRotationRate = dParamWithUnits['launcherMassDriverScrewRotationRate'].value // rad/s
    const screwRotationDuringClutchActivation = launcherMassDriverScrewRotationRate * clutchActivationTimeAtExit // rad (the rate is already in rad/s; it used to be multiplied by 2*pi again)
    specs['screwRotationDuringClutchActivation'] = {value: screwRotationDuringClutchActivation, units: "rad"}
    print("screwRotationDuringClutchActivation, ", myFormat(screwRotationDuringClutchActivation, 2), "rad")

    // Tube Evacuation
    const numberOfVacuumPumps = 10000
    const vacuumPumpingSpeed = vacuumPumpPumpingSpeed * numberOfVacuumPumps // m^3/s
    const outsidePressure = 101325 // Pa
    const insidePressure = dParamWithUnits['evacuatedTubeInteriorPressure'].value // Pa
    const interiorVolumeOfMassDiverTube = Math.PI * dParamWithUnits['launcherMassDriverTubeInnerRadius'].value**2 * launcherMassDriverLength
    const interiorVolumeOfRampTube = Math.PI * dParamWithUnits['launcherMassDriverTubeInnerRadius'].value**2 * launcherRampLength
    const interiorVolumeOfElevatedEvacuatedTube = Math.PI * id**2 * launcherElevatedEvacuatedTubeLength
    const interiorVolumeOfEvacuatedTubes = interiorVolumeOfMassDiverTube + interiorVolumeOfRampTube + interiorVolumeOfElevatedEvacuatedTube + (recoveryCosts?.volumeDelta ?? 0)
    specs['interiorVolumeOfEvacuatedTubes'] = {value: interiorVolumeOfEvacuatedTubes, units: "m3"}
    print("interiorVolumeOfEvacuatedTubes, ", myFormat(interiorVolumeOfEvacuatedTubes), "m3")
    const volumeOfNasasSpacePowerFacility = 22653 //m^3
    const tubeVolumeRelativeToNasaSpacePowerFacility = interiorVolumeOfEvacuatedTubes / volumeOfNasasSpacePowerFacility
    print("tubeVolumeRelativeToNasaSpacePowerFacility, ", myFormat(tubeVolumeRelativeToNasaSpacePowerFacility, 2), "times larger")
    specs['tubeVolumeRelativeToNasaSpacePowerFacility'] = {value: tubeVolumeRelativeToNasaSpacePowerFacility, units: "m3"}

    const launcherVacuumPumpsCapitalCost = vacuumPumpUnitCost * numberOfVacuumPumps
    specs['launcherVacuumPumpsCapitalCost'] = {value: launcherVacuumPumpsCapitalCost, units: "USD"}
    print("launcherVacuumPumpsCapitalCost, ", myFormat(launcherVacuumPumpsCapitalCost/1e9, 3), "B USD")

    const evacuatedTubesPumpDownTime = interiorVolumeOfEvacuatedTubes / vacuumPumpingSpeed * Math.log(outsidePressure/insidePressure)  // https://www.youtube.com/watch?v=bb7E2HAIqp4
    specs['evacuatedTubesPumpDownTime'] = {value: evacuatedTubesPumpDownTime, units: "s"}
    print("evacuatedTubesPumpDownTime, ", myFormat(evacuatedTubesPumpDownTime/2300/24), "days")  

    const powerToVacuumPumps = vacuumPumpPower * numberOfVacuumPumps // W
    specs['powerToVacuumPumps'] = {value: powerToVacuumPumps, units: "W"}
    print("powerToVacuumPumps, ", myFormat(powerToVacuumPumps/1e6, 2), "MW")

    const energyCostOfInitiallyPullingVacuumInsideTubes = evacuatedTubesPumpDownTime * powerToVacuumPumps * wholesaleCostOfElectricity
    specs['energyCostOfInitiallyPullingVacuumInsideTubes'] = {value: energyCostOfInitiallyPullingVacuumInsideTubes, units: "USD"}
    print("energyCostOfInitiallyPullingVacuumInsideTubes, ", myFormat(energyCostOfInitiallyPullingVacuumInsideTubes/1e9, 3), "B USD")

    // Maintaining the vacuum in the vacuum tubes

    // Airlock Evacuation

    // After each launch we will need to re-evacuate the airlock portion of the tube
    const launcherEvacuatedTubeExitAltitude = dParamWithUnits['launcherEvacuatedTubeExitAltitude'].value
    const exitAirlockLength = exitAirlockDistanceFromTubeExit(dParamWithUnits, planetSpec, this.launchVehicleAirSpeedAtExit)
    specs['exitAirlockLength'] = {value: exitAirlockLength, units: "m"}
    print("exitAirlockLength, ", myFormat(exitAirlockLength), "m")

    const exitAirlockVolume = Math.PI * id**2 * exitAirlockLength
    specs['exitAirlockVolume'] = {value: exitAirlockVolume, units: "m3"}
    print("exitAirlockVolume, ", myFormat(exitAirlockVolume), "m3")

    const exitAirlockPumpDownTime = exitAirlockVolume / vacuumPumpingSpeed * Math.log(outsidePressure/insidePressure)
    specs['exitAirlockPumpDownTime'] = {value: exitAirlockPumpDownTime, units: "s"}
    print("exitAirlockPumpDownTime, ", myFormat(exitAirlockPumpDownTime/60), "minutes")

    const energyToPullVacuumInsideExitAirlock = exitAirlockPumpDownTime * vacuumPumpPower * numberOfVacuumPumps
    specs['energyToPullVacuumInsideExitAirlock'] = {value: energyToPullVacuumInsideExitAirlock, units: "J"}
    print("energyToPullVacuumInsideExitAirlock, ", myFormat(energyToPullVacuumInsideExitAirlock), "J")

    const operatingCostOfPullingVacuumInsideExitAirlock = energyToPullVacuumInsideExitAirlock * wholesaleCostOfElectricity
    specs['operatingCostOfPullingVacuumInsideExitAirlock'] = {value: operatingCostOfPullingVacuumInsideExitAirlock, units: "USD"}
    print("operatingCostOfPullingVacuumInsideExitAirlock, ", myFormat(operatingCostOfPullingVacuumInsideExitAirlock), "USD")

    // Accelerating Vehicles
    const m0 = mVehicle + mPayload + initialPropellantMass
    specs['launchVehicleInitialMass'] = {value: m0, units: "kg"}
    print("launchVehicleInitialMass, ", myFormat(m0), "kg")

    const m1 = mVehicle + mPayload + this.remainingPropellantAfterFreeFlight
    specs['launchVehicleEarthDepartureMass'] = {value: m1, units: "kg"}
    print("launchVehicleEarthDepartureMass, ", myFormat(m1), "kg")

    const propellantMassUsedDuringFreeFlight = initialPropellantMass - this.remainingPropellantAfterFreeFlight
    specs['propellantMassUsedDuringFreeFlight'] = {value: propellantMassUsedDuringFreeFlight, units: "kg"}
    print("propellantMassUsedDuringFreeFlight, ", myFormat(propellantMassUsedDuringFreeFlight), "kg")

    const launchTrainMass = mAdaptiveNut + mSled + mVehicle + mPayload + initialPropellantMass
    specs['launchTrainMass'] = {value: launchTrainMass, units: "kg"}
    print("launchTrainMass, ", myFormat(launchTrainMass), "kg")
    const regenerativelyDeceleratedMass = mAdaptiveNut
    const massDriverExitSpeed = dParamWithUnits['launcherMassDriverExitVelocity'].value
    print("##### launcherMassDriverExitVelocity", massDriverExitSpeed)
    const launcherAccelerationEfficiency = dParamWithUnits['launcherAccelerationEfficiency'].value
    const launcherDecelerationEfficiency = dParamWithUnits['launcherDecelerationEfficiency'].value // Assume regenerative breaking is as efficient as accelerating

    specs['energyLostToDragWhileInTube'] = {value: this.energyLostToDragWhileInTube, units: 'J'}
    print("energyLostToDragWhileInTube, ", myFormat(this.energyLostToDragWhileInTube/1e9, 2), "GJ")
    specs['energyLostToDragWhileInAtmosphere'] = {value: this.energyLostToDragWhileInAtmosphere, units: 'J'}
    print("energyLostToDragWhileInAtmosphere, ", myFormat(this.energyLostToDragWhileInAtmosphere/1e9, 2), "GJ")

    const kineticEnergyOfLaunch = 0.5 * launchTrainMass * massDriverExitSpeed**2  // One half m v^2
    const kineticEnergyRecovered = 0.5 * regenerativelyDeceleratedMass * massDriverExitSpeed**2 // One half m v^2
    const massDriverEnergyConsumedPerLaunch = kineticEnergyOfLaunch / launcherAccelerationEfficiency - kineticEnergyRecovered * launcherDecelerationEfficiency
    specs['massDriverEnergyConsumedPerLaunch'] = {value: massDriverEnergyConsumedPerLaunch, units: "J"}
    print("massDriverEnergyConsumedPerLaunch, ", myFormat(massDriverEnergyConsumedPerLaunch/1e9, 2), "GJ")

    const massDriverPowerPerLaunch = massDriverEnergyConsumedPerLaunch / launchSpacingDuringWindow
    specs['massDriverPowerPerLaunch'] = {value: massDriverPowerPerLaunch, units: "W"}
    print("massDriverPowerPerLaunch, ", myFormat(massDriverPowerPerLaunch/1e9, 2), "GJ")

    const massDriverEnergyCostPerLaunch = massDriverEnergyConsumedPerLaunch * wholesaleCostOfElectricity
    specs['massDriverEnergyCostPerLaunch'] = {value: massDriverEnergyCostPerLaunch, units: "USD"}
    print("massDriverEnergyCostPerLaunch, ", myFormat(massDriverEnergyCostPerLaunch), "USD")

    const totalEnergyPerLaunch = massDriverEnergyConsumedPerLaunch + energyToPullVacuumInsideExitAirlock
    specs['totalEnergyPerLaunch'] = {value: totalEnergyPerLaunch, units: "J"}
    print("totalEnergyPerLaunch, ", myFormat(totalEnergyPerLaunch/1e9), "GJ")

    const portionOfEnergyLostToDragInTube = this.energyLostToDragWhileInTube / kineticEnergyOfLaunch
    specs['portionOfEnergyLostToDragInTube'] = {value: portionOfEnergyLostToDragInTube, units: "J/J"}
    print("portionOfEnergyLostToDragInTube, ", myFormat(portionOfEnergyLostToDragInTube, 6), "J/J")

    const powerRequirementsDuringLaunch = totalEnergyPerLaunch / launchSpacingDuringWindow // This is the power we need to supply, which get's absorbed by the flywheels in the screws.
    specs['powerRequirementsDuringLaunch'] = {value: powerRequirementsDuringLaunch, units: "W"}
    print("powerRequirementsDuringLaunch, ", (powerRequirementsDuringLaunch/1e6).toLocaleString('en-US', {maximumFractionDigits:2}), "MW")

    // Calculate the power from the launch train's mass, acceleration, exit speed, and energy conversion efficiency
    const earlierEMLaunchersEnergyConversionEfficiency = 0.5
    const peakPowerRequirementsOfEarlierEMLaunchers = launchTrainMass * launchVehicleMassDriverForwardAcceleration * massDriverExitSpeed / earlierEMLaunchersEnergyConversionEfficiency
    specs['peakPowerRequirementsOfEarlierEMLaunchers'] = {value: peakPowerRequirementsOfEarlierEMLaunchers, units: "W"}
    print("peakPowerRequirementsOfEarlierEMLaunchers, ", (peakPowerRequirementsOfEarlierEMLaunchers/1e6).toLocaleString('en-US', {maximumFractionDigits:2}), "MW")
  
    const totalEnergyCostPerLaunch = operatingCostOfPullingVacuumInsideExitAirlock + massDriverEnergyCostPerLaunch
    specs['totalEnergyCostPerLaunch'] = {value: totalEnergyCostPerLaunch, units: "USD"}
    print("totalEnergyCostPerLaunch, ", myFormat(totalEnergyCostPerLaunch), "USD")

    const totalEnergyDuringLaunchSeason = totalEnergyPerLaunch * numLaunchesPerMarsTransferSeason + (powerToOvercomeScrewFlightAirFriction + powerDrawOfLiftNacels) * marsTransferSeasonDuration // J
    specs['totalEnergyDuringLaunchSeason'] = {value: totalEnergyDuringLaunchSeason, units: "J"}
    print("totalEnergyDuringLaunchSeason, ", (totalEnergyDuringLaunchSeason/1e9).toLocaleString('en-US', {maximumFractionDigits:2}), "GJ")

    const powerRequirementsDuringLaunchSeason = totalEnergyPerLaunch * maxLaunchesPerMarsTransferWindow / (24*3600) + powerToOvercomeScrewFlightAirFriction + powerDrawOfLiftNacels // W
    specs['powerRequirementsDuringLaunchSeason'] = {value: powerRequirementsDuringLaunchSeason, units: "W"}
    print("powerRequirementsDuringLaunchSeason, ", (powerRequirementsDuringLaunchSeason/1e6).toLocaleString('en-US', {maximumFractionDigits:2}), "MW")

    const energyCostDuringLaunchSeason = totalEnergyDuringLaunchSeason * wholesaleCostOfElectricity
    specs['energyCostDuringLaunchSeason'] = {value: energyCostDuringLaunchSeason, units: "USD"}
    print("energyCostDuringLaunchSeason, ", (energyCostDuringLaunchSeason/1e6).toLocaleString('en-US', {maximumFractionDigits:2}), "M USD")

    const totalEnergyCostForAllLaunches = energyCostDuringLaunchSeason * numberOfMarsTransferSeasons
    specs['totalEnergyCostForAllLaunches'] = {value: totalEnergyCostForAllLaunches, units: "USD"}
    print("totalEnergyCostForAllLaunches, ", totalEnergyCostForAllLaunches.toLocaleString('en-US', {maximumFractionDigits:2}), "USD")

    // Calculate the loading that the launch sled must support
    const launchSledAndSpacecraftTotalMass = mSled + mVehicle + mPayload + initialPropellantMass
    specs['launchSledAndSpacecraftTotalMass'] = {value: launchSledAndSpacecraftTotalMass, units: "kg"}
    print("launchSledAndSpacecraftTotalMass, ", myFormat(launchSledAndSpacecraftTotalMass), "kg")

    const launchSledPeakNormalForce = launchSledAndSpacecraftTotalMass * (launchVehicleRampUpwardAcceleration+9.81)  // N
    specs['launchSledPeakNormalForce'] = {value: launchSledPeakNormalForce, units: "N"}
    print("launchSledPeakNormalForce, ", myFormat(launchSledPeakNormalForce/1e6, 2), "MN (", myFormat(launchSledPeakNormalForce/9.81/1e3, 2), "tons force)")

    const launchSledBodyLength = dParamWithUnits['launchSledBodyLength'].value
    const launchSledAirgapWidth = dParamWithUnits['launchSledAirgapWidth'].value
    const launchSledAirgapArea = launchSledBodyLength * launchSledAirgapWidth
    specs['launchSledAirgapArea'] = {value: launchSledAirgapArea, units: "m2"}
    print("launchSledAirgapArea, ", myFormat(launchSledAirgapArea), "m2")

    const permeabilityOfFreeSpace = dParamWithUnits['permeabilityOfFreeSpace'].value // H/m
    const launchSledMagneticFieldStrength = Math.sqrt(launchSledPeakNormalForce * permeabilityOfFreeSpace / launchSledAirgapArea)
    specs['launchSledMagneticFieldStrength'] = {value: launchSledMagneticFieldStrength, units: "T"}
    print("launchSledMagneticFieldStrength, ", myFormat(launchSledMagneticFieldStrength, 2), "T")

    const mro = launchSledAirgapWidth*3/16
    const mri = launchSledAirgapWidth/16
    const magnetCoreDensity = dParamWithUnits['launchSledElectromagnetCoreDensity'].value
    // Volume of a single electromagnet core (a semi-cylinder) times four for two on each side of the launch sled times the core material denisity
    const launchSledElectromagnetMass = 2 * launchSledBodyLength * Math.PI*(mro**2-mri**2) / 2 * magnetCoreDensity
    specs['launchSledElectromagnetMass'] = {value: launchSledElectromagnetMass, units: "kg"}
    print("launchSledElectromagnetMass, ", myFormat(launchSledElectromagnetMass), "kg")
    // There's are additional startup costs to spin up the screws, keep them spinning in a vaccum, and then stop them.
    // As the screws can serve as a spinning reserve for the national grid, these costs mght be offset by selling grid stabilization services
    // to power utilities. This is a complex calculation that is beyond the scope of this model.

    // Cost to produce the launch vehicles. Does not include the cost of ECLS systems, which are included in the payload mass.
    const launchVehicleCost = dParamWithUnits['launchVehicleCostPerKg'].value * mVehicle
    specs['launchVehicleCost'] = {value: launchVehicleCost, units: "USD"}
    print("launchVehicleCost, ", myFormat(launchVehicleCost/1e6, 2), "M USD")

    const totalLaunchVehicleCosts = launchVehicleCost * numLaunchesPerMarsTransferSeason * numberOfMarsTransferSeasons
    specs['totalLaunchVehicleCosts'] = {value: totalLaunchVehicleCosts, units: "USD"}
    print("totalLaunchVehicleCosts, ", myFormat(totalLaunchVehicleCosts/1e9, 3), "B USD")

    // Total Captital Costs
    const totalCapitalCosts = launcherTotalCapitalCost + launcherVacuumPumpsCapitalCost
    specs['totalCapitalCosts'] = {value: totalCapitalCosts, units: "USD"}
    print("Total Capital Costs: ", (totalCapitalCosts/1e9).toLocaleString('en-US', {maximumFractionDigits:2}), "B USD")
    
    // Seasonal Operating Costs
    const seasonalOperatingCosts = energyCostDuringLaunchSeason + launchVehicleCost * numLaunchesPerMarsTransferSeason
    specs['seasonalOperatingCosts'] = {value: seasonalOperatingCosts, units: "USD"}
    print("seasonalOperatingCosts, ", (seasonalOperatingCosts/1e9).toLocaleString('en-US', {maximumFractionDigits:2}), "B USD")

    // Total Operating Costs
    const totalOperatingCosts = totalEnergyCostForAllLaunches + totalLaunchVehicleCosts
    specs['totalOperatingCosts'] = {value: totalOperatingCosts, units: "USD"}
    print("totalOperatingCosts, ", (totalOperatingCosts/1e9).toLocaleString('en-US', {maximumFractionDigits:2}), "B USD")
    
    print("numLaunchesPerMarsTransferSeason", numLaunchesPerMarsTransferSeason)
    print("numberOfMarsTransferSeasons", numberOfMarsTransferSeasons)

    const propellantNeededForLandingOnMars = dParamWithUnits['propellantNeededForLandingOnMars'].value
    const payloadLandedOnMarsPerLaunch = Math.max(0, this.payloadPlusRemainingPropellant - propellantNeededForLandingOnMars)
    print("payloadLandedOnMarsPerLaunch", payloadLandedOnMarsPerLaunch.toLocaleString('en-US', {maximumFractionDigits:0}), "kg")

    const seasonalPayloadLandedOnMars = payloadLandedOnMarsPerLaunch * numLaunchesPerMarsTransferSeason
    specs['seasonalPayloadLandedOnMars'] = {value: seasonalPayloadLandedOnMars, units: "kg"}
    print("seasonalPayloadLandedOnMars, ", seasonalPayloadLandedOnMars.toLocaleString('en-US', {maximumFractionDigits:0}), "kg")

    const totalPayloadLandedOnMars = payloadLandedOnMarsPerLaunch * numberOfMarsTransferSeasons * numLaunchesPerMarsTransferSeason
    specs['totalPayloadLandedOnMars'] = {value: totalPayloadLandedOnMars, units: "kg"}
    print("totalPayloadLandedOnMars, ", totalPayloadLandedOnMars.toLocaleString('en-US', {maximumFractionDigits:0}), "kg")

    const costPerKgOfPayloadLandedOnMars = (totalCapitalCosts + totalOperatingCosts) / totalPayloadLandedOnMars
    specs['costPerKgOfPayloadLandedOnMars'] = {value: costPerKgOfPayloadLandedOnMars, units: "USD"}
    print("costPerKgOfPayloadLandedOnMars, ", costPerKgOfPayloadLandedOnMars.toLocaleString('en-US', {maximumFractionDigits:2}), "USD")

    // Hoop stress estimate within the screw shaft
    const maxHoopStress = σ_y/f
    specs['maxHoopStress'] = {value: maxHoopStress, units: "Pa"}
    print("maxHoopStress, ", myFormat(maxHoopStress/1e6), "MPa")

    // Note - this does not yet consider the additional stress due to the mass of the screw flights or extra speed at the ends of the flights.
    // Peak (hoop) stress in a spinning annular disk/tube, at the bore: sigma = rho w^2 [(3+nu) ro^2 + (1-nu) ri^2] / 4
    // (The old sqrt(sigma/(rho (ro^2 - ri^2))) went to infinity for a thin ring.)
    const poissonsRatio = 0.3  // ASSUMED (steel)
    const screwShaftMaxAngularVelocity = Math.sqrt(4*σ_y/f/ρ/((3+poissonsRatio)*ro**2 + (1-poissonsRatio)*ri**2))  // Units are radians per second
    specs['screwShaftMaxAngularVelocity'] = {value: screwShaftMaxAngularVelocity, units: "rad/s"}
    print("screwShaftMaxAngularVelocity, ", myFormat(screwShaftMaxAngularVelocity, 2), "rad/s")

    const screwAngularVelocity = launcherMassDriverScrewAngularVelocity   // rad/s
    specs['screwAngularVelocity'] = {value: screwAngularVelocity, units: "rad/s"}
    print("screwAngularVelocity, ", myFormat(screwAngularVelocity, 2), "rad/s")

    const screwMaxRateOfRotationRPM = screwAngularVelocity * 60 / (2 * Math.PI) // Convert to RPM
    specs['screwMaxRateOfRotationRPM'] = {value: screwMaxRateOfRotationRPM, units: "RPM"}
    print("screwMaxRateOfRotationRPM, ", myFormat(screwMaxRateOfRotationRPM), "RPM")
        
    const screwShaftMaxRimSpeed = screwAngularVelocity * ro
    specs['screwShaftMaxRimSpeed'] = {value: screwShaftMaxRimSpeed, units: "m/s"}
    print("screwShaftMaxRimSpeed, ", myFormat(screwShaftMaxRimSpeed, 2), "m/s")

    const midPadRadius = (ro + s2gp + tr)/2
    specs['midPadRadius'] = {value: midPadRadius, units: "m"}
    print("midPadRadius, ", myFormat(midPadRadius, 2), "m")

    const screwThreadFaceSpeed = screwAngularVelocity * midPadRadius
    specs['screwThreadFaceSpeed'] = {value: screwThreadFaceSpeed, units: "m/s"}
    print("screwThreadFaceSpeed, ", myFormat(screwThreadFaceSpeed, 2), "m/s")

    const screwFlightMaxSlope = massDriverExitSpeed / screwThreadFaceSpeed
    specs['screwFlightMaxSlope'] = {value: screwFlightMaxSlope, units: "m/m"}
    print("screwFlightMaxSlope, ", screwFlightMaxSlope, "m/m")

    const accelleratedMass =  mAdaptiveNut + mSled + mVehicle + initialPropellantMass + mPayload
    const forwardForce = accelleratedMass * launchVehicleMassDriverForwardAcceleration
    specs['forwardForce'] = {value: forwardForce, units: "N"}
    print("forwardForce, ", forwardForce, "N")

    const magneticContact = adaptiveNutEngineering(dParamWithUnits,specs,forwardForce)
    if (!magneticContact.launcherGrapplerPoleLayoutValid) {
      print('Magnetic contact unavailable: the pad radial envelope cannot fit both poles and their gap.')
    }
    const {maxForceOnScrewFlights,maxTorqueOnEachScrew,launcherGrapplerTotalNormalForce} = magneticContact
    specs['maxForceOnScrewFlights'] = {value: maxForceOnScrewFlights, units: "N"}
    print("maxForceOnScrewFlights, ", maxForceOnScrewFlights, "N")


    // Sum each pole's radius × tangential traction integral; preserves torque*omega = thrust*speed.
    specs['maxTorqueOnEachScrew'] = {value: maxTorqueOnEachScrew, units: "N*m"}
    print("maxTorqueOnEachScrew, ", myFormat(maxTorqueOnEachScrew), "N*m")

    const maxTorquePerMMOfEachScrew = maxTorqueOnEachScrew / adaptiveNutLength / 1000 // N*m/m
    specs['maxTorquePerMMOfEachScrew'] = {value: maxTorquePerMMOfEachScrew, units: "N*m/m"}
    print("maxTorquePerMMOfEachScrew, ", myFormat(maxTorquePerMMOfEachScrew), "N*m/m")

    const electromagneticClutchWattsPerNmOfTorque = dParamWithUnits['electromagneticClutchWattsPerNmOfTorque'].value // W/N*m
    const powerToClutches = maxTorqueOnEachScrew * electromagneticClutchWattsPerNmOfTorque * launcherMassDriverNumScrews // W
    specs['powerToClutches'] = {value: powerToClutches, units: "W"}
    print("powerToClutches, ", myFormat(powerToClutches/1e9, 3), "GW")

    const numFlightsContactedPerScrew = dParamWithUnits['launcherMassDriverNumFlightsContactedPerScrew'].value
    const {grapplerPadContactLength,grapplerPadContactWidth,launcherGrapplerTotalContactFlights,adaptiveNutMassPerMeter,
      launcherScrewFlightAverageMagneticFluxDensity,launcherGrapplerAttractiveForcePerMeterSquared,launcherGrapplerTotalContactArea} =
      magneticContact
    for (const [key, value] of Object.entries(magneticContact)) {
      if (key.startsWith('grapplerInnerPole') || key.startsWith('grapplerOuterPole') ||
          ['grapplerInterPoleRadialGap','grapplerEffectiveTorqueRadius','launcherGrapplerTotalNormalForce',
            'launcherGrapplerActualContactArea','launcherGrapplerAxialForceCapacity','launcherGrapplerMagneticLoadFraction'].includes(key)) {
        print(key, myFormat(value, 6), specs[key].units)
      }
    }

    print('adaptiveNutMassPerMeter', myFormat(adaptiveNutMassPerMeter, 2), 'kg/m')
    if (dParamWithUnits.launchTrajectorySelector.value !== 1) {
      try {
        const { report, metrics } = grapplerStrengthReport(dParamWithUnits, this, virtualAdaptiveNut, specs)
        this.grapplerStrengthEstimate = report
        for (const [key, [value, units]] of Object.entries(metrics)) print(key, myFormat(value, 3), units)
        print('Grappler estimate: sampled loads; guided steel arms with equal sharing. One slot = four pads.',
          '2D X-Z only; forward/backward loads excluded.',
          'Excludes nut body, guide reinforcement, hydraulics, coils, fatigue and impact; configured nut mass is unchanged.')
      }
      catch (error) {
        if (!(error instanceof GrapplerEstimateError)) throw error
        this.grapplerStrengthEstimate = null
        for (const key of Object.keys(specs)) {
          if (key.startsWith('adaptiveNutEstimated') || key.startsWith('grapplerAcceleration') ||
              key.startsWith('grapplerDeceleration') || key === 'adaptiveNutGrapplerLoadSampleCount') delete specs[key]
          if (key === 'adaptiveNutGrapplerRequiredArmRadius' || key === 'adaptiveNutGrapplerRequiredPostRadius') delete specs[key]
        }
        console.warn('Grappler strength estimate unavailable:', error.message)
        print('Grappler strength estimate unavailable:', error.message)
      }
    }

    //const grapplerPowerPerNewton = dParamWithUnits['launcherGrapplerPowerPerNewton'].value // W/N
    let grapplerPowerPerNewton = 0
    grapplerPowerPerNewton += (12*0.1) / (60*9.8) // Based on a 12V, 0.1A Electric Magnetic Lock that generates 60kg of holding force
    grapplerPowerPerNewton += (12*0.5) / (5338) // Based on a 12V, 0.5A Electric Magnetic Lock that generates 1200 lbf of holding force
    grapplerPowerPerNewton += (24*0.2) / (8007) // Based on a 24V, 0.2A Electric Magnetic Lock that generates 1800 lbf of holding force
    grapplerPowerPerNewton /= 3 // Take the avreage of the three maglog examples above

    specs['grapplerPowerPerNewton'] = {value: grapplerPowerPerNewton, units: 'W/N'}
    print('grapplerPowerPerNewton', myFormat(grapplerPowerPerNewton, 6), "W/N")

    const grapplerPeakPower = launcherGrapplerTotalNormalForce * grapplerPowerPerNewton
    specs['grapplerPeakPower'] = {value: grapplerPeakPower, units: 'W'}
    print('grapplerPeakPower', myFormat(grapplerPeakPower/1e3, 3), "kW")

    const grapplerTotalEnergy = grapplerPeakPower * (this.timeWithinMassDriver1 + this.timeWithinMassDriver2 + this.adaptiveNutTimeWithinRamp) / 2
    specs['grapplerTotalEnergy'] = {value: grapplerTotalEnergy, units: 'J'}
    print('grapplerTotalEnergy', myFormat(grapplerTotalEnergy/1e6, 3), "MJ")
    print('grapplerTotalEnergy', myFormat(grapplerTotalEnergy/3600000, 3), "kWh")

    // Convert the total energy into Li-Ion battery Ampere-hours
    const batteryVoltage = 3.7 // V - Typical Li-Ion battery voltage
    const batteryAmpereHours = grapplerTotalEnergy / batteryVoltage / 3600 // Convert J to Wh, then to Ah
    specs['batteryAmpereHours'] = {value: batteryAmpereHours, units: 'Ah'}
    print('batteryAmpereHours', myFormat(batteryAmpereHours, 3), "Ah")

    const B = launcherScrewFlightAverageMagneticFluxDensity
    specs['launcherScrewFlightAverageMagneticFluxDensity'] = {value: B, units: 'T'}
    print('launcherScrewFlightAverageMagneticFluxDensity', B)

    const d = dParamWithUnits['launcherMassDriverScrewThreadThickness'].value

    const grapplerPadStripEasingLength = 2 // m - At the ends of each grappler strip, there is an "EasingLength" long section where magnetic field strength will ease-in and ease-out using a sinusoidal easing function.
    const grapplerPadStripEasingTime = grapplerPadStripEasingLength / massDriverExitSpeed
    const equivalentFieldFrequency = 1 / (2*grapplerPadStripEasingTime) // Hz
    specs['equivalentFieldFrequency'] = {value: equivalentFieldFrequency, units: 'Hz'}
    print('equivalentFieldFrequency', equivalentFieldFrequency)

    const Cm = 7.3e-3 // W/kg
    const alpha = 1.71  // 3% Si Electrical Steel
    const beta = 1.36  // 3% Si Electrical Steel 
    // const alpha = 2.1   // Guess for 350 Maraging Steel 
    // const beta = 3.0    // Guess for 350 Maraging Steel

    // Steinmetz equation for eddy current power loss in the screw flights
    const peakEddyCurrentPowerLossPerStrip = Cm * B**alpha * equivalentFieldFrequency**beta
    specs['eddyCurrentPowerLoss'] = {value: peakEddyCurrentPowerLossPerStrip, units: 'W/kg'}
    print('peakEddyCurrentPowerLossPerStrip', myFormat(peakEddyCurrentPowerLossPerStrip), "W/kg")

    const peakRateOfKineticEnergyTransfer = accelleratedMass * massDriverExitSpeed * launchVehicleMassDriverForwardAcceleration
    specs['peakRateOfKineticEnergyTransfer'] = {value: peakRateOfKineticEnergyTransfer, units: 'W'}
    print('peakRateOfKineticEnergyTransfer', myFormat(peakRateOfKineticEnergyTransfer), "W")

    // This is very rough - we really need to tally up the mass of Secondaries (the part of screw flights that engages with the grappler pads) in the easing zones.
    const screwFlightDepth = 0.01 // m - The thickness of the part of the screw flight that engages with the grappler pad
    const massOfSecondariesInEasingZones = grapplerPadStripEasingLength * 2 * grapplerPadContactWidth * screwFlightDepth * dParamWithUnits['launcherMassDriverScrewMaterialDensity'].value // kg
    // Assuming just one strip of grappler pads per screw flight near the end of the launcher.
    const peakEddyCurrentPowerLoss = peakEddyCurrentPowerLossPerStrip * launcherGrapplerTotalContactFlights * massOfSecondariesInEasingZones
    specs['peakEddyCurrentPowerLoss'] = {value: peakEddyCurrentPowerLoss, units: 'W'}
    print('peakEddyCurrentPowerLoss', myFormat(peakEddyCurrentPowerLoss), "W")

    const eddyCurrentLossOverRateOfKineticEnergyGain = peakEddyCurrentPowerLoss / peakRateOfKineticEnergyTransfer
    specs['eddyCurrentLossOverRateOfKineticEnergyGain'] = {value: eddyCurrentLossOverRateOfKineticEnergyGain, units: 'W/W'}
    print('eddyCurrentLossOverRateOfKineticEnergyGain', myFormat(eddyCurrentLossOverRateOfKineticEnergyGain, 12), "W/W")

    // Calculate the temperature increase in the screw flights due to eddy currents...

    // const electricalResistivity = dParamWithUnits['launcherMassDriverScrewMaterialElectricalResistivity'].value
    // const powerLossDueToEddyCurrents = B**2 * d**2 * v**2 / 6 / electricalResistivity
    // debugger

    // Flywheel Calculations
    print('// Flywheel Calculations')
    const flywheelOuterRadius = dParamWithUnits['launcherMassDriverFlywheelOuterRadius'].value
    const flywheelInnerRadius = dParamWithUnits['launcherMassDriverFlywheelInnerRadius'].value
    const launcherMassDriverScrewRoughLength = dParamWithUnits['launcherMassDriverScrewRoughLength'].value
    const flywheelLengthFactor = dParamWithUnits['launcherMassDriverFlywheelLengthFactor'].value
    const flywheelDensity = dParamWithUnits['launcherMassDriverFlywheelMaterialDensity'].value
    const flywheelYieldStrength = dParamWithUnits['launcherMassDriverFlywheelMaterialYieldStrength'].value
    const flywheelEngineeringFactor = dParamWithUnits['launcherMassDriverFlywheelEngineeringFactor'].value
    const flywheelFinalAngularVelocity = screwAngularVelocity
    const flywheelLength = launcherMassDriverScrewRoughLength * flywheelLengthFactor

    const flywheelVolume = Math.PI * flywheelLength * (flywheelOuterRadius**2 - flywheelInnerRadius**2)
    specs['flywheelVolume'] = {value: flywheelVolume, units: 'm^3'}
    print('flywheelVolume', myFormat(flywheelVolume, 2), "m^3")

    const flywheelMass = flywheelVolume * flywheelDensity
    specs['flywheelMass'] = {value: flywheelMass, units: 'kg'}
    print('flywheelMass', myFormat(flywheelMass), "kg")

    const flywheelMomentOfInertia = 0.5 * Math.PI * flywheelDensity * flywheelLength * (flywheelOuterRadius**4 - flywheelInnerRadius**4)
    specs['flywheelMomentOfInertia'] = {value: flywheelMomentOfInertia, units: 'kg*m^2'}
    print('flywheelMomentOfInertia', myFormat(flywheelMomentOfInertia, 2), "kg*m^2")
    
    const flywheelMomentOfInertiaPerMeter = flywheelMomentOfInertia / launcherMassDriverScrewRoughLength
    specs['flywheelMomentOfInertiaPerMeter'] = {value: flywheelMomentOfInertiaPerMeter, units: 'kg*m^2'}
    print('flywheelMomentOfInertiaPerMeter', myFormat(flywheelMomentOfInertiaPerMeter, 2), "kg*m^2")
    
    const flywheelFinalKineticEnergy = 0.5 * flywheelMomentOfInertia * flywheelFinalAngularVelocity**2
    specs['flywheelFinalKineticEnergy'] = {value: flywheelFinalKineticEnergy, units: 'J'}
    print('flywheelFinalKineticEnergy', myFormat(flywheelFinalKineticEnergy/1e6, 3), "MJ")

    const kineticEnergyTransferedByOneScrewSegment = launchTrainMass * launchVehicleMassDriverForwardAcceleration * launcherMassDriverScrewRoughLength / launcherMassDriverNumScrews
    specs['kineticEnergyTransferedByOneScrewSegment'] = {value: kineticEnergyTransferedByOneScrewSegment, units: 'J'}
    print('kineticEnergyTransferedByOneScrewSegment', myFormat(kineticEnergyTransferedByOneScrewSegment/1e6, 3), "MJ")

    const changeInFlywheelRotationRate = kineticEnergyTransferedByOneScrewSegment / flywheelMomentOfInertia / screwAngularVelocity
    specs['changeInFlywheelRotationRate'] = {value: changeInFlywheelRotationRate, units: 'rad/s'}
    print('changeInFlywheelRotationRate', myFormat(changeInFlywheelRotationRate, 1), "rad/s (", myFormat(changeInFlywheelRotationRate/(2*Math.PI), 1), "RPS)")

    const flywheelInitialAngularVelocity = flywheelFinalAngularVelocity + changeInFlywheelRotationRate
    specs['flywheelInitialAngularVelocity'] = {value: flywheelInitialAngularVelocity, units: 'rad/s'}
    print('flywheelInitialAngularVelocity', myFormat(flywheelInitialAngularVelocity), "rad/s")
    print('flywheelFinalAngularVelocity', myFormat(flywheelFinalAngularVelocity), "rad/s")

    // Check the flywheels maximum rate of rotation based on hoop stress (assume same material as screws)
    // Same spinning-annulus bore stress as the screw shaft (Poisson's ratio 0.3 assumed)
    const flywheelMaxAngularVelocity = Math.sqrt(4*flywheelYieldStrength/flywheelEngineeringFactor/flywheelDensity/(3.3*flywheelOuterRadius**2 + 0.7*flywheelInnerRadius**2))
    specs['flywheelMaxAngularVelocity'] = {value: flywheelMaxAngularVelocity, units: 'rad/s'}
    print('flywheelMaxAngularVelocity', myFormat(flywheelMaxAngularVelocity), "rad/s")

    const flywheelInitialKineticEnergy = 0.5 * flywheelMomentOfInertia * flywheelInitialAngularVelocity**2
    specs['flywheelInitialKineticEnergy'] = {value: flywheelInitialKineticEnergy, units: 'J'}
    print('flywheelInitialKineticEnergy', myFormat(flywheelInitialKineticEnergy/1e6, 3), "MJ")
        
    const energyAddedToOneFlywheelBetweenLaunches = flywheelInitialKineticEnergy - flywheelFinalKineticEnergy
    specs['energyAddedToOneFlywheelBetweenLaunches'] = {value: energyAddedToOneFlywheelBetweenLaunches, units: 'J'}
    print('energyAddedToOneFlywheelBetweenLaunches', myFormat(energyAddedToOneFlywheelBetweenLaunches/1e6, 3), "MJ")

    const flywheelEnergyConvertedToHeatPerLaunch = energyAddedToOneFlywheelBetweenLaunches - kineticEnergyTransferedByOneScrewSegment
    specs['flywheelEnergyConvertedToHeatPerLaunch'] = {value: flywheelEnergyConvertedToHeatPerLaunch, units: 'J'}
    print('flywheelEnergyConvertedToHeatPerLaunch', myFormat(flywheelEnergyConvertedToHeatPerLaunch/1e6, 3), "MJ")

    const energySuppliedToFlywheelMotorPerLaunch = energyAddedToOneFlywheelBetweenLaunches / launcherAccelerationEfficiency
    specs['energySuppliedToFlywheelMotorPerLaunch'] = {value: energySuppliedToFlywheelMotorPerLaunch, units: 'J'}
    print('energySuppliedToFlywheelMotorPerLaunch', myFormat(energySuppliedToFlywheelMotorPerLaunch/1e6, 3), "MJ")

    const flywheelRechargePowerPerScrewSegment = energySuppliedToFlywheelMotorPerLaunch / launchSpacingDuringWindow
    specs['flywheelRechargePowerPerScrewSegment'] = {value: flywheelRechargePowerPerScrewSegment, units: 'W'}
    print('flywheelRechargePowerPerScrewSegment', myFormat(flywheelRechargePowerPerScrewSegment/1e3, 3), "kW")

    const specificHeatOfScrewMaterial = dParamWithUnits['launcherMassDriverScrewMaterialSpecificHeatCapacity'].value
    const specificHeatOfFlywheelMaterial = dParamWithUnits['launcherMassDriverScrewMaterialSpecificHeatCapacity'].value

    const temperatureIncreaseInFlywheelPerLaunch = flywheelEnergyConvertedToHeatPerLaunch/2 / (flywheelMass * specificHeatOfFlywheelMaterial)
    specs['temperatureIncreaseInFlywheelPerLaunch'] = {value: temperatureIncreaseInFlywheelPerLaunch, units: 'K'}
    print('temperatureIncreaseInFlywheelPerLaunch', myFormat(temperatureIncreaseInFlywheelPerLaunch, 2), "K")

    const temperatureIncreaseInScrewSegmentPerLaunch = flywheelEnergyConvertedToHeatPerLaunch/2 / ( launcherMassDriverScrewMass * specificHeatOfScrewMaterial)
    specs['temperatureIncreaseInScrewSegmentPerLaunch'] = {value: temperatureIncreaseInScrewSegmentPerLaunch, units: 'K'}
    print('temperatureIncreaseInScrewSegmentPerLaunch', myFormat(temperatureIncreaseInScrewSegmentPerLaunch, 2), "K")

    const heatEnergyGenerationRateInScrewSegment = flywheelEnergyConvertedToHeatPerLaunch/2 / launchSpacingDuringWindow
    specs['heatEnergyGenerationRateInScrewSegment'] = {value: heatEnergyGenerationRateInScrewSegment, units: 'W'}
    print('heatEnergyGenerationRateInScrewSegment', myFormat(heatEnergyGenerationRateInScrewSegment), "W")

    const heatEnergyGenerationRateInFlywheel = flywheelEnergyConvertedToHeatPerLaunch/2 / launchSpacingDuringWindow
    specs['heatEnergyGenerationRateInFlywheel'] = {value: heatEnergyGenerationRateInFlywheel, units: 'W'}
    print('heatEnergyGenerationRateInFlywheel', myFormat(heatEnergyGenerationRateInFlywheel), "W")

    print('// Screw Radiative Heat Transfer Calculations')
    const launcherMassDriverScrewSurfaceArea = Math.PI * 2*tr * launcherMassDriverScrewRoughLength
    const σ_SB = dParamWithUnits['stefanBoltzmannConstant'].value
    const tAmbient = 273+25 // K - Assume 25C ambient temperature within the launch tube
    const tScrew = 273+300 // K - Assume 300C screw temperature during operation
    const screwEmissivity = dParamWithUnits['launcherMassDriverScrewMaterialEmissivity'].value
    const netRadiativeHeatTransferRate =  σ_SB * launcherMassDriverScrewSurfaceArea * screwEmissivity * ( tScrew**4 - tAmbient**4 ) // K/s
    specs['netRadiativeHeatTransferRate'] = {value: netRadiativeHeatTransferRate, units: 'W'}
    print('netRadiativeHeatTransferRate', myFormat(netRadiativeHeatTransferRate), "W")

    // The following calculations apply only to the end of the acceleration section.
    print('grapplerPadContactLength', myFormat(grapplerPadContactLength, 2), "m")

    const lastFlywheelsDecelerationTime = grapplerPadContactLength / massDriverExitSpeed
    specs['lastFlywheelsDecelerationTime'] = {value: lastFlywheelsDecelerationTime, units: 's'}
    print('lastFlywheelsDecelerationTime', myFormat(lastFlywheelsDecelerationTime*1e3, 2), "ms")

    const energyDeliveredPerMeter = launchTrainMass * launchVehicleMassDriverForwardAcceleration
    specs['energyDeliveredPerMeter'] = {value: energyDeliveredPerMeter, units: 'J/m'}
    print('energyDeliveredPerMeter', myFormat(energyDeliveredPerMeter*1e-6, 2), "MJ/m")

    const flywheelsInitialEnergyPerMeter = 0.5 * flywheelMomentOfInertiaPerMeter * flywheelInitialAngularVelocity**2 * launcherMassDriverNumScrews
    specs['flywheelsInitialEnergyPerMeter'] = {value: flywheelsInitialEnergyPerMeter, units: 'J/m'}
    print('flywheelsInitialEnergyPerMeter', myFormat(flywheelsInitialEnergyPerMeter, 2), "J/m")

    const flywheelsFinalEnergyPerMeter = 0.5 * flywheelMomentOfInertiaPerMeter * flywheelFinalAngularVelocity**2 * launcherMassDriverNumScrews
    specs['flywheelsFinalEnergyPerMeter'] = {value: flywheelsFinalEnergyPerMeter, units: 'J/m'}
    print('flywheelsFinalEnergyPerMeter', myFormat(flywheelsFinalEnergyPerMeter, 2), "J/m")


    const flywheelsBrakingEnergyPerMeter = 0.5 * flywheelMomentOfInertiaPerMeter * changeInFlywheelRotationRate**2 * launcherMassDriverNumScrews
    specs['flywheelsBrakingEnergyPerMeter'] = {value: flywheelsBrakingEnergyPerMeter, units: 'J/m'}
    print('flywheelsBrakingEnergyPerMeter', myFormat(flywheelsBrakingEnergyPerMeter, 2), "J/m")

    const timeToTravelLastMeter = 1 / massDriverExitSpeed
    specs['timeToTravelLastMeter'] = {value: timeToTravelLastMeter, units: 's'}
    print('timeToTravelLastMeter', myFormat(timeToTravelLastMeter*1e3, 2), "ms")

    const flywheelsBrakingPowerPerMeter = flywheelsBrakingEnergyPerMeter / lastFlywheelsDecelerationTime
    specs['flywheelsBrakingPowerPerMeter'] = {value: flywheelsBrakingPowerPerMeter, units: 'W/m'}
    print('flywheelsBrakingPowerPerMeter', myFormat(flywheelsBrakingPowerPerMeter/1e6, 2), "MW/m")

    const peakKineticPowerReceived = launchTrainMass * massDriverExitSpeed * launchVehicleMassDriverForwardAcceleration
    specs['peakKineticPowerReceived'] = {value: peakKineticPowerReceived, units: 'W'}
    print('peakKineticPowerReceived', myFormat(peakKineticPowerReceived/1e6, 2), "MW")

    const brakingPowerFraction = peakKineticPowerReceived / flywheelsBrakingPowerPerMeter
    specs['brakingPowerFraction'] = {value: brakingPowerFraction, units: ''}
    print('brakingPowerFraction 1/', myFormat(brakingPowerFraction, 2), "")

    const lastFlywheelsAngularDeceleration = changeInFlywheelRotationRate / lastFlywheelsDecelerationTime
    specs['lastFlywheelsAngularDeceleration'] = {value: lastFlywheelsAngularDeceleration, units: 'rad/s^2'}
    print('lastFlywheelsAngularDeceleration', myFormat(lastFlywheelsAngularDeceleration, 2), "rad/s^2")

    // Radians or relative rotation needed to bring the flywheel to a stop relative to the screw
    const slipAngleBetweenFlywheelAndScrew = changeInFlywheelRotationRate**2 / (2 * lastFlywheelsAngularDeceleration)
    specs['slipAngleBetweenFlywheelAndScrew'] = {value: slipAngleBetweenFlywheelAndScrew, units: 'rad'}
    print('slipAngleBetweenFlywheelAndScrew', myFormat(slipAngleBetweenFlywheelAndScrew, 2), "rad")
    
    const slipDistanceBetweenFlywheelAndScrew = slipAngleBetweenFlywheelAndScrew * flywheelOuterRadius
    specs['slipDistanceBetweenFlywheelAndScrew'] = {value: slipDistanceBetweenFlywheelAndScrew, units: 'm'}
    print('slipDistanceBetweenFlywheelAndScrew', myFormat(slipDistanceBetweenFlywheelAndScrew, 3), "m")

    const relativeInitialRimSpeed = changeInFlywheelRotationRate * flywheelOuterRadius
    specs['relativeInitialRimSpeed'] = {value: relativeInitialRimSpeed, units: 'm/s'}
    print('relativeInitialRimSpeed', myFormat(relativeInitialRimSpeed, 2), "m/s")

    const accelerationAtFlywheelRim = relativeInitialRimSpeed**2 / (2 * slipDistanceBetweenFlywheelAndScrew)
    specs['accelerationAtFlywheelRim'] = {value: accelerationAtFlywheelRim, units: 'm/s^2'}
    print('accelerationAtFlywheelRim', myFormat(accelerationAtFlywheelRim), "m/s^2")

    const energySuppliedToAllFlywheelMotorsPerLaunch = energySuppliedToFlywheelMotorPerLaunch * this.massDriverAccelerationScrewSegments * launcherMassDriverNumScrews
    specs['energySuppliedToAllFlywheelMotorsPerLaunch'] = {value: energySuppliedToAllFlywheelMotorsPerLaunch, units: 'J'}
    print('energySuppliedToAllFlywheelMotorsPerLaunch', myFormat(energySuppliedToAllFlywheelMotorsPerLaunch/1e9), "GJ (equivalent to", myFormat(energySuppliedToAllFlywheelMotorsPerLaunch/3.6e9), "MWh)")

    // const orbitalRingCircumference = 2 * Math.PI * (planetSpec.ellipsoid.a+300000)
    // const orbitalRingMass = orbitalRingCircumference * 0.01**2 * Math.PI * dParamWithUnits['launcherMassDriverScrewMaterialDensity'].value
    // specs['orbitalRingMass'] = {value: orbitalRingMass, units: "kg"}
    // print("orbitalRingMass, ", myFormat(orbitalRingMass), "kg")
    // const orbitalRingCost = orbitalRingMass * 4000 // USD/kg
    // specs['orbitalRingCost'] = {value: orbitalRingCost, units: "USD"}
    // print("orbitalRingCost, ", myFormat(orbitalRingCost/1e9, 3), "B USD")

    print('// Fleet Mass and Equivalent Shell of Water Calculations')
    const postFreeFlightVehicleMass = mVehicle + mPayload + this.remainingPropellantAfterFreeFlight
    const fleetMass = numLaunchesPerMarsTransferSeason * postFreeFlightVehicleMass
    specs['fleetMass'] = {value: fleetMass, units: "kg"}
    print("fleetMass, ", myFormat(fleetMass), "kg")

    const estimatedFleetHabitableVolume = numLaunchesPerMarsTransferSeason * 40  // m^3
    const shellInnerRadius = Math.cbrt(estimatedFleetHabitableVolume * 3 / 4 / Math.PI)  // V = 4/3 Pi r^3
    const densityOfWater = 1000 // kg/m^3
    const equivalentShellOfWaterThickness = Math.cbrt(fleetMass/densityOfWater*3/4/Math.PI + shellInnerRadius**3) - shellInnerRadius // fleetMass = rho 4/3 Pi (r1^3 - r0^3)
    specs['equivalentShellOfWaterThickness'] = {value: equivalentShellOfWaterThickness, units: "m"}
    print("equivalentShellOfWaterThickness, ", myFormat(equivalentShellOfWaterThickness, 2), "m")

    const launchFromPlanet = dParamWithUnits['launchFromPlanet'].value
    const launchToPlanet = dParamWithUnits['launchToPlanet'].value
    print("In our cost model, each spacecraft has an initial mass of", myFormat(mVehicle + mPayload + initialPropellantMass), "kg")
    print("and places", myFormat(mPayload), "kg on", launchToPlanet, ".")
    print("Launching", myFormat(numLaunchesPerMarsTransferSeason), "spacecraft per transfer window over", myFormat(numberOfMarsTransferSeasons), "windows yields", myFormat((numLaunchesPerMarsTransferSeason * numberOfMarsTransferSeasons * mPayload)/1e6, 2), "million kg delivered.")
    print("The screw flights move at", myFormat(screwThreadFaceSpeed), "m/s,")
    print("and the launch train’s peak speed is", myFormat(massDriverExitSpeed), "m/s;")
    print("setting the max thread slope to", myFormat(screwFlightMaxSlope, 2), "m/m.")
    print("The launch train requires", myFormat(forwardForce/1e6, 2), "MN of thrust, resulting in", myFormat(maxForceOnScrewFlights/1e6, 2), "MN of maximum lateral force spread across", myFormat(numFlightsContactedPerScrew*launcherMassDriverNumScrews), "screw flights.")
    print("With a magnetic flux density of", myFormat(launcherScrewFlightAverageMagneticFluxDensity, 2), "T,")
    print("the maximum attractive pressure per total pole-face area is", myFormat(launcherGrapplerAttractiveForcePerMeterSquared/1e6, 2), "MN/m^2")
    print("requiring a magnetic pad interface area of", myFormat(launcherGrapplerTotalContactArea), "m^2.")
    print("Assuming a pad radial length of", myFormat(grapplerPadContactWidth, 2), "m,")
    print("the adaptive nut must be", myFormat(grapplerPadContactLength), "m long.")
    print("At", myFormat(launchVehicleMassDriverForwardAcceleration, 2), "m/s^2 of acceleration,")
    print("the launch section must be", myFormat(launcherMassDriverLength/1000), "km long,")
    print("with a", myFormat(launcherRampLength/1000), "km ramp and a", myFormat(launcherElevatedEvacuatedTubeLength/1000), "km elevated evacuated tube to reach an altitude of", myFormat(launcherEvacuatedTubeExitAltitude/1000), "km.")

    print("The mass driver cost is", myFormat(launcherMassDriverTotalCost/1e9, 2), "B USD (", myFormat(launcherMassDriverTotalCostPerMeter), "USD/m),")
    print("the ramp cost is", myFormat(launcherRampTotalCost/1e9, 2), "B USD (", myFormat(launcherRampTotalCostPerMeter), "USD/m),")
    print("and the elevated evacuated tube cost is", myFormat(launcherElevatedEvacuatedTubeTotalCost/1e9, 2), "B USD (", myFormat(launcherElevatedEvacuatedTubeTotalCostPerMeter), "USD/m).")
    print("The mass-per-meter of these components is", myFormat(launcherMassDriverTotalMassPerMeter), "kg, ", myFormat(rampMassPerMeter), "kg, and", myFormat(elevatedEvacuatedTubeTotalMassPerMeter), "kg, respectively.")

    print("The cost of aeronautic lift is", myFormat(launcherAeronauticLiftTotalOperatingCost/1e9, 2), "B USD.")
    print("The cost of aeronautic lift per window is", myFormat(costOfAeronauticLiftPerSeason/1e9, 2), "B USD.")
    print("The cost of the launch vehicle is", myFormat(launchVehicleCost/1e6, 2), "M USD.")
    print("The total cost of all launch vehicles is", myFormat(totalLaunchVehicleCosts/1e9, 2), "B USD.")
    print("The total capital cost is", myFormat(totalCapitalCosts/1e9, 2), "B USD.")
    print("The operating costs over ~20 years of operation are", myFormat(totalOperatingCosts/1e9, 2), "B USD.")
    print("The cost per kg landed on Mars is", myFormat(costPerKgOfPayloadLandedOnMars), "USD.")

    const [totalCostWithRockets, totalCostWithVPSL] = progCosts.calculateMarsHumanOutpostProgramCost(seasonalPayloadLandedOnMars, numberOfMarsTransferSeasons, totalCapitalCosts, seasonalOperatingCosts)
    
    print("----- Mars Human Outpost Program Cost Estimate -----")
    print("Total Program Cost with Chemical Rockets: ", myFormat(totalCostWithRockets/1e9, 2), "B USD")
    print("Total Program Cost with VPSL: ", myFormat(totalCostWithVPSL/1e9, 2), "B USD")

    const variableNames = [
      ...(recoveryCosts ? recoverySpecKeys : []),
      "launcherMassDriverLength",
      "launcherRampLength",
      "launcherElevatedEvacuatedTubeLength",
      "launcherRecoveryTubeLength",

      "launcherMassDriverBracketsCostOfMaterials",
      "launcherMassDriverRailsCostOfMaterials",
      "launcherTotalBracketMass",
      "launcherTotalBracketCost",
      "launcherRampBracketMass",
      "launcherRampBracketCost",
      "launcherRecoveryBracketMass",
      "launcherRecoveryBracketCost",
      "launcherElevatedTubeBracketMass",
      "launcherElevatedTubeBracketCost",
      "launcherEntranceRailMass",
      "launcherHorizontalRailLength",
      "launcherHorizontalRailMass",
      "launcherTotalRailLength",
      "launcherTotalRailMass",
      "launcherTotalRailCost",
      "launcherElevatedTubeRailMass",
      "launcherElevatedTubeRailCost",
      "launcherMassDriverScrewsCostOfMaterials",
      "launcherMassDriverTubeWallCostOfMaterials",
      "launcherMassDriverTubeLinerCostOfMaterials",
      "launcherMassDriverTotalMaterialsCost",
      "launcherMassDriverTotalMaterialsCostPerMeter",
      "launcherMassDriverScrewMotorsCost",
      "launcherMassDriverTotalCost",
      "launcherMassDriverTotalCostPerMeter",
      
      "launcherRampTubeWallCostOfMaterials",
      "launcherNutDecelerationBracketsCostOfMaterials",
      "launcherRampRailsCostOfMaterials",
      "launcherRampTunnelingCost",













      "launcherRampTotalMaterialsCost",
      "launcherRampTotalCost",
      "launcherRampTotalCostPerMeter",

      "launcherElevatedEvacuatedTubeTubeMass",
      "launcherElevatedEvacuatedTubeBuoyancyPerMeter",
      "launcherElevatedEvacuatedTubeRingSupportedFraction",
      "launcherLiftFanMass",
      "launcherSuspensionCableLength",
      "launcherSuspensionCableMass",
      "launcherSuspensionCableCost",
      "launcherAeronauticLiftTotalCapitalCost",
      "aeronauticLiftCapitalCostPerKgOfPayload",
      "launcherElevatedEvacuatedTubeTubeCost",
      "launcherElevatedEvacuatedTubeTubeCostPerMeter",
      "launcherElevatedEvacuatedTubeTotalCost",
      "launcherElevatedEvacuatedTubeTotalCostPerMeter",

      "launcherVacuumPumpsCapitalCost",
      "energyCostOfInitiallyPullingVacuumInsideTubes",
      "launcherMooringBallastMass",
      "launcherMooringBallastCost",
      "launcherSubmergedTubeConcreteVolume",
      "launcherSubmergedTubeConcreteMass",
      "launcherSubmergedTubeReinforcementMass",
      "launcherMooringMaterialMass",
      "launcherMooringMaterialCost",
      "launcherMassDriverMooringAnchorCost",
      "launcherRampMooringAnchorCost",
      "launcherRecoveryMooringAnchorCost",
      "launcherMooringAnchorCost",




































      "launcherTotalCapitalCost",

      "interiorVolumeOfEvacuatedTubes",
      "evacuatedTubesPumpDownTime",
      "launcherAeronauticLiftTotalOperatingCost",
      "exitAirlockPumpDownTime",
      "operatingCostOfPullingVacuumInsideExitAirlock",
      "totalEnergyCostPerLaunch",
      "totalEnergyCostForAllLaunches",
      "launchVehicleCost",
      "totalCapitalCosts",
      "totalOperatingCosts",
      "totalPayloadLandedOnMars",
      "costPerKgOfPayloadLandedOnMars"
    ]

    const descriptions = {
      adaptiveNutInlineStorageCapacity: 'Inline Adaptive Nut Storage Capacity',
      adaptiveNutStowingSpeed: 'Nut Stowing Speed',
      adaptiveNutInlineStorageLength: 'Inline Adaptive Nut Storage Tube Length',
      adaptiveNutRecoveryTunnelLength: 'Adaptive Nut Recovery Tunnel Length',
      adaptiveNutRecoveryTunnelCost: 'Adaptive Nut Recovery Tunnel Cost',
      adaptiveNutRecoveryTubeCost: 'Adaptive Nut Recovery Tube Cost',
      launcherTotalBracketMass: 'All Brackets Total Mass',
      launcherTotalBracketCost: 'All Brackets Raw Material Cost',
      launcherRampBracketMass: 'Ramp and Y-Junction Brackets Mass',
      launcherRampBracketCost: 'Ramp and Y-Junction Brackets Cost',
      launcherRecoveryBracketMass: 'Nut Recovery Brackets Mass',
      launcherRecoveryBracketCost: 'Nut Recovery Brackets Cost',
      launcherElevatedTubeBracketMass: 'Elevated Tube Brackets Mass',
      launcherElevatedTubeBracketCost: 'Elevated Tube Brackets Cost',
      launcherEntranceRailMass: 'Entrance Rails Mass',
      launcherHorizontalRailLength: 'Horizontal Acceleration Rails Length',
      launcherHorizontalRailMass: 'Horizontal Acceleration Rails Mass',
      launcherTotalRailLength: 'All Rails Total Length',
      launcherTotalRailMass: 'All Rails Total Mass',
      launcherTotalRailCost: 'All Rails Raw Material Cost',
      launcherElevatedTubeRailMass: 'EET Eddy-Current Braking Guideway Mass',
      launcherElevatedTubeRailCost: 'EET Eddy-Current Braking Guideway Cost',
      launcherAdditionalTrackMass: 'Lower Rail Total Mass',
      launcherRecoveryTrackLength: 'Nut Recovery Rail Length',
      launcherRecoveryTrackMass: 'Nut Recovery Rail Mass',
      launcherRecoveryTrackCost: 'Nut Recovery Rail Cost',
      launcherAdditionalTrackLength: 'Lower Rail Total Length',
      launcherAdditionalTrackCost: 'Lower Rail Total Cost',
      launcherForkTransitionTunnelCost: 'Shared Fork Tunnelling Cost',
      launcherRampTunnelSavings: 'Smaller Ramp Branch Tunneling Savings',
      launcherRecoveryDecelerationHardwareMass: 'Recovery Deceleration Screws and Brackets Mass',
      launcherRecoveryDecelerationHardwareCost: 'Recovery Deceleration Screws and Brackets Cost',
      launcherRecoveryInfrastructureCost: 'Additional Recovery Infrastructure Total',
      adaptiveNutRecoveryGrapplerForce: 'Nut Recovery Grappler Force',
      adaptiveNutRecoveryDeceleration: 'Nut Recovery Peak Braking Deceleration',
      launcherRampBranchTubeDiameter: 'Ramp Branch Tube Diameter',
      launcherForkTransitionHeight: 'Fork Transition Maximum Height',
      launcherForkTransitionWidth: 'Fork Transition Width',
      launcherMassDriverLength: "Accelerator Length",
      launcherRampLength: "Ramp Length",
      launcherElevatedEvacuatedTubeLength: "Elevated Evacuated Tube Length",
      launcherRecoveryTubeLength: "Recovery Tube Length",

      launcherMassDriverBracketsCostOfMaterials: "Brackets Cost of Materials",
      launcherMassDriverRailsCostOfMaterials: "Rails Cost of Materials",
      launcherMassDriverScrewsCostOfMaterials: "Screws Cost of Materials",
      launcherMassDriverTubeWallCostOfMaterials: "Tube Wall Cost of Materials",
      launcherMassDriverTubeLinerCostOfMaterials: "Tube Liner Cost of Materials",
      launcherMassDriverTotalMaterialsCost: "Total Materials Cost",
      launcherMassDriverTotalMaterialsCostPerMeter: "Total Materials Cost Per Meter",
      launcherMassDriverScrewMotorsCost: "Screw Motors Cost",
      launcherMassDriverTotalCost: "Accelerator Total Cost",
      launcherMassDriverTotalCostPerMeter: "Accelerator Cost Per Meter",
      
      launcherRampTubeWallCostOfMaterials: "Ramp Tube Wall Cost of Materials",
      launcherNutDecelerationBracketsCostOfMaterials: "Nut Deceleration Brackets Cost of Materials",
      launcherRampRailsCostOfMaterials: "Ramp Rails Cost of Materials",
      launcherRampUndergroundLength: 'Ramp Buried Tube Length',
      launcherRampAboveGroundLength: 'Ramp Tube Length Clear of Terrain',
      launcherRampUnderwaterSupportedLength: 'Ramp Underwater Supported Length',
      launcherRampTerrainUnknownLength: 'Ramp Unclassified Terrain Length',
      launcherRampTubeSupportCost: 'Ramp Section Steel Trestle Cost',
      launcherRampTubeSupportMass: 'Ramp Section Steel Trestle Mass',
      launcherRecoveryUndergroundLength: 'Nut Recovery Buried Tube Length',
      launcherRecoveryAboveGroundLength: 'Nut Recovery Tube Length Clear of Terrain',
      launcherRecoveryUnderwaterSupportedLength: 'Nut Recovery Underwater Supported Length',
      launcherRecoveryTerrainUnknownLength: 'Recovery Unclassified Terrain Length',
      launcherRecoveryTubeSupportCost: 'Above Grade Recovery Section Steel Truss Material Cost',
      launcherRecoveryTubeSupportMass: 'Above Grade Recovery Section Steel Truss Mass',
      launcherRampTunnelingCost: "Ramp Tunneling Cost",
      launcherRampTotalMaterialsCost: "Ramp Total Materials Cost",
      launcherRampTotalCost: "Ramp Total Cost",
      launcherRampTotalCostPerMeter: "Ramp Total Cost Per Meter",

      launcherElevatedEvacuatedTubeTubeMass: "Elevated Evacuated Tube Tube Mass",
      launcherElevatedEvacuatedTubeRingSupportedFraction: "Ring-Supported Tube Fraction",
      launcherLiftFanMass: "Lift / Station-Keeping Fan Mass",
      launcherSuspensionCableLength: "Suspension Cable Length",
      launcherSuspensionCableMass: "Carbon-Fiber Suspension Cable Mass",
      launcherSuspensionCableCost: "Carbon-Fiber Suspension Cable Cost",
      launcherElevatedEvacuatedTubeBuoyancyPerMeter: "Elevated Evacuated Tube Buoyancy Per Meter",
      launcherAeronauticLiftTotalCapitalCost: "Aeronautic Lift Total Capital Cost",
      aeronauticLiftCapitalCostPerKgOfPayload: "Aeronautic Lift Capital Cost Per Kg of Payload",
      launcherElevatedEvacuatedTubeTubeCost: "Elevated Evacuated Tube Tube Cost",
      launcherElevatedEvacuatedTubeTubeCostPerMeter: "Elevated Evacuated Tube Tube Cost Per Meter",
      launcherElevatedEvacuatedTubeTotalCost: "Elevated Evacuated Tube Total Cost",
      launcherElevatedEvacuatedTubeTotalCostPerMeter: "Elevated Evacuated Tube Total Cost Per Meter",

      launcherVacuumPumpsCapitalCost: "Capital Cost of Vacuum Pumps",
      launcherMooringBallastMass: 'Submerged Tube Reinforced Concrete Wall Mass',
      launcherMooringBallastCost: 'Submerged Tube Reinforced Concrete Wall Material Cost',
      launcherSubmergedTubeConcreteVolume: 'Submerged Tube Reinforced Concrete Wall Volume',
      launcherSubmergedTubeConcreteMass: 'Submerged Tube Concrete Mass',
      launcherSubmergedTubeReinforcementMass: 'Submerged Tube Reinforcing Steel Mass',
      launcherMooringMaterialMass: 'All Mooring Lines Material Mass',
      launcherMooringMaterialCost: 'All Mooring Lines Material Cost',
      launcherMooringDM20Price: 'Mooring Material Price',
      launcherMooringEngineeringFactor: 'Mooring Engineering Factor',
      launcherMooringAnchorCount: 'Mooring Anchor Count',
      launcherMooringAnchorCost: 'Mooring Seabed Anchors Cost',
      launcherMassDriverMooringAnchorCost: 'Submerged Acceleration Section Anchor Material Cost',
      launcherRampMooringAnchorCost: 'Submerged Ramp Section Anchor Material Cost',
      launcherRecoveryMooringAnchorCost: 'Submerged Recovery Section Anchor Material Cost',
      launcherMassDriverMooringMass: 'Submerged Acceleration Section Mooring Line Mass',
      launcherMassDriverMooringMaterialCost: 'Submerged Acceleration Section Mooring Material Cost',
      launcherMassDriverMooringLength: 'Submerged Acceleration Section Total Forked Line Length',
      launcherMassDriverMooringNetUplift: 'Submerged Acceleration Section Net Tube Uplift',
      launcherMassDriverMooringMaxNetBuoyancyPerMeter: 'Submerged Acceleration Section Peak Net Tube Buoyancy Per Metre',
      launcherMassDriverMooringMinTrunkDiameter: 'Submerged Acceleration Section Minimum Trunk Rope Diameter',
      launcherMassDriverMooringMaxTrunkDiameter: 'Submerged Acceleration Section Maximum Trunk Rope Diameter',
      launcherMassDriverMooringMaxTipDiameter: 'Submerged Acceleration Section Maximum Attachment Rope Diameter',
      launcherMassDriverMooringMaxAnchorTension: 'Submerged Acceleration Section Maximum Anchor Tension',
      launcherMassDriverMooringUnknownLength: 'Submerged Acceleration Section Unknown Mooring Bathymetry Length',
      launcherMassDriverMooringUnusableLength: 'Submerged Acceleration Section Unsuitable Anchor Bathymetry Length',
      launcherMassDriverMooringNonBuoyantLength: 'Submerged Acceleration Section Nonbuoyant Marine Span Length',
      launcherRampMooringMass: 'Submerged Ramp Section Mooring Line Mass',
      launcherRampMooringMaterialCost: 'Submerged Ramp Section Mooring Material Cost',
      launcherRampMooringLength: 'Submerged Ramp Section Total Forked Line Length',
      launcherRampMooringNetUplift: 'Submerged Ramp Section Net Tube Uplift',
      launcherRampMooringMaxNetBuoyancyPerMeter: 'Submerged Ramp Section Peak Net Tube Buoyancy Per Metre',
      launcherRampMooringMinTrunkDiameter: 'Submerged Ramp Section Minimum Trunk Rope Diameter',
      launcherRampMooringMaxTrunkDiameter: 'Submerged Ramp Section Maximum Trunk Rope Diameter',
      launcherRampMooringMaxTipDiameter: 'Submerged Ramp Section Maximum Attachment Rope Diameter',
      launcherRampMooringMaxAnchorTension: 'Submerged Ramp Section Maximum Anchor Tension',
      launcherRampMooringUnknownLength: 'Submerged Ramp Section Unknown Mooring Bathymetry Length',
      launcherRampMooringUnusableLength: 'Submerged Ramp Section Unsuitable Anchor Bathymetry Length',
      launcherRampMooringNonBuoyantLength: 'Submerged Ramp Section Nonbuoyant Marine Span Length',
      launcherRecoveryMooringMass: 'Submerged Recovery Section Mooring Line Mass',
      launcherRecoveryMooringMaterialCost: 'Submerged Recovery Section Mooring Material Cost',
      launcherRecoveryMooringLength: 'Submerged Recovery Section Total Forked Line Length',
      launcherRecoveryMooringNetUplift: 'Submerged Recovery Section Net Tube Uplift',
      launcherRecoveryMooringMaxNetBuoyancyPerMeter: 'Nut Recovery Peak Net Tube Buoyancy Per Metre',
      launcherRecoveryMooringMinTrunkDiameter: 'Nut Recovery Minimum Trunk Rope Diameter',
      launcherRecoveryMooringMaxTrunkDiameter: 'Nut Recovery Maximum Trunk Rope Diameter',
      launcherRecoveryMooringMaxTipDiameter: 'Nut Recovery Maximum Attachment Rope Diameter',
      launcherRecoveryMooringMaxAnchorTension: 'Nut Recovery Maximum Anchor Tension',
      launcherRecoveryMooringUnknownLength: 'Nut Recovery Unknown Mooring Bathymetry Length',
      launcherRecoveryMooringUnusableLength: 'Nut Recovery Unsuitable Anchor Bathymetry Length',
      launcherRecoveryMooringNonBuoyantLength: 'Nut Recovery Nonbuoyant Marine Span Length',
      launcherTotalCapitalCost: "System Total Capital Cost",

      interiorVolumeOfEvacuatedTubes: "Interior Volume of Evacuated Tubes",
      evacuatedTubesPumpDownTime: "Pump Down Time",
      launcherAeronauticLiftTotalOperatingCost: "Cost of Aeronautic Lift",
      energyCostOfInitiallyPullingVacuumInsideTubes: "Energy Cost of Initially Pulling Vacuum",
      exitAirlockPumpDownTime: "Exit Airlock Pump Down Time",

      operatingCostOfPullingVacuumInsideExitAirlock: "Operating Cost of Pulling Vacuum Inside Airlock",
      totalEnergyCostPerLaunch: "Total Energy Cost Per Launch",
      totalEnergyCostForAllLaunches: "Total Energy Cost For All Launches",
      launchVehicleCost: "Launch Vehicle Cost",
      totalCapitalCosts: "Total Capital Costs",
      totalOperatingCosts: "Total Operating Costs",
      totalPayloadLandedOnMars: "Total Payload Landed on Mars",
      costPerKgOfPayloadLandedOnMars: "Cost Per Kg of Payload Landed on Mars"

    }
    
    if(this.submergedRampLoadCheck?.length>0) {
      const check=this.submergedRampLoadCheck
      specs.launcherSubmergedRampMaximumUpwardGuidewayAcceleration={value:check.maxAcceleration,units:'m/s2'}
      specs.launcherSubmergedRampAdditionalDynamicUpliftPerMeter={value:check.additionalUpwardMooringLoadPerMeter,units:'N/m'}
    }
    tableOutput=true
    print("===========================================")
    if(this.submergedRampLoadCheck?.length>0) {
      const check=this.submergedRampLoadCheck
      print('Submerged Ramp Compression Trestles Required:',check.safe?'NO':'YES')
      print('Submerged Ramp Maximum Upward Guideway Acceleration:',myFormat(check.maxAcceleration,3),'m/s2')
      print('Submerged Ramp Additional Launch Uplift:',myFormat(check.additionalUpwardMooringLoadPerMeter,3),'N/m')
    }
    variableNames.forEach(v => {
      const spec = specs[v]
      const label = descriptions[v] || v
      if(spec?.value===0||spec?.value===null)return
      if (spec) {
        if(spec.value===null){print(label+': Not estimated');return}
        if (spec.units == "USD") {
          if (spec.value >= 1e8) {
            print(label + ":", myFormat(spec.value / 1e9, 3), "B", spec.units)
          } else if (spec.value >= 1e5) {
            print(label + ":", myFormat(spec.value / 1e6, 3), "M", spec.units)
          } else {
            print(label + ":", myFormat(spec.value), spec.units)
          }
        }
        else if (spec.units == "m") {
          if(spec.value!==0&&Math.abs(spec.value)<1){print(label+":",myFormat(spec.value*1000,1),"mm");return}
          if (spec.value >= 1e3) {
            print(label + ":", myFormat(spec.value / 1e3), "km")
          } else {
            print(label + ":", myFormat(spec.value), spec.units)
          }
        }
        else if (spec.units == "s") {
          if (spec.value >= 3600*24) {
            print(label + ":", myFormat(spec.value / 3600 / 24, 1), "days")
          }
          else if (spec.value >= 3600) {
            print(label + ":", myFormat(spec.value / 3600, 1), "hr")
          }
          else if (spec.value >= 60) {
            print(label + ":", myFormat(spec.value / 60, 1), "min")
          }
          else {
            print(label + ":", myFormat(spec.value), spec.units)
          }
        }
        else if ((spec.units == "kg") || (spec.units == "USD/m") || (spec.units == "kg/m") || (spec.units == "s") || (spec.units == "m3")) {
          print(label + ":", myFormat(spec.value), spec.units)
        }
        else {
          print(label + ":", myFormat(spec.value, 3), spec.units)
        }
      }
    })
    for(const row of this.engineeringSectionRows) {
      const divisor=row.units==='USD'&&row.value>=1e8?1e9:row.units==='m'&&row.value>=1000?1000:1
      const units=divisor===1e9?'B USD':divisor===1000?'km':row.units
      print(row.label+':',myFormat(row.value/divisor,divisor>1?3:1),units)
    }
    
  }

}
