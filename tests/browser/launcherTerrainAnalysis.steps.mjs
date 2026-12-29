import assert from 'node:assert/strict'
import fs from 'node:fs'
/* global window */
export default async function({page}) {
 const reports=[]
 for(const [architecture,x] of [[1,1],[1,50],[0,1]]) {
  const result=await page.evaluate(async({architecture,x})=>{
   const {app}=window.tetheredRing
   app.shots.pause()
   app.store.set('launcherArchitecture',architecture);app.store.set('visualExaggerationX',x)
   app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
   const l=app.launchSystem,profiles=l.terrainProfiles,s={},r=l.rampProfile
   try{l.rampProfile=null;l.genLauncherSpecs(app.store.derived,s,app.planetSpec)}finally{l.rampProfile=r}
   const {terrainProfilesCSV}=await import('/src/launcher/launcherTerrainAnalysis.js')
   const summary=profiles?.routes.map(route=>({name:route.name,count:route.samples.length,
    missing:route.samples.filter(s=>s.status==='unknown').length,
    sources:[...new Set(route.samples.map(s=>s.source))],
    nativeSamples:route.samples.filter(s=>s.sourceResolution==='native').length,
    spacing:[...new Set(route.samples.map(s=>s.sourcePixelSpacingMeters))],
    endpoint:route.samples.at(-1)}))
   return {architecture,x,summary,profiles:architecture===1&&x===1?profiles:null,
    csv:architecture===1&&x===1?terrainProfilesCSV(profiles):null,
    costs:Object.fromEntries(Object.entries(s).filter(([key])=>/TerrainUnknown|UndergroundLength|AboveGroundLength|UnderwaterSupported|TubeSupport|RampTunnelingCost|RecoveryTunnel|TotalCapitalCost$/.test(key)).map(([key,v])=>[key,v.value]))}
  },{architecture,x})
  const {profiles,csv,...report}=result
  console.log('Terrain analysis:',JSON.stringify(report));reports.push(report)
  assert.equal(report.summary.length,architecture?2:1)
  assert.ok(report.summary.every(r=>r.missing===0&&r.nativeSamples>0))
  assert.ok(report.summary.every(r=>r.spacing.every(Number.isFinite)))
  assert.equal(report.costs.launcherRampTerrainUnknownLength,0)
  if(architecture){assert.equal(report.costs.launcherRecoveryTerrainUnknownLength,0);assert.ok(report.costs.launcherRecoveryAboveGroundLength>0);assert.ok(report.costs.launcherRecoveryTubeSupportCost>0)}
  if(profiles){
    await page.keyboard.press('Digit7')
    await page.waitForFunction(()=>window.tetheredRing.app.launcherTerrainAnalysis?.routes.length===2)
    fs.writeFileSync('.scratch/new-zealand-tube-terrain.json',JSON.stringify(profiles));fs.writeFileSync('.scratch/new-zealand-tube-terrain.csv',csv)}
 }
 assert.deepEqual(reports[0].costs,reports[1].costs,'visual exaggeration changed construction costs')
 assert.deepEqual(reports[0].summary,reports[1].summary,'visual exaggeration changed physical terrain output')
}
