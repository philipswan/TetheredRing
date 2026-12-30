import {launchSledLayout} from '../launcher/LaunchSledGeometry.js'
import {centredGroundTubeRadius,upperRailOffset} from '../launcher/separateNutRecovery.js'
import { calibratedVisualScale } from '../launcher/launcherVisuals.js'
import { solveSpaceportSizing } from '../launcher/spaceportOrbit.js'
import { adaptiveNutContactSizing } from '../launcher/adaptiveNutEngineering.js'
import { launchTrainOffsets } from '../launcher/launchAssemblyLayout.js'
import { lerp } from '../utils/math.js'
import { tetherFibers, coilConductorMaterials } from './parameterDefinitions.js'

export const parameterAliases = { launcherMassDriverForwardAcceleration: 'launchVehicleMassDriverForwardAcceleration', launcherRampUpwardAcceleration: 'launchVehicleRampUpwardAcceleration' }

// Holds every tunable parameter and the derived parameter set that subsystems consume.
//
//   store.definitions  { key: { value, units, ... } }  the authoritative values (a.k.a. guidParamWithUnits)
//   store.values       { key: value }                  live view used by lil-gui; reading/writing it
//                                                      reads/writes definitions[key].value directly
//   store.derived      { key: { value, units } }       what subsystems read (a.k.a. dParamWithUnits);
//                                                      refreshed by derive()
//
// There is a single copy of each value, so nothing ever needs to be synchronised by hand.
export class ParameterStore {
  constructor(definitions) {
    this.definitions = definitions
    this.derived = {}
    this.values = {}
    for (const key of Object.keys(definitions)) {
      Object.defineProperty(this.values, key, {
        enumerable: true,
        get: () => this.definitions[key].value,
        set: (v) => { this.definitions[key].value = v },
      })
    }
    this.derive()
  }

  get(key) {
    return this.definitions[parameterAliases[key] ?? key].value
  }

  set(key, value) {
    key = parameterAliases[key] ?? key
    if (!(key in this.definitions)) throw new Error(`Unknown parameter "${key}"`)
    this.definitions[key].value = value
  }

  // Recomputes the derived parameter set from the current values.
  derive() {
    const p = this.definitions
    const d = this.derived
    for (const [k, v] of Object.entries(p)) {
      if (v.autoMap) d[k] = { value: v.value, units: v.units }
    }
    for (const key of ['launcherVisualRadiusScale', 'launcherVisualLengthScale']) {
      if (d[key]) d[key].value = calibratedVisualScale(p[key].value, p.visualExaggerationX?.value ?? 1)
    }
    // The radial exaggeration fattens the rendered hardware beyond the master (stubbier vehicles and tube).
    if (d.launcherVisualRadiusScale) d.launcherVisualRadiusScale.value *= Math.max(1, p.visualExaggerationR?.value ?? 1)
    // Exaggerated hardware should be modeled (and level-of-detail switched) from proportionally
    // farther away: the camera ranges grow with the rendered scale.
    const visualReach = Math.max(1, d.launcherVisualRadiusScale?.value ?? 1, d.launcherVisualLengthScale?.value ?? 1)
    if (visualReach > 1) {
      for (const key of ['massDriverCameraRange', 'launchSledCameraRange', 'vehicleInTubeCameraRange', 'lauchVehicleCameraRange']) {
        if (d[key]) d[key].value *= visualReach
      }
    }
    if (d.spaceportRendezvousEnabled?.value) {
      const sizing = solveSpaceportSizing(d)
      d.launcherMassDriverExitVelocity = {value: sizing.entrySpeed, units: 'm/s'}
      d.launchVehicleRampUpwardAcceleration = {value: sizing.upwardAcceleration, units: 'm/s2'}
      d.launchVehicleDesiredOrbitalAltitude = {value: d.spaceportApogeeAltitude.value, units: 'm'}
    }
    if (p.adaptiveNutAutoSize?.value && p.launchTrajectorySelector.value !== 1) {
      const sizing = adaptiveNutContactSizing(d)
      // Zero force or disabled magnetic contact has no useful positive sizing result.
      if (Number.isFinite(sizing.grapplerPadContactLength) && sizing.grapplerPadContactLength > 0) {
        d.adaptiveNutBodyLength = {value:sizing.grapplerPadContactLength,units:'m'}
        d.adaptiveNutGrapplerLength = {value:sizing.grapplerPadContactLength,units:'m'}
        // Retain the configured pad density when contact sizing lengthens the nut.
        // Use the smallest odd count above the requirement so one slot is central.
        const count = p.adaptiveNutNumGrapplers.value
        const required = Math.max(count,count*sizing.grapplerPadContactLength/p.adaptiveNutGrapplerLength.value)
        d.adaptiveNutNumGrapplers = {value:2*Math.floor((required+1)/2)+1,units:''}
      }
    }
    d.launchVehicleForwardsOffset = {value:launchTrainOffsets(d).vehicleForward,units:'m'}
    d.launchSledBodyLength = { value: p.launchVehicleBodyLength.value * p.launchVehicleScaleFactor.value * 1.75, units: 'm' }
    if (p.launcherProportionalTubeRadius?.value) {
      const radius = p.launchVehicleRadius.value * p.launcherTubeRadiusToVehicleRadius.value
      for (const key of ['launcherMassDriverTubeInnerRadius', 'elevatedEvacuatedTubeInnerRadius', 'elevateEvacuatedTubeInnerRadius']) {
        d[key] = { value: radius, units: 'm' }
      }
    }
    // Size the acceleration tube around the compact train first, then use its
    // spare headroom to extend the overhead sled's sides. Clear the previous
    // derived rail height so repeated derives cannot grow the tube recursively.
    delete d.launchSledUpperRailOffset
    if(d.launcherArchitecture.value===1) {
      if(d.launcherAutoSizeGroundTube?.value)d.launcherMassDriverTubeInnerRadius={value:centredGroundTubeRadius(d),units:'m'}
      const layout=launchSledLayout(d)
      const bore=d.launcherMassDriverTubeInnerRadius.value-d.launcherMassDriverBracketRibWidth.value-d.launcherUpperSledTubeClearance.value
      const halfWidth=layout.halfWidth*d.launchSystemRightwardScaleFactor.value
      const roof=Math.sqrt(Math.max(0,bore*bore-halfWidth*halfWidth))
      const rail=roof-(layout.clearance+layout.thickness)*d.launchSystemUpwardScaleFactor.value-d.launcherMassDriverRailHeight.value/2
      d.launchSledUpperRailOffset={value:Math.max(upperRailOffset(d),rail),units:'m'}
      // The same centred bore and constant rail offset continue into the EET.
      // rampTunnelEnvelope sizes the ramp tunnel from this taller production sled.
      d.elevatedEvacuatedTubeInnerRadius={value:d.launcherMassDriverTubeInnerRadius.value,units:'m'}
    }
    d.equivalentLatitude = { value: p.equivalentLatitude.value / 180 * Math.PI, units: 'radians' }
    d.ringEccentricity = {
      value: lerp(p.buildLocationRingEccentricity.value, p.finalLocationRingEccentricity.value, p.moveRingFactor.value),
      units: '',
    }
    d.massDriverLength = {
      value: d.launcherMassDriverExitVelocity.value ** 2 / 2 / d.launchVehicleMassDriverForwardAcceleration.value,
      units: 'm',
    }

    // EET suspension cables use carbon fiber regardless of the main ring tether material.
    for (const key of ['tetherFiberDensityCarbonFiber','tetherFiberCostCarbonFiber']) {
      d[key]={value:p[key].value,units:p[key].units}
    }
    const fiberSuffix = { [tetherFibers.CarbonFiber]: 'CarbonFiber', [tetherFibers.Graphene]: 'Graphene', [tetherFibers.Custom]: 'Custom' }[p.tetherFiber.value]
    for (const property of ['Density', 'TensileStrength', 'Cost']) {
      const source = p[`tetherFiber${property}${fiberSuffix}`]
      d[`tetherFiber${property}`] = { value: source.value, units: source.units }
    }

    const conductorSuffix = { [coilConductorMaterials.Copper]: 'Copper', [coilConductorMaterials.Aluminum]: 'Aluminum', [coilConductorMaterials.Custom]: 'Custom' }[p.coilConductorMaterial.value]
    for (const property of ['Resistivity', 'Density', 'Cost']) {
      const source = p[`coilConductorMaterial${property}${conductorSuffix}`]
      d[`coilConductorMaterial${property}`] = { value: source.value, units: source.units }
    }
    return d
  }

  // Plain { key: value } copy of every parameter, suitable for JSON.
  snapshot() {
    const out = {}
    for (const [k, v] of Object.entries(this.definitions)) out[k] = v.value
    return out
  }

  // Applies a snapshot. Unknown keys (e.g. from a newer/older version) are returned, not thrown.
  restore(snapshot) {
    const unknown = []
    for (const [oldKey, value] of Object.entries(snapshot)) {
      const k = parameterAliases[oldKey] ?? oldKey
      if (oldKey !== k && Object.hasOwn(snapshot, k)) continue
      if (k in this.definitions) this.definitions[k].value = value
      else unknown.push(k)
    }
    this.derive()
    return unknown
  }

  // Keys whose value differs from the given baseline snapshot.
  diff(baseline) {
    const out = {}
    for (const [k, v] of Object.entries(this.definitions)) {
      if (!Object.is(v.value, baseline[k])) out[k] = v.value
    }
    return out
  }
}
