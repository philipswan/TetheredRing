import fs from 'node:fs'
import {Vector3} from 'three'
import {estimateDM20Moorings,DM20} from '../src/launcher/dm20Moorings.js'
import {tubeConcreteInventory} from '../src/launcher/tubeConcreteInventory.js'

// Run after capturing a numerical launcher snapshot; prices are screening inputs,
// not project quotes. Keep production defaults unchanged until reviewed.
const snapshotPath=process.argv[2]??'.scratch/loaded-tube-snapshot.json'
const s=JSON.parse(fs.readFileSync(snapshotPath,'utf8')),p=s.params
const vector=v=>new Vector3(v.x,v.y,v.z)
for(const plan of Object.values(s.plans))for(const station of plan.stations){station.up=vector(station.up);for(const a of station.anchors)a.position=vector(a.position);for(const a of station.attachments)a.position=vector(a.position)}
function walls(params){
 const byRegion={}
 for(const [key,route] of Object.entries(s.routes))if(route)byRegion[key]=tubeConcreteInventory(route,params,s.mass[key],{from:key==='recovery'?s.forkEnd:0,to:key==='ramp'?s.rampLength:route.lengthMeters,includeEndCap:key==='recovery'})
 return {byRegion,cost:Object.values(byRegion).reduce((n,v)=>n+v.cost,0),mass:Object.values(byRegion).reduce((n,v)=>n+v.mass,0),volume:Object.values(byRegion).reduce((n,v)=>n+v.volume,0)}
}
function lines(params,override){
 const byRegion={}
 for(const [key,plan] of Object.entries(s.plans)){const m=estimateDM20Moorings(plan,params,()=>s.mass[key],override);byRegion[key]={mass:m.mass,cost:m.cost,uncostedLength:m.unknownLength+m.unusableLength}}
 return {byRegion,mass:Object.values(byRegion).reduce((n,v)=>n+v.mass,0),cost:Object.values(byRegion).reduce((n,v)=>n+v.cost,0)}
}
const baselineWalls=walls(p),baselineLines=lines(p),baselineTotal=baselineWalls.cost+baselineLines.cost
const filler=[]
// 40% volume replacement of the existing concrete matrix is a sensitivity case,
// not a certified structural mix. Concrete already contains ordinary aggregate.
// Basalt density: FHWA-HRT-04-127, table 29. Slag: FHWA-RD-97-148, 3.2-3.6 SG.
// Magnetite: LKAB MagnaDense 0.5 data sheet, 5.1 t/m3.
for(const [name,density,benchmarkPrice] of [['Basalt',2800,.0185],['Steel slag',3400,null],['Magnetite',5100,null]]){
 const fraction=.4,rho=.6*p.densityOfConcrete.value+.4*density
 const parametersAt=price=>({...p,densityOfConcrete:{value:rho},costOfConcrete:{value:(.6*p.densityOfConcrete.value*p.costOfConcrete.value+fraction*density*price)/rho}})
 const atZero=walls(parametersAt(0)),atOne=walls(parametersAt(1)),mooring=lines(parametersAt(0))
 const ceiling=(baselineTotal-atZero.cost-mooring.cost)/(atOne.cost-atZero.cost)
 const row={name,fillerVolumeFractionOfMatrix:fraction,matrixDensity:rho,breakEvenFillerPricePerTonne:ceiling*1000,mooringCost:mooring.cost,wallVolume:atZero.volume}
 if(benchmarkPrice!==null){row.benchmarkPricePerTonne=benchmarkPrice*1000;row.benchmarkDescription='USGS 2025 US average crushed-stone plant value; not a NZ basalt quote';row.wallCost=atZero.cost+(atOne.cost-atZero.cost)*benchmarkPrice;row.totalWallAndMooringCost=row.wallCost+mooring.cost;row.savingFraction=1-row.totalWallAndMooringCost/baselineTotal}
 filler.push(row)
}
// Supplier says high-density concrete can reach 4,000 kg/m3; find the maximum
// finished-matrix price that beats the current ordinary-concrete + line cost.
const heavyZero={...p,densityOfConcrete:{value:4000},costOfConcrete:{value:0}},heavyOne={...heavyZero,costOfConcrete:{value:1}}
const w0=walls(heavyZero),w1=walls(heavyOne),hl=lines(heavyZero)
filler.push({name:'Finished heavyweight concrete',matrixDensity:4000,breakEvenMatrixPricePerTonne:(baselineTotal-w0.cost-hl.cost)/(w1.cost-w0.cost)*1000})
const rope=(density,breakingForce,massPerMeter,diameter)=>({density,strength:breakingForce/(massPerMeter/density),packing:(massPerMeter/density)/(Math.PI*diameter**2/4)})
// ABS fiber-rope guidance table 4.1 is explicitly indicative, not design data.
// https://ww2.eagle.org/content/dam/eagle/rules-and-guides/archives/offshore/90_fiberrope/fiber_rope_gn_e-feb14.pdf
// Steel rope: Bekaert Offshore Energy 2024, 50 mm, 11.1 kg/m, 2089.9 kN.
const candidates=[
 {name:'Carbon fibre',material:{density:p.tetherFiberDensityCarbonFiber.value,strength:p.tetherFiberTensileStrengthCarbonFiber.value*1e6,packing:1},price:p.tetherFiberCostCarbonFiber.value},
 {name:'DM20',material:DM20,price:p.launcherMooringDM20Price.value},
 {name:'Polyester',material:rope(1380,10e6,23,.175),price:null},
 {name:'Aramid',material:rope(1440,10e6,12,.120),price:null},
 {name:'Steel wire',material:rope(7930,2089.9e3,11.1,.050),price:p.launcherMassDriverRailMaterialCost.value}
]
const mooring=[]
for(const candidate of candidates){const l=lines(p,{material:candidate.material,price:candidate.price??1,name:candidate.name});mooring.push({name:candidate.name,mass:l.mass,pricePerKg:candidate.price,materialCost:candidate.price===null?null:l.cost,breakEvenPricePerKg:baselineLines.cost/l.mass,byRegion:Object.fromEntries(Object.entries(l.byRegion).map(([key,v])=>[key,{mass:v.mass,materialCost:candidate.price===null?null:v.cost,uncostedLength:v.uncostedLength}]))})}
const report={scope:'Raw wall and mooring materials only; same anchor layout, 2x strength factor, loaded tube ratio 0.95, empty tube mooring load',baseline:{wallCost:baselineWalls.cost,mooringCost:baselineLines.cost,totalWallAndMooringCost:baselineTotal},filler,mooring}
fs.writeFileSync('.scratch/submerged-material-comparison.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))
