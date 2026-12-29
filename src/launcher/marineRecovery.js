// Reuse the route's engineering/bathymetry samples. Require enough clear sea
// floor for the full-diameter coupling, not merely a negative terrain altitude.
export async function marineRecoverySite(launcher,profiles) {
  const route=profiles.routes.find(r=>r.name==='adaptive-nut'),fork=launcher.tubeFork
  if(!route||!fork||!launcher.planetSpec.hasOcean)return null
  const radius=fork.radius+launcher.engineeringTerrainParams.launcherMassDriverTubeWallThickness.value
  const safe=s=>s.distanceMeters>fork.end&&Number.isFinite(s.terrainElevationMeters)&&s.terrainElevationMeters<0&&s.alt+(s.outerRadiusMeters??radius)<0&&s.alt-(s.outerRadiusMeters??radius)>s.terrainElevationMeters
  const couplingLength=10*fork.radius
  for(let i=0;i<route.samples.length-1;i++)if(safe(route.samples[i])&&safe(route.samples[i+1])&&route.samples[i+1].distanceMeters-route.samples[i].distanceMeters>=couplingLength) {
    const marineStartDistance=route.samples[i].distanceMeters
    return {marineStartDistance}
  }
  return null
}
