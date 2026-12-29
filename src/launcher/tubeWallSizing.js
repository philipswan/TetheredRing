import {launcherRailInventory} from './railInventory.js'
import {nutRecoveryCosts} from './nutRecoveryCosts.js'

// Same installed hardware inventory used by Engineering Details; no vehicles or
// visual exaggeration. Keep these regional masses available before meshes build.
export function tubeWallInstalledMass(params,launcher) {
  const p=k=>params[k].value,s={}
  launcher.railModelObject.genSpecs(params,s)
  const rails=launcherRailInventory(params,launcher,s.massDriverRailCrosssectionalArea.value)
  const recovery=nutRecoveryCosts(params,launcher,s.massDriverRailCrosssectionalArea.value,rails)
  const r=p('launcherMassDriverTubeInnerRadius'),w=p('launcherMassDriverTubeWallThickness'),l=p('launcherMassDriverTubeLinerThickness')
  const wallArea=Math.PI*((r+w)**2-r*r),linerArea=Math.PI*((r+w+l)**2-(r+w)**2)
  const density=p('launcherMassDriverTubeMaterial0Density'),linerDensity=p('launcherMassDriverTubeMaterial1Density')
  const horizontal=launcher.launcherMassDriver1Length+launcher.launcherMassDriver2Length,ramp=launcher.launcherRampLength
  const brackets=launcher.bracketInfrastructure?.layout
  const bracketMass=region=>(brackets?.regions[region]?.volume??0)*p('launcherMassDriverScrewBracketDensity')
  const screwMass=.1539*p('launcherMassDriverScrewMaterialDensity')*p('launcherMassDriverNumScrews')
  const deceleration=screwMass*launcher.nutDecelerationScrewSegmentExactLength*launcher.nutDecelerationScrewSegments
  const rampWallVolume=recovery?.rampWallVolume??wallArea*ramp
  const rampLinerVolume=recovery?.rampLinerVolume??linerArea*ramp
  const flywheel=Math.PI*(p('launcherMassDriverFlywheelOuterRadius')**2-p('launcherMassDriverFlywheelInnerRadius')**2)*p('launcherMassDriverFlywheelLengthFactor')*p('launcherMassDriverFlywheelMaterialDensity')*launcher.launcherMassDriver2Length*p('launcherMassDriverNumScrews')
  const accelerationLength=launcher.terrainProfiles?.accelerationRoute?.lengthMeters??horizontal+p('launcherFeederRailLength')+(launcher.queueInfrastructure?.physicalTubeLength??0)
  const recoveryLength=recovery?.specs.adaptiveNutRecoveryTunnelLength.value??1
  return {
    massDriver:(wallArea*horizontal*density+linerArea*horizontal*linerDensity+bracketMass('massDriver')+rails.massDriver.mass+screwMass*launcher.massDriverAccelerationScrewSegmentExactLength*launcher.massDriverAccelerationScrewSegments+flywheel)/Math.max(1,accelerationLength),
    ramp:((recovery?0:deceleration)+bracketMass('ramp')+rails.ramp.mass+rampWallVolume*density+rampLinerVolume*linerDensity)/Math.max(1,ramp),
    recovery:((recovery?.recoveryWallVolume??wallArea*recoveryLength)*density+(recovery?.recoveryLinerVolume??linerArea*recoveryLength)*linerDensity+rails.recovery.mass+deceleration+bracketMass('recovery'))/Math.max(1,recoveryLength)
  }
}
