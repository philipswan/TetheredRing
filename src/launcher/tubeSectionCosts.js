import {reinforcedConcreteSection} from './submergedTubeWall.js'
import {tunnelingCostPerMeter} from '../utils/tram.js'

function allocatedRate(stations,distance,cost) {
  let lo=0,hi=stations.length
  while(lo<hi){const mid=(lo+hi)>>1;if(stations[mid].end<=distance)lo=mid+1;else hi=mid}
  const s=stations[lo]
  return s&&distance>=s.start&&distance<=s.end?cost(s)/(s.end-s.start):0
}

// Local rates from the same hardware, mooring fans and truss members as the
// capital model. The shared fork tube is charged once to the launch path.
export function applyTubeSectionCosts(profiles,params,model) {
  const p=k=>params[k].value
  for(const route of [profiles.accelerationRoute,...profiles.routes].filter(Boolean))for(const s of route.samples) {
    const region=route===profiles.accelerationRoute?'massDriver':s.section==='eet'?'eet':route.name==='adaptive-nut'?'recovery':'ramp'
    if(region==='recovery'&&s.distanceMeters<model.forkEnd){s.sectionCostPerMeter=null;continue}
    if(region==='eet'){s.sectionCostPerMeter=model.eet;continue}
    const rate=model[region]
    if(!rate||!Number.isFinite(s.terrainElevationMeters)){s.sectionCostPerMeter=null;continue}
    const radius=s.radiusMeters??(region==='ramp'&&s.distanceMeters>=model.forkEnd?model.rampRadius:model.nominalRadius)
    const wall=p('launcherMassDriverTubeWallThickness'),liner=p('launcherMassDriverTubeLinerThickness')
    const shell=Math.PI*((radius+wall)**2-radius**2)*p('launcherMassDriverTubeMaterial0Density')*p('launcherMassDriverTubeMaterial0Cost')+
      Math.PI*((radius+wall+liner)**2-(radius+wall)**2)*p('launcherMassDriverTubeMaterial1Density')*p('launcherMassDriverTubeMaterial1Cost')
    let cost=rate.hardware+shell
    const buried=s.bottomClearanceMeters<0
    if(buried)cost+=tunnelingCostPerMeter(radius+1)
    else if(model.hasOcean&&s.alt<0&&s.terrainElevationMeters<s.alt-s.baseOuterRadiusMeters) {
      const air=p('evacuatedTubeInteriorPressure')/(287.05*p('evacuatedTubeInteriorTemperature'))*Math.PI*s.radiusMeters**2
      const concrete=reinforcedConcreteSection(params,{radius:s.radiusMeters,baseOuterRadius:s.baseOuterRadiusMeters,altitude:s.alt,
        installedMassPerMeter:rate.installedMass+air,separation:s.separationMeters,pinch:s.pinch,sectionName:region,sharedTrain:s.sharedTrain})
      cost+=concrete.costPerMeter
      cost+=allocatedRate(model.moorings[region]?.stations??[],s.distanceMeters,station=>station.fans.reduce((n,f)=>n+f.mass,0)*model.moorings[region].price+(station.anchorCost??0))
    }
    if(!buried) {
      const trusses=(model.construction[region]?.trusses??[]).map(t=>({start:t.distance-t.span/2,end:t.distance+t.span/2,cost:t.cost}))
      cost+=allocatedRate(trusses,s.distanceMeters,t=>t.cost)
    }
    s.sectionCostPerMeter=cost+(rate.endCap??0)
  }
  return profiles
}
