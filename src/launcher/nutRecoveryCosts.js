import {inlineNutStorageLayout} from './inlineNutStorageLayout.js'
import { recoveryTrackExtension } from './separateNutRecovery.js'
import { tunnelingCostPerMeter } from '../utils/tram.js'

// Planning estimate: ordinary per-metre rates, with a 50% allowance over the
// short shared Y-junction. The junction is included in ramp cost, never added twice.
export function nutRecoveryCosts(params, launcher, railArea) {
  const fork = launcher.tubeFork
  if (!fork) return null
  const p = key => params[key].value
  const radius = fork.radius, wall = p('launcherMassDriverTubeWallThickness'), liner = p('launcherMassDriverTubeLinerThickness')
  const wallArea = r => Math.PI * ((r + wall)**2 - r**2)
  const linerArea = r => Math.PI * ((r + wall + liner)**2 - (r + wall)**2)
  const shellCost = r => wallArea(r) * p('launcherMassDriverTubeMaterial0Density') * p('launcherMassDriverTubeMaterial0Cost')
    + linerArea(r) * p('launcherMassDriverTubeMaterial1Density') * p('launcherMassDriverTubeMaterial1Cost')
  const transitionLength = fork.end - fork.start
  const junctionAllowance = 1.5
  const equivalentSharedLength = fork.start + junctionAllowance * transitionLength
  const reducedLength = Math.max(0, launcher.launcherRampLength - fork.end)
  const sharedTunnelRate = tunnelingCostPerMeter(radius + 1)
  const branchTunnelRate = tunnelingCostPerMeter(fork.rampRadius + 1)
  const rampTunnelCost = sharedTunnelRate * equivalentSharedLength + branchTunnelRate * reducedLength
  const storage=inlineNutStorageLayout(params,launcher.inlineNutStorage?.capacity??0)
  const recoveryLength = Math.max(0, launcher.launchRampCurve[0].getLength() - fork.end) + recoveryTrackExtension(params,storage.capacity)
  const tunnelCost = sharedTunnelRate * recoveryLength
  // Upper track replaces the original rail; this is the additional lower track.
  const trackLength = launcher.launcherMassDriver1Length + launcher.launcherMassDriver2Length
    + p('launcherFeederRailLength') + (launcher.queueInfrastructure?.physicalTubeLength ?? launcher.queueInfrastructure?.curve.getLength() ?? 0)
    + launcher.launchRampCurve[0].getLength() + recoveryTrackExtension(params,storage.capacity)
  const trackCost = 2 * railArea * trackLength * p('launcherMassDriverRailMaterialDensity') * p('launcherMassDriverRailMaterialCost')
  const tubeCost = 2 * shellCost(radius) * recoveryLength
  const total = tunnelCost + trackCost + tubeCost
  const rampVolume = Math.PI * radius**2 * equivalentSharedLength + Math.PI * fork.rampRadius**2 * reducedLength
  return { rampTunnelCost,
    rampWallVolume: wallArea(radius) * equivalentSharedLength + wallArea(fork.rampRadius) * reducedLength,
    rampLinerVolume: linerArea(radius) * equivalentSharedLength + linerArea(fork.rampRadius) * reducedLength,
    total,
    volumeDelta: rampVolume - Math.PI * radius**2 * launcher.launcherRampLength + Math.PI * radius**2 * recoveryLength,
    specs: {
      adaptiveNutStowingSpeed: {value:params.adaptiveNutStowingSpeed?.value??2,units:'m/s'},
      adaptiveNutInlineStorageCapacity: {value:storage.capacity,units:'nuts'},
      adaptiveNutInlineStorageLength: {value:storage.length,units:'m'},
      adaptiveNutRecoveryTunnelLength: {value: recoveryLength, units: 'm'},
      adaptiveNutRecoveryTunnelCost: {value: tunnelCost, units: 'USD'},
      adaptiveNutRecoveryTubeCost: {value: tubeCost, units: 'USD'},
      launcherAdditionalTrackLength: {value: trackLength, units: 'm'},
      launcherAdditionalTrackCost: {value: trackCost, units: 'USD'},
      launcherForkTransitionTunnelCost: {value: junctionAllowance * sharedTunnelRate * transitionLength, units: 'USD'},
      launcherRampTunnelSavings: {value: (sharedTunnelRate - branchTunnelRate) * reducedLength, units: 'USD'},
      launcherRecoveryInfrastructureCost: {value: total, units: 'USD'},
      adaptiveNutRecoveryGrapplerForce: {value: launcher.nutRecovery.recoveryForce, units: 'N'},
      adaptiveNutRecoveryDeceleration: {value: launcher.adaptiveNutBrakingDeceleration, units: 'm/s2'},
      launcherRampBranchTubeDiameter: {value: fork.rampRadius * 2, units: 'm'},
      launcherForkTransitionHeight: {value: 4 * radius, units: 'm'},
      launcherForkTransitionWidth: {value: 2 * radius, units: 'm'},
    } }
}
