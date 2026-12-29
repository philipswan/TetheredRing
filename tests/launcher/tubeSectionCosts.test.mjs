import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {applyTubeSectionCosts} from '../../src/launcher/tubeSectionCosts.js'
import {reinforcedConcreteSection} from '../../src/launcher/submergedTubeWall.js'
import {tunnelingCostPerMeter} from '../../src/utils/tram.js'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8*Math.max(1,Math.abs(b)),`${a} != ${b}`)
test('local CSV costs allocate the actual marine, tunnel, truss and EET components',()=>{
 const p=createParameterDefinitions(),radius=4.5,baseOuterRadius=4.512
 const sample=(distanceMeters,alt,ground,section='ramp')=>({distanceMeters,alt,terrainElevationMeters:ground,bottomClearanceMeters:alt-ground-baseOuterRadius,radiusMeters:radius,baseOuterRadiusMeters:baseOuterRadius,section})
 const samples=[sample(0,-100,-1000),sample(1000,0,10),sample(2000,20,0),sample(3000,200,0,'eet')]
 const model={forkEnd:Infinity,nominalRadius:radius,rampRadius:radius,hasOcean:true,eet:333,ramp:{hardware:100,installedMass:8000},moorings:{ramp:{price:22,stations:[{start:0,end:1000,fans:[{mass:2}]}]}},construction:{ramp:{trusses:[{distance:2000,span:1000,cost:100}]}}}
 const accelerationRoute={samples:[sample(5000,20,0,'massDriver')]}
 model.massDriver={hardware:200,installedMass:8000}
 applyTubeSectionCosts({accelerationRoute,routes:[{name:'vehicle',samples}]},p,model)
 const shell=Math.PI*((radius+.01)**2-radius**2)*7930+Math.PI*(baseOuterRadius**2-(radius+.01)**2)*2400*p.launcherMassDriverTubeMaterial1Cost.value
 const air=p.evacuatedTubeInteriorPressure.value/(287.05*p.evacuatedTubeInteriorTemperature.value)*Math.PI*radius**2
 const wall=reinforcedConcreteSection(p,{radius,baseOuterRadius,altitude:-100,installedMassPerMeter:8000+air,sectionName:'ramp'})
 near(accelerationRoute.samples[0].sectionCostPerMeter,200+shell)
 near(samples[0].sectionCostPerMeter,100+shell+wall.costPerMeter+44/1000)
 near(samples[1].sectionCostPerMeter,100+shell+tunnelingCostPerMeter(radius+1))
 near(samples[2].sectionCostPerMeter,100+shell+.1)
 assert.equal(samples[3].sectionCostPerMeter,333)
})
