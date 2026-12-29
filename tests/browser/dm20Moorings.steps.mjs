import assert from 'node:assert/strict'
import fs from 'node:fs'
/* global window */
export default async function({page}) {
 const reports=[]
 for(const architecture of [0,1]){
  const report=await page.evaluate(async architecture=>{
   const {app}=window.tetheredRing
   app.shots.pause()
   if(app.store.get('launcherArchitecture')!==architecture){app.store.set('launcherArchitecture',architecture);app.store.derive();app.applyAllParameters()}
   const l=app.launchSystem;await l.terrainReady
   const s={},r=l.rampProfile
   try{l.rampProfile=null;l.genLauncherSpecs(app.store.derived,s,app.planetSpec)}finally{l.rampProfile=r}
   const v=k=>s[k]?.value??0,p=app.store.derived
   const result={architecture,price:p.launcherMooringMaterial.value==='carbonFiber'?p.tetherFiberCostCarbonFiber.value:p.launcherMooringDM20Price.value,capital:v('totalCapitalCosts'),capitalSum:v('launcherMassDriverTotalCost')+v('launcherRampTotalCost')+
     v('launcherElevatedEvacuatedTubeTotalCost')+v('launcherRecoveryInfrastructureCost')+v('launcherVacuumPumpsCapitalCost'),
     railsCost:v('launcherTotalRailCost'),railsRawCost:(v('launcherTotalRailMass')-v('launcherElevatedTubeRailMass'))*p.launcherMassDriverRailMaterialCost.value+v('launcherElevatedTubeRailCost'),
     mooringMass:v('launcherMooringMaterialMass'),mooringCost:v('launcherMooringMaterialCost'),anchors:v('launcherMooringAnchorCount'),anchorCost:s.launcherMooringAnchorCost.value,
     regions:Object.fromEntries(Object.entries(l.mooringEngineering).map(([key,m])=>[key,{
       mass:m.mass,cost:m.cost,length:m.totalLength,netUplift:m.netUplift,maxNetBuoyancyPerMeter:m.maxUpliftPerMeter,
       trunkDiameter:[m.minTrunkDiameter,m.maxTrunkDiameter],maxTipDiameter:m.maxTipDiameter,
       maxAnchorTension:m.maxAnchorTension,anchorCount:m.anchorCount,unknownLength:m.unknownLength,
       unusableLength:m.unusableLength,nonBuoyantLength:m.nonBuoyantLength,
       maxStrengthError:Math.max(0,...m.stations.flatMap(s=>s.fans.flatMap(f=>f.branches.map(b=>Math.abs(b.breakingCapacity/b.tension-2)))))}]))}
   return result
  },architecture)
  console.log('DM20 mooring engineering:',JSON.stringify(report));reports.push(report)
  assert.ok(report.mooringMass>0&&report.anchors>0)
  assert.ok(Math.abs(report.mooringCost/report.mooringMass-report.price)<1e-8)
  assert.equal(report.anchorCost,null)
  assert.ok(Math.abs(report.railsCost-report.railsRawCost)<.01)
  assert.ok(Math.abs(report.capital-report.capitalSum)<.01)
  for(const m of Object.values(report.regions)){
   assert.ok(m.maxStrengthError<1e-8)
   assert.equal(m.unknownLength,0);assert.ok(m.unusableLength>=0) // Real anchor sites can be unsuitable; the length must remain explicit.
  }
  if(architecture)assert.ok(report.regions.recovery.mass>0)
 }
 fs.writeFileSync('.scratch/dm20-hawaii-report.json',JSON.stringify(reports,null,2))
}
