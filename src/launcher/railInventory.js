import {brakingGuidewayCosts} from './brakingGuidewayCosts.js'
import {inlineNutStorageLayout} from './inlineNutStorageLayout.js'

// Physical centreline lengths only: rendering exaggeration and visibility do
// not add track. The original architecture has one shared sled/nut rail.
export function launcherRailInventory(params,launcher,area) {
  const separate=!!launcher.tubeFork
  const entrance=(launcher.queueInfrastructure?.physicalTubeLength??0)+params.launcherFeederRailLength.value
  const horizontal=launcher.launcherMassDriver1Length+launcher.launcherMassDriver2Length
  const ramp=launcher.launcherRampLength
  const eet=launcher.launchSledBrakingCurve?.getLength()??launcher.launcherElevatedEvacuatedTubeLength??0
  const nutPath=separate?launcher.launchRampCurve[0].getLength():0
  const nutRamp=separate?Math.min(nutPath,Math.max(0,launcher.adaptiveNutDetachDistance??0)):0
  const storage=separate?inlineNutStorageLayout(params,launcher.inlineNutStorage?.capacity??0).length:0
  const massPerMeter=area*params.launcherMassDriverRailMaterialDensity.value
  const price=params.launcherMassDriverRailMaterialCost.value
  const section=(sled,nut)=>{
    const length=sled+nut,mass=length*massPerMeter,materialCost=mass*price
    return {sled,nut,length,mass,materialCost,cost:materialCost}
  }
  const sections={entrance:section(entrance,separate?entrance:0),
    horizontal:section(horizontal,separate?horizontal:0),ramp:section(ramp,nutRamp),
    eet:{...section(eet,0),...brakingGuidewayCosts(params,launcher,eet)},recovery:section(0,separate?nutPath-nutRamp+storage:0)}
  const sum=items=>Object.fromEntries(['sled','nut','length','mass','materialCost','cost']
    .map(key=>[key,items.reduce((n,s)=>n+s[key],0)]))
  return {sections,massDriver:sum([sections.entrance,sections.horizontal]),ramp:sections.ramp,
    eet:sections.eet,recovery:sections.recovery,total:sum(Object.values(sections)),
    lower:section(0,Object.values(sections).reduce((n,s)=>n+s.nut,0))}
}
