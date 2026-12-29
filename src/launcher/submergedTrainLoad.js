import {adaptiveNutBodyEnvelope,launchTrainOffsets} from './launchAssemblyLayout.js'
import {launchSledLayout} from './LaunchSledGeometry.js'

// Static occupied line load, over the real train footprint, never over an entire
// kilometre of tube. Rendering exaggeration does not change this weight or length.
const cache=new WeakMap()
export function submergedTrainLoad(params,section='massDriver',sharedTrain=false) {
  const keys=['launcherArchitecture','adaptiveNutBodyLength','adaptiveNutGrapplerLength','adaptiveNutGrapplerBallJointRadius','launchVehicleBodyLength','launchVehicleNoseconeLength','launchVehicleEmptyMass','launchVehiclePayloadMass','launchVehiclePropellantMass','launchSledMass','launcherAdaptiveNutMass']
  const signature=keys.map(k=>params[k].value).join('|')
  let entry=cache.get(params)
  if(entry?.signature!==signature){entry={signature,sections:new Map()};cache.set(params,entry)}
  const sectionKey=section+':'+sharedTrain
  if(entry.sections.has(sectionKey))return entry.sections.get(sectionKey)
  const physical=Object.create(params,{launchSystemForwardScaleFactor:{value:{value:1}},launchVehicleScaleFactor:{value:{value:1}}})
  const p=k=>params[k].value,nut=adaptiveNutBodyEnvelope(physical),sled=launchSledLayout(physical)
  const offset=launchTrainOffsets(physical).sledAft
  const vehicleMass=p('launchVehicleEmptyMass')+p('launchVehiclePayloadMass')+p('launchVehiclePropellantMass')
  let parts=[{aft:nut.aft,front:nut.front,mass:p('launcherAdaptiveNutMass')},
    {aft:sled.aft,front:sled.aft+sled.length,mass:p('launchSledMass')},
    {aft:offset,front:offset+p('launchVehicleBodyLength')+p('launchVehicleNoseconeLength'),mass:vehicleMass}]
  if(section==='recovery')parts=parts.slice(0,1)
  else if(section==='ramp'&&p('launcherArchitecture')===1&&!sharedTrain)parts=parts.slice(1)
  const length=Math.max(...parts.map(x=>x.front))-Math.min(...parts.map(x=>x.aft))
  const mass=parts.reduce((n,x)=>n+x.mass,0)
  const result={mass,length,massPerMeter:mass/length};entry.sections.set(sectionKey,result);return result
}
