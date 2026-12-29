import assert from 'node:assert/strict'
import fs from 'node:fs'
/* global window */
export default async function({page}) {
 await page.waitForFunction(()=>window.tetheredRing?.app?.launchSystem,{timeout:180000})
 const report=await page.evaluate(async()=>{
  const {app}=window.tetheredRing;app.shots.pause();let changed=false
  for(const [key,definition] of Object.entries(app.store.definitions))if(key.startsWith('show')&&typeof definition.value==='boolean'&&app.store.get(key)!==false){app.store.set(key,false);changed=true}
  for(const [key,value] of Object.entries({visualExaggerationX:1,launcherArchitecture:1}))if(app.store.get(key)!==value){app.store.set(key,value);changed=true}
  if(changed){app.store.derive();app.applyAllParameters()}const l=app.launchSystem;await l.terrainReady
  const p=app.store.derived,s={};l.genLauncherSpecs(p,s,app.planetSpec,{quiet:true,costOnly:true})
  const {applyTubeSectionCosts}=await import('/src/launcher/tubeSectionCosts.js')
  const {terrainProfilesCSV}=await import('/src/launcher/launcherTerrainAnalysis.js')
  applyTubeSectionCosts(l.terrainProfiles,p,l.tubeCostModel)
  const csv=terrainProfilesCSV(l.terrainProfiles)
  const originalLog=console.log,logs=[]
  console.log=(...args)=>logs.push(args.join(' '))
  try{await app.analyseLauncherTerrain()}finally{console.log=originalLog}
  const hotkeyCSV=logs.find(text=>text.startsWith('Ground Track Distance (m),'))
  if(!hotkeyCSV||hotkeyCSV.split('\n').length!==1025||hotkeyCSV.split('\n')[0].split(',').length!==6)throw new Error('Hotkey 7 must print 1024 rows and six columns')
  const {reinforcedConcreteSection}=await import('/src/launcher/submergedTubeWall.js')
  const a=l.terrainProfiles.accelerationRoute.samples.find(x=>x.alt<-30&&x.terrainElevationMeters<x.alt-20)
  const air=p.evacuatedTubeInteriorPressure.value/(287.05*p.evacuatedTubeInteriorTemperature.value)*Math.PI*a.radiusMeters**2
  const wall=reinforcedConcreteSection(p,{radius:a.radiusMeters,baseOuterRadius:a.baseOuterRadiusMeters,altitude:a.alt,installedMassPerMeter:l.tubeWallMassPerMeter.massDriver+air})
  const snapshot={params:p,plans:l.terrainProfiles.moorings,routes:{massDriver:l.terrainProfiles.accelerationRoute,ramp:l.terrainProfiles.routes[0],recovery:l.terrainProfiles.routes.find(r=>r.name==='adaptive-nut')},mass:l.tubeWallMassPerMeter,forkEnd:l.tubeFork?.end??0,rampLength:l.launcherRampLength}
  return {snapshot,csv,wall,sectionRows:l.engineeringSectionRows,trussMeshes:l.aboveGradeSupports.children.length,
   regions:Object.fromEntries(Object.entries(l.mooringEngineering).map(([k,m])=>[k,{mass:m.mass,cost:m.cost,netUplift:m.netUplift,loadedNetUplift:m.loadedNetUplift,grossBuoyancy:m.grossBuoyancy}])),
   costModelRegions:Object.fromEntries(Object.entries(l.constructionEngineering).map(([k,c])=>[k,c?{tunnel:c.tunnelLength,submerged:c.underwaterLength,above:c.aboveGradeLength,trussMass:c.supportMass,trussCost:c.supportCost}:null]))}
 })
 fs.writeFileSync('.scratch/loaded-tube-snapshot.json',JSON.stringify(report.snapshot));delete report.snapshot
 fs.writeFileSync('.scratch/terrain-section-costs.csv',report.csv);delete report.csv
 fs.writeFileSync('.scratch/loaded-tube-model.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
 assert.ok(Math.abs(report.wall.loadedInstalledMassPerMeter/report.wall.displacedWaterMassPerMeter-.95)<1e-8)
 assert.ok(report.wall.netUpliftPerMeter>report.wall.loadedNetUpliftPerMeter)
 assert.ok(report.sectionRows.length>0)
 assert.ok(!report.sectionRows.some(r=>/(Pier|Unknown|Diameter)/.test(r.label)))
}
