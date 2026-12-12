// These New Zealand preset settings also take precedence when a saved/recovered shot is restored.
export const NEW_ZEALAND_LAUNCHER_SETTINGS = Object.freeze({
  launcherStartDelayInSeconds: 5,
  launchSledReturnMotorAcceleration: 10,
  showLaunchVehicleCrew: false,
  launcherTubeOpacity: 0.075,
  launcherStagedLaunches: 2,
  launcherPrepopulatedLaunches: 0,
  numVirtualLaunchVehicles: 2,
  numVirtualLaunchSleds: 2,
  numVirtualAdaptiveNuts: 2,
  numLaunchesPerDay: 2,
})

export function applyNewZealandShotSettings(shot) {
  if (shot.preset !== 'newZealandLauncher') return false
  shot.parameters ??= {}
  let changed = false
  for (const [key, value] of Object.entries(NEW_ZEALAND_LAUNCHER_SETTINGS)) {
    if (key === 'launcherTubeOpacity' && (Object.hasOwn(shot.parameters,key) || Object.hasOwn(shot.parameterTracks ?? {},key))) continue
    if (!Object.is(shot.parameters[key], value)) {
      shot.parameters[key] = value
      changed = true
    }
    // Tracks are sampled during playback and scrubbing, after restoring the baseline.
    if (Object.hasOwn(shot.parameterTracks ?? {}, key)) {
      delete shot.parameterTracks[key]
      changed = true
    }
  }
  return repairNewZealandVehicleLookAt(shot) || changed
}

// Repair only this project's original accidental 5 km look-ahead offset. Other
// projects and deliberately edited framing offsets retain their saved composition.
export function repairNewZealandVehicleLookAt(shot) {
  if (shot.preset !== 'newZealandLauncher' || shot.name !== 'New Zealand Launcher Exaggerated'
    || shot.createdAt !== '2026-12-10T07:57:28.957Z') return false
  const original = [29.737618645665634,1576.480177560112,4777.643232763779]
  let changed = false
  for (const key of shot.camera?.keyframes ?? []) {
    if (key.time !== 0 || key.anchor?.type !== 'world' || key.lookAt?.type !== 'launchVehicle'
      || key.lookAt.launchIndex !== 0 || key.lookAt.orient !== 'follow'
      || !key.target?.every((v,i)=>Math.abs(v-original[i])<1e-6)) continue
    key.target = [0,0,0]
    changed = true
  }
  return changed
}
