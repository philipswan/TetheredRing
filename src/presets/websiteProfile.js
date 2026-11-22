// Public-hosting defaults; the simulation and its controls remain the same codebase.
export function applyWebsiteProfile(params, scene) {
  for (const name of ['showClouds', 'showStarshipIFT6Telemetry']) params[name].value = false
  scene.maxCachedTiles = Math.min(scene.maxCachedTiles ?? 256, 256)
  scene.maxTileGpuBytes = Math.min(scene.maxTileGpuBytes ?? 256 * 1024 * 1024, 256 * 1024 * 1024)
  scene.maxConcurrentTileLoads = Math.min(scene.maxConcurrentTileLoads ?? 4, 4)
  const moon = params.planetName.value === 'Moon'
  scene.planet2Assets = moon ? ['moon', 'moon_tranquillitatis', 'moon_korolev'] :
    params.planetName.value === 'Earth' ? ['earth', 'hawaii', 'chimborazo'] : []
}
