import fs from 'node:fs'
import {Vector3} from 'three'
import {tubeConcreteInventory} from '../src/launcher/tubeConcreteInventory.js'
import {estimateDM20Moorings} from '../src/launcher/dm20Moorings.js'

// Sensitivity analysis only: preserve paste and replace an assumed 65% aggregate
// volume, rather than replacing finished concrete with loose rock. Supplier mix
// qualification and delivered prices are still required. No production defaults change.
const s=JSON.parse(fs.readFileSync(process.argv[2]??'.scratch/current-material-snapshot.json','utf8'),(_,v)=>
 v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z)?new Vector3(v.x,v.y,v.z):v)
const p=s.params,fraction=.65,originalAggregateDensity=2700,originalAggregatePrice=.020
function walls(params){
 const regions=Object.entries(s.routes).filter(([,r])=>r).map(([k,r])=>tubeConcreteInventory(r,params,s.mass[k],{
  from:k==='recovery'?s.forkEnd:0,to:k==='ramp'?s.rampLength:r.lengthMeters,includeEndCap:k==='recovery'}))
 return Object.fromEntries(['cost','volume','concreteMass','steelMass'].map(k=>[k,regions.reduce((n,v)=>n+v[k],0)]))
}
function lines(params){
 return Object.entries(s.plans).reduce((sum,[k,plan])=>sum+estimateDM20Moorings(plan,params,()=>s.mass[k],{
  supportedSpans:s.construction?.[k]?.trusses??[]}).cost,0)
}
const baseline={...walls(p),mooringCost:lines(p)};baseline.total=baseline.cost+baseline.mooringCost
const candidates=[]
for(const [name,density] of [['Basalt',2800],['Magnetite',5100]]){
 const rho=p.densityOfConcrete.value+fraction*(density-originalAggregateDensity)
 const matrixCostAt=price=>p.densityOfConcrete.value*p.costOfConcrete.value+fraction*(density*price-originalAggregateDensity*originalAggregatePrice)
 const parametersAt=price=>({...p,densityOfConcrete:{value:rho},costOfConcrete:{value:matrixCostAt(price)/rho}})
 const zero=walls(parametersAt(0)),one=walls(parametersAt(1)),mooringCost=lines(parametersAt(0))
 const slope=(one.cost-zero.cost)/1000,intercept=zero.cost+mooringCost
 candidates.push({name,aggregateDensity:density,matrixDensity:rho,wallVolume:zero.volume,steelMass:zero.steelMass,mooringCost,
  totalIntercept:intercept,totalSlopePerDollarPerTonne:slope,breakEvenAgainstOrdinaryConcrete:(baseline.total-intercept)/slope,
  scenarios:[20,40,60,80,100].map(price=>({deliveredAggregateUSDPerTonne:price,total:intercept+slope*price,savingFraction:1-(intercept+slope*price)/baseline.total}))})
}
const [basalt,magnetite]=candidates
const comparisons=[15,20,25,30,40,50].map(price=>({basaltDeliveredUSDPerTonne:price,
 magnetiteBreakEvenUSDPerTonne:(basalt.totalIntercept+basalt.totalSlopePerDollarPerTonne*price-magnetite.totalIntercept)/magnetite.totalSlopePerDollarPerTonne}))
const report={basis:'Current geometry and existing anchor/fork layout; wall, reinforcing steel and mooring raw materials only; excludes unchanged capital and unestimated anchor/installation costs',
 assumptions:{fraction,originalAggregateDensity,originalAggregateUSDPerTonne:originalAggregatePrice*1000,loadedMassRatio:p.launcherSubmergedTubeMassRatio.value,steelVolumeFraction:p.launcherSubmergedTubeSteelVolumeFraction.value,steelUSDPerKg:p.launcherMassDriverTubeMaterial0Cost.value},baseline,candidates,comparisons}
fs.writeFileSync('.scratch/current-aggregate-comparison.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))
