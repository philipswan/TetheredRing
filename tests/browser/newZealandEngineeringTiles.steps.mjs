import assert from 'node:assert/strict'
import fs from 'node:fs'
/* global window */
const golden=[{"lat": -39.4, "lon": 175.4, "referenceHeight": 906.9402797826576}, {"lat": -39.3, "lon": 175.55, "referenceHeight": 2432.537130592106}, {"lat": -39.199999999999996, "lon": 175.70000000000002, "referenceHeight": 1500.5299752635283}, {"lat": -39.448596632017306, "lon": 176.58221269792517, "referenceHeight": 384.1792427524881}, {"lat": -39.48032429698054, "lon": 176.7801931052283, "referenceHeight": 166.3237915146592}, {"lat": -39.40158478661577, "lon": 176.29332155795635, "referenceHeight": 909.1410704520681}]
export default async function({page}) {
 await page.waitForFunction(()=>window.tetheredRing?.app?.launchSystem,{timeout:180000})
 const report=await page.evaluate(async golden=>{
  const {app}=window.tetheredRing;app.shots.pause();await app.launchSystem.terrainReady
  const r=app.planet.lod,rows=[]
  const multiplier=r.displacementScaleMultiplier
  for(const p of golden){const a=await app.planet.sampleEngineeringTerrain(p.lat,p.lon),b=await r.fixedTerrainSample(p.lat,p.lon);rows.push({...p,...a,referenceError:Math.abs(a.heightMeters-p.referenceHeight),sharedError:Math.abs(a.heightMeters-b.heightMeters)})}
  r.displacementScaleMultiplier=100
  const exaggerated=await app.planet.sampleEngineeringTerrain(golden[0].lat,golden[0].lon)
  r.displacementScaleMultiplier=multiplier
  const profiles=app.launchSystem.terrainProfiles
  const {terrainProfilesCSV}=await import('/src/launcher/launcherTerrainAnalysis.js')
  const s={},l=app.launchSystem,old=l.rampProfile
  try{l.rampProfile=null;l.genLauncherSpecs(app.store.derived,s,app.planetSpec)}finally{l.rampProfile=old}
  return {rows,hasLegacySampler:!!app.planet.engineeringTerrain,legacyRequests:window.__legacyElevationRequests??0,exaggerationError:Math.abs(exaggerated.heightMeters-rows[0].heightMeters),
    terrainSamples:profiles.routes.reduce((n,r)=>n+r.samples.length,0),missingTerrain:profiles.routes.flatMap(r=>r.samples).filter(s=>!Number.isFinite(s.terrainElevationMeters)).length,
    csvRows:terrainProfilesCSV(profiles).split('\n').length,capital:s.totalCapitalCosts.value,
    loadedAssets:r.loadedAssets.map(a=>a.name)}
 },golden)
 console.log('Unified engineering terrain:',JSON.stringify(report));fs.writeFileSync('.scratch/nz-engineering-unified.json',JSON.stringify(report,null,2))
 assert.equal(report.hasLegacySampler,false);assert.equal(report.legacyRequests,0);assert.equal(report.exaggerationError,0)
 assert.equal(report.missingTerrain,0);assert.equal(report.csvRows,257);assert.ok(report.terrainSamples>512)
 assert.ok(Number.isFinite(report.capital)&&report.capital>0)
 for(const row of report.rows){assert.equal(row.source,'new_zealand');assert.equal(row.width,256);assert.equal(row.sharedError,0);assert.ok(row.referenceError<10)}
}
