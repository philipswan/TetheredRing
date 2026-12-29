import test from 'node:test'
import assert from 'node:assert/strict'
import {aboveGradeTruss} from '../../src/launcher/aboveGradeTruss.js'
import {sectionEngineeringRows} from '../../src/launcher/sectionEngineeringOutput.js'
import {terrainProfilesCSV} from '../../src/launcher/launcherTerrainAnalysis.js'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)))
test('truss material mass comes from the rendered member inventory and grows with height and load',()=>{
 const input={height:20,loadPerMeter:10000,spacing:50,width:9}
 const t=aboveGradeTruss(input)
 const length=t.members.reduce((n,m)=>n+Math.hypot(...m.to.map((v,i)=>v-m.from[i])),0)
 near(t.mass,length*t.area*7930)
 assert.ok(aboveGradeTruss({...input,height:40}).mass>t.mass)
 assert.ok(aboveGradeTruss({...input,loadPerMeter:20000}).mass>t.mass)
 assert.ok(t.members.some(m=>m.from[1]!==m.to[1]&&m.from[0]!==m.to[0]))
})
test('section output starts with each physical length and omits zero diagnostics',()=>{
 const rows=sectionEngineeringRows({construction:{ramp:{underwaterLength:30,tunnelLength:20,aboveGradeLength:10,supportMass:100,supportCost:200,tunnelCost:300,unknownLength:0}},
  moorings:{ramp:{mass:5,cost:10,maxUpliftPerMeter:12,unknownLength:0,unusableLength:0}},concrete:{ramp:{mass:40,cost:50}}})
 assert.equal(rows[0].label,'Submerged Ramp Section Length')
 assert.ok(rows.every(r=>!/(Piers|Unknown|Diameter|Forked)/.test(r.label)))
 assert.equal(rows.find(r=>r.label.startsWith('Underground')).label,'Underground Ramp Section Length')
 assert.equal(rows.find(r=>r.label.startsWith('Above Grade')).label,'Above Grade Ramp Section Length')
})
test('terrain CSV contains both local cost columns and preserves blanks beyond each path',()=>{
 const sample=(d,c)=>({groundDistanceMeters:d,tubeElevationMeters:10,terrainElevationMeters:0,sectionCostPerMeter:c})
 const rows=terrainProfilesCSV({routes:[{name:'vehicle',samples:[sample(0,100),sample(100,200)]},{name:'adaptive-nut',samples:[sample(0,300),sample(200,500)]}]}).split('\n').map(r=>r.split(','))
 assert.equal(rows.length,1025);assert.equal(rows[0].length,6)
 assert.deepEqual(rows[1].slice(4),['100.000','300.000'])
 assert.deepEqual(rows.at(-1).slice(4),['','500.000'])
})

test('trestle legs taper from broad foundations to the deck and mass follows their real lengths',()=>{
 const t=aboveGradeTruss({height:60,loadPerMeter:10000,spacing:50,width:10})
 const legs=t.members.slice(0,4)
 assert.ok(t.baseWidth>t.topWidth)
 for(const m of legs){assert.equal(m.from[1],0);assert.equal(m.to[1],60);assert.ok(Math.abs(m.from[0])>Math.abs(m.to[0]));assert.ok(Math.abs(m.from[2])>Math.abs(m.to[2]))}
 const length=t.members.reduce((sum,m)=>sum+Math.hypot(...m.to.map((v,i)=>v-m.from[i])),0)
 near(t.mass,length*t.area*7930)
})

test('narrowing the visible top retains the previous footprint, member section and bay count',()=>{
 const input={height:600,width:90,spacing:200,loadPerMeter:100000}
 const previous=aboveGradeTruss(input),narrow=aboveGradeTruss({...input,topWidth:9})
 assert.equal(narrow.baseWidth,previous.baseWidth);assert.equal(narrow.diameter,previous.diameter)
 assert.equal(narrow.bays,previous.bays);assert.equal(narrow.members.length,previous.members.length)
 assert.equal(narrow.topWidth,9)
})
