import {inlineNutStorageLayout} from './inlineNutStorageLayout.js'
import {STASH_WAIT,STASH_TRANSFER} from './stashingFacility.js'

// The next train stays in its queue slot until all components have completed
// recovery or left the evacuated launch system. Parked components remain stored.
export function sequentialLaunchReleaseTime({nutPath,sledPath,vehiclePath,params}) {
  const layout=inlineNutStorageLayout(params),speed=params.adaptiveNutStowingSpeed.value
  const target=layout.capacity*layout.pitch
  const braking=Math.max(0.5,speed*speed/(2*target))
  const nut=nutPath.getDuration()+(params.launcherArchitecture.value===1?target/speed+speed/(2*braking):STASH_WAIT+STASH_TRANSFER)
  const sled=sledPath.getDuration()+(sledPath.fallBack?.duration??0)+STASH_WAIT+STASH_TRANSFER
  const vehicle=vehiclePath.getDuration()
  return {nut,sled,vehicle,time:Math.max(nut,sled,vehicle)}
}
