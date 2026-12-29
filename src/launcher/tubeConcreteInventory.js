import {reinforcedConcreteSection} from './submergedTubeWall.js'
import {sampleTubeProfile} from './dm20Moorings.js'

export function tubeConcreteInventory(route,params,massPerMeter,{from=0,to=route?.lengthMeters??0,includeEndCap=false}={}) {
  const result={volume:0,mass:0,concreteMass:0,steelMass:0,cost:0,length:0,maxThickness:0,endCapCost:0}
  if(!route)return result
  const distances=[from,...route.samples.map(s=>s.distanceMeters).filter(s=>s>from&&s<to),to]
  for(let i=1;i<distances.length;i++) {
    const length=distances[i]-distances[i-1],s=sampleTubeProfile(route,(distances[i]+distances[i-1])/2)
    if(!(length>0)||s.altitude>=0||s.terrain===null||s.terrain>=s.altitude-s.baseOuterRadius)continue
    const mass=massPerMeter+params.evacuatedTubeInteriorPressure.value/(287.05*params.evacuatedTubeInteriorTemperature.value)*Math.PI*s.radius**2
    const wall=reinforcedConcreteSection(params,{radius:s.radius,baseOuterRadius:s.baseOuterRadius,altitude:s.altitude,
      installedMassPerMeter:mass,separation:s.separation,pinch:s.pinch,sectionName:s.sectionName,sharedTrain:s.sharedTrain})
    result.volume+=wall.volumePerMeter*length;result.mass+=wall.massPerMeter*length
    result.concreteMass+=wall.concreteMassPerMeter*length;result.steelMass+=wall.steelMassPerMeter*length
    result.cost+=wall.costPerMeter*length;result.length+=length;result.maxThickness=Math.max(result.maxThickness,wall.thickness)
  }
  if(includeEndCap&&to===route.lengthMeters) {
    const s=sampleTubeProfile(route,to)
    if(s.altitude<0&&s.terrain!==null&&s.terrain<s.altitude-s.baseOuterRadius) {
      const air=params.evacuatedTubeInteriorPressure.value/(287.05*params.evacuatedTubeInteriorTemperature.value)*Math.PI*s.radius**2
      const wall=reinforcedConcreteSection(params,{radius:s.radius,baseOuterRadius:s.baseOuterRadius,altitude:s.altitude,installedMassPerMeter:massPerMeter+air,sectionName:s.sectionName,sharedTrain:s.sharedTrain})
      const volume=2*Math.PI/3*(wall.outerRadius**3-s.baseOuterRadius**3)
      if(wall.volumePerMeter>0) {
        const scale=volume/wall.volumePerMeter
        result.volume+=volume;result.mass+=wall.massPerMeter*scale
        result.concreteMass+=wall.concreteMassPerMeter*scale;result.steelMass+=wall.steelMassPerMeter*scale;result.cost+=wall.costPerMeter*scale;result.endCapCost+=wall.costPerMeter*scale
      }
    }
  }
  return result
}
