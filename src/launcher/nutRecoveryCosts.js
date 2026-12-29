import {launcherRailInventory} from './railInventory.js'
import {inlineNutStorageLayout} from './inlineNutStorageLayout.js'
import { recoveryTrackExtension } from './separateNutRecovery.js'
import { tunnelingCostPerMeter } from '../utils/tram.js'

export function allocateNutDecelerationHardware({separateRecovery,bracketMass,screwMass,
  bracketMaterialCost,screwMaterialCost}) {
  const mass=bracketMass+screwMass,materialCost=bracketMaterialCost+screwMaterialCost
  return {rampMass:separateRecovery?0:mass,rampMaterialCost:separateRecovery?0:materialCost,
    recoveryMass:separateRecovery?mass:0,recoveryCost:separateRecovery?materialCost:0}
}

// Planning estimate: ordinary per-metre rates, without an additional allowance over the
// short shared Y-junction. The junction is included in ramp cost, never added twice.
export function nutRecoveryCosts(params, launcher, railArea, rails=null) {
  const fork = launcher.tubeFork
  if (!fork) return null
  rails??=launcherRailInventory(params,launcher,railArea)
  const p = key => params[key].value
  const radius = fork.radius, wall = p('launcherMassDriverTubeWallThickness'), liner = p('launcherMassDriverTubeLinerThickness')
  const wallArea = r => Math.PI * ((r + wall)**2 - r**2)
  const linerArea = r => Math.PI * ((r + wall + liner)**2 - (r + wall)**2)
  const shellCost = r => wallArea(r) * p('launcherMassDriverTubeMaterial0Density') * p('launcherMassDriverTubeMaterial0Cost')
    + linerArea(r) * p('launcherMassDriverTubeMaterial1Density') * p('launcherMassDriverTubeMaterial1Cost')
  const transitionLength = fork.end - fork.start
  const equivalentSharedLength = fork.end
  const reducedLength = Math.max(0, launcher.launcherRampLength - fork.end)
  const sharedTunnelRate = tunnelingCostPerMeter(radius + 1)
  const branchTunnelRate = tunnelingCostPerMeter(fork.rampRadius + 1)
  const rampTunnelCost = sharedTunnelRate * equivalentSharedLength + branchTunnelRate * reducedLength
  const storage=inlineNutStorageLayout(params,launcher.inlineNutStorage?.capacity??0)
  const recoveryLength = Math.max(0, launcher.launchRampCurve[0].getLength() - fork.end) + recoveryTrackExtension(params,storage.capacity)
  const tunnelCost = sharedTunnelRate * recoveryLength
  // Lower rails in the entrance, acceleration section and shared ramp are
  // allocated there. Only the diverged nut track belongs in recovery costs.
  const trackLength=rails.lower.length,trackCost=rails.lower.cost
  const recoveryTrackCost=rails.recovery.cost
  let tubeCost=0,recoveryWallVolume=0,recoveryLinerVolume=0,recoveryVolume=0
  const steps=Math.max(1,Math.ceil(recoveryLength/100)),ds=recoveryLength/steps
  for(let i=0;i<steps;i++) {
    const r=fork.recoveryRadiusAt?.(fork.end+(i+.5)*ds)??radius
    tubeCost+=shellCost(r)*ds;recoveryWallVolume+=wallArea(r)*ds;recoveryLinerVolume+=linerArea(r)*ds;recoveryVolume+=Math.PI*r*r*ds
  }
  const total = tunnelCost + recoveryTrackCost + tubeCost
  const rampVolume = Math.PI * radius**2 * equivalentSharedLength + Math.PI * fork.rampRadius**2 * reducedLength
  return { rampTunnelCost,
    rampWallVolume: wallArea(radius) * equivalentSharedLength + wallArea(fork.rampRadius) * reducedLength,
    rampLinerVolume: linerArea(radius) * equivalentSharedLength + linerArea(fork.rampRadius) * reducedLength,
    total,recoveryWallVolume,recoveryLinerVolume,
    volumeDelta: rampVolume - Math.PI * radius**2 * launcher.launcherRampLength + recoveryVolume,
    specs: {
      adaptiveNutStowingSpeed: {value:params.adaptiveNutStowingSpeed?.value??2,units:'m/s'},
      adaptiveNutInlineStorageCapacity: {value:storage.capacity,units:'nuts'},
      adaptiveNutInlineStorageLength: {value:storage.length,units:'m'},
      adaptiveNutRecoveryTunnelLength: {value: recoveryLength, units: 'm'},
      adaptiveNutRecoveryTunnelCost: {value: tunnelCost, units: 'USD'},
      adaptiveNutRecoveryTubeCost: {value: tubeCost, units: 'USD'},
      launcherAdditionalTrackLength: {value: trackLength, units: 'm'},
      launcherAdditionalTrackCost: {value: trackCost, units: 'USD'},
      launcherAdditionalTrackMass: {value:rails.lower.mass,units:'kg'},
      launcherRecoveryTrackLength: {value:rails.recovery.length,units:'m'},
      launcherRecoveryTrackMass: {value:rails.recovery.mass,units:'kg'},
      launcherRecoveryTrackCost: {value:recoveryTrackCost,units:'USD'},
      launcherForkTransitionTunnelCost: {value: sharedTunnelRate * transitionLength, units: 'USD'},
      launcherRampTunnelSavings: {value: (sharedTunnelRate - branchTunnelRate) * reducedLength, units: 'USD'},
      launcherRecoveryInfrastructureCost: {value: total, units: 'USD'},
      adaptiveNutRecoveryGrapplerForce: {value: launcher.nutRecovery.recoveryForce, units: 'N'},
      adaptiveNutRecoveryDeceleration: {value: launcher.adaptiveNutBrakingDeceleration, units: 'm/s2'},
      launcherRampBranchTubeDiameter: {value: fork.rampRadius * 2, units: 'm'},
      launcherForkTransitionHeight: {value: 4 * radius, units: 'm'},
      launcherForkTransitionWidth: {value: 2 * radius, units: 'm'},
    } }
}
