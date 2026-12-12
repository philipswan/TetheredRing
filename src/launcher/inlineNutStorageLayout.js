import {adaptiveNutBodyEnvelope,launchTrainOffsets} from './launchAssemblyLayout.js'
import {launcherVisualScales} from './launcherVisuals.js'

export function inlineNutStorageLayout(params, capacity = 0) {
  const envelope=adaptiveNutBodyEnvelope(params),scale=params.launchSystemForwardScaleFactor.value
  const count=Math.max(1,Math.ceil(params.numLaunchesPerDay.value),Math.round(params.launcherStagedLaunches?.value??0),
    Math.round(params.launcherPrepopulatedLaunches?.value??0),Math.ceil(capacity))
  const pitch=envelope.length*scale+2
  const front=envelope.front*scale+params.adaptiveNutStopClearance.value
  const exaggeration=launcherVisualScales(params).length
  const pivot=launchTrainOffsets(params).vehicleForward+
    (params.launchVehicleBodyLength.value+params.launchVehicleNoseconeLength.value)/2*
    scale*params.launchVehicleScaleFactor.value
  // Nut rendering scales about the train's vehicle centre. Its front therefore
  // moves behind that pivot at large exaggerations; the empty vehicle envelope
  // must not be added to the end of the recovery tube.
  const displayFront=pivot+(envelope.front*scale-pivot)*exaggeration+
    params.adaptiveNutStopClearance.value
  return {capacity:count,pitch,front,length:count*pitch+front,displayFront,
    displayPitch:pitch*exaggeration,displayLength:Math.max(0,count*pitch*exaggeration+displayFront)}
}

export function inlineNutStorageState({time,launchIndex,stopTime,spacing,pitch,capacity=1,firstLaunch=0,stride=1,speed=2,lastLaunch=Infinity}) {
  const slot=(launchIndex-firstLaunch)/stride
  if(!Number.isInteger(slot)||slot<0||slot>=capacity||launchIndex>lastLaunch)return null
  const elapsed=time-launchIndex*spacing-stopTime
  if(elapsed<=0)return null
  const target=(capacity-slot)*pitch
  const deceleration=Math.max(0.5,speed*speed/(2*target))
  const brakingDistance=speed*speed/(2*deceleration)
  const cruiseTime=(target-brakingDistance)/speed
  if(elapsed<=cruiseTime)return {distance:speed*elapsed,speed,target,slot}
  const brakingTime=Math.min(speed/deceleration,elapsed-cruiseTime)
  return {distance:Math.min(target,speed*cruiseTime+speed*brakingTime-deceleration*brakingTime*brakingTime/2),
    speed:Math.max(0,speed-deceleration*brakingTime),target,slot}
}
