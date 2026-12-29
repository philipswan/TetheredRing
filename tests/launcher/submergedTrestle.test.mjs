import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {terrainConstructionEstimate} from '../../src/launcher/terrainConstructionCosts.js'
import {sectionEngineeringRows} from '../../src/launcher/sectionEngineeringOutput.js'
const route={samples:[0,100].map(distanceMeters=>({distanceMeters,alt:-10,terrainElevationMeters:-40,bottomClearanceMeters:25,radiusMeters:5,outerRadiusMeters:5,sharedTrain:true}))}
test('submerged ramp trestles use peak downward train load and five times steel material cost',()=>{
 const params=createParameterDefinitions(),options={massPerMeter:1000,radius:5,tunnelRate:0,params,sectionName:'ramp',rampMotion:{atDistance:s=>({upward:s*10})}}
 const result=terrainConstructionEstimate(route,options)
 assert.ok(result.trusses.length>0)
 assert.equal(result.supportMass,result.submergedSupportMass)
 assert.equal(result.supportCost,result.submergedSupportCost)
 for(const t of result.trusses){assert.equal(t.constructionFactor,5);assert.equal(t.cost,t.mass*params.launcherMassDriverRailMaterialCost.value*5);assert.ok(t.members.some(m=>m.from[2]!==m.to[2]&&m.from[1]!==m.to[1]))}
 const rows=sectionEngineeringRows({construction:{ramp:result},moorings:{},concrete:{}})
 assert.ok(rows.some(r=>r.label==='Submerged Ramp Section Steel Trestle Cost'))
 params.visualExaggerationX.value=100;params.launcherVisualRadiusScale={value:100};params.launcherVisualLengthScale={value:100}
 assert.deepEqual(terrainConstructionEstimate(route,options),result)
 const upliftOnly=terrainConstructionEstimate(route,{...options,rampMotion:{atDistance:()=>({upward:1})}})
 assert.equal(upliftOnly.supportMass,0)
})
