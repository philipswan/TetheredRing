// These New Zealand preset settings also take precedence when a saved/recovered shot is restored.
export const NEW_ZEALAND_LAUNCHER_SETTINGS = Object.freeze({
  launcherStartDelayInSeconds: 5,
  showLaunchVehicleCrew: false,
})

export function applyNewZealandShotSettings(shot) {
  if (shot.preset !== 'newZealandLauncher') return false
  shot.parameters ??= {}
  let changed = false
  for (const [key, value] of Object.entries(NEW_ZEALAND_LAUNCHER_SETTINGS)) {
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
  return changed
}
