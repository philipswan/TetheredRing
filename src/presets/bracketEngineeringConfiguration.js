import {toAFromBLauncherArchitecture} from './toAFromBLauncherArchitecture.js'

export const BRACKET_SITES={'Hawaii (Mauna Kea)':'hawaii','New Zealand (Ruapehu)':'newZealand'}
export const BRACKET_DESTINATIONS={'Low Earth orbit (LEO)':'Low Earth Orbit','Mars':'Mars'}
export function bracketEngineeringConfiguration(params) {
  const site=String(params.bracketEngineeringSite?.value).toLowerCase()==='newzealand'?'newZealand':'hawaii'
  const value=String(params.bracketEngineeringDestination?.value??'auto').toLowerCase()
  const destination=['leo','low earth orbit'].includes(value)?'Low Earth Orbit':value==='mars'?'Mars':site==='newZealand'?'Low Earth Orbit':'Mars'
  return {site,destination}
}

// Preserve the site's established hardware, terrain fit and operational settings.
// For an alternate mission, use the existing mission solver and copy its mission
// outputs rather than replacing the site with another preset's architecture.
export function applyBracketEngineeringDestination(params,destination) {
  if(params.launchToPlanet.value!==destination){
    const mission=Object.fromEntries(Object.entries(params).map(([key,value])=>[key,{...value}]))
    toAFromBLauncherArchitecture(mission,params.launcherRampEndLatitude.value,params.launcherRampEndLongitude.value,
      params.launcherMassDriverAltitude.value,params.launcherRampExitAltitude.value,'Earth',destination)
    for(const key of ['launchFromPlanet','launchToPlanet','launcherMassDriverExitVelocity','launchVehicleEmptyMass','launchVehiclePayloadMass',
      'launchVehiclePropellantMass','launchVehicleSeaLevelRocketExhaustVelocity','launchVehicleVacuumRocketExhaustVelocity',
      'launchVehiclePropellantMassFlowRate','launchVehicleAdaptiveThrust','launcherCoastTime','propellantNeededForLandingOnMars'])params[key].value=mission[key].value
  }
  if(destination==='Low Earth Orbit')params.propellantNeededForLandingOnMars.value=0
}
