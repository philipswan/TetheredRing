import {submergedTrainLoad} from './submergedTrainLoad.js'
import {submergedTubeArea} from './tubeBuoyancy.js'

// Additional reinforced-concrete jacket outside the existing steel wall/liner.
// Steel fraction is by VOLUME, replacing concrete in the composite section.
// This is buoyancy sizing, not a pressure/buckling design certification.
export function reinforcedConcreteSection(params,{radius,baseOuterRadius,altitude,installedMassPerMeter,separation=0,pinch=0,sectionName='massDriver',sharedTrain=false}) {
  const p=k=>params[k].value,waterDensity=1025
  const train=submergedTrainLoad(params,sectionName,sharedTrain)
  const loadedBaseMass=installedMassPerMeter+train.massPerMeter
  const massRatio=p('launcherSubmergedTubeMassRatio')
  const steelFraction=p('launcherSubmergedTubeSteelVolumeFraction')
  const concreteDensity=p('densityOfConcrete'),steelDensity=p('launcherMassDriverTubeMaterial0Density')
  const density=(1-steelFraction)*concreteDensity+steelFraction*steelDensity
  const fullArea=r=>submergedTubeArea(r,-Infinity,separation,pinch)
  const baseArea=fullArea(baseOuterRadius),displacedArea=submergedTubeArea(baseOuterRadius,altitude,separation,pinch)
  const originalNetMass=Math.max(0,waterDensity*displacedArea-installedMassPerMeter)
  const sectionAt=thickness=>{
    const outerRadius=baseOuterRadius+thickness
    const volumePerMeter=fullArea(outerRadius)-baseArea
    const addedDisplacedArea=submergedTubeArea(outerRadius,altitude,separation,pinch)-displacedArea
    return {outerRadius,volumePerMeter,addedDisplacedArea,netMass:density*volumePerMeter-massRatio*waterDensity*addedDisplacedArea}
  }
  let thickness=0
  if(altitude<0&&massRatio*waterDensity*displacedArea>loadedBaseMass) {
    if(!(density>waterDensity))throw new Error('Reinforced concrete must be denser than seawater.')
    const requiredVolume=(massRatio*waterDensity*displacedArea-loadedBaseMass)/(density-massRatio*waterDensity)
    const circularThickness=Math.sqrt(baseOuterRadius**2+requiredVolume/Math.PI)-baseOuterRadius
    if(separation===0&&altitude<=-baseOuterRadius-circularThickness)thickness=circularThickness
    else {
    let lo=0,hi=Math.max(.01,radius/10)
    while(sectionAt(hi).netMass<massRatio*waterDensity*displacedArea-loadedBaseMass)hi*=2
    for(let i=0;i<48;i++){const mid=(lo+hi)/2;if(sectionAt(mid).netMass<massRatio*waterDensity*displacedArea-loadedBaseMass)lo=mid;else hi=mid}
    thickness=(lo+hi)/2
    }
  }
  const section=sectionAt(thickness)
  const concreteMassPerMeter=section.volumePerMeter*(1-steelFraction)*concreteDensity
  const steelMassPerMeter=section.volumePerMeter*steelFraction*steelDensity
  return {...section,innerRadius:radius,baseOuterRadius,thickness,concreteMassPerMeter,steelMassPerMeter,
    massPerMeter:concreteMassPerMeter+steelMassPerMeter,
    costPerMeter:concreteMassPerMeter*p('costOfConcrete')+steelMassPerMeter*p('launcherMassDriverTubeMaterial0Cost'),
    originalNetUpliftPerMeter:originalNetMass*9.81,trainMassPerMeter:train.massPerMeter,trainMass:train.mass,trainLength:train.length,
    loadedInstalledMassPerMeter:loadedBaseMass+concreteMassPerMeter+steelMassPerMeter,
    loadedTargetAchieved:Math.abs(loadedBaseMass+concreteMassPerMeter+steelMassPerMeter-massRatio*waterDensity*(displacedArea+section.addedDisplacedArea))<1e-6,
    displacedWaterMassPerMeter:waterDensity*(displacedArea+section.addedDisplacedArea),
    installedMassPerMeter:installedMassPerMeter+concreteMassPerMeter+steelMassPerMeter,
    loadedNetUpliftPerMeter:(waterDensity*(displacedArea+section.addedDisplacedArea)-loadedBaseMass-concreteMassPerMeter-steelMassPerMeter)*9.81,
    netUpliftPerMeter:(waterDensity*(displacedArea+section.addedDisplacedArea)-installedMassPerMeter-concreteMassPerMeter-steelMassPerMeter)*9.81}
}
