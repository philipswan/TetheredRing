import test from 'node:test'
import assert from 'node:assert/strict'
import {anchorCost} from '../../src/launcher/anchorCost.js'
const input={depth:1000,angle:Math.PI/4,tension:1e6,engineeringFactor:2,concreteDensity:2400,concretePrice:.022425547}
test('gravity anchor resists simultaneous uplift and sliding with submerged weight',()=>{
 const a=anchorCost({...input,type:'gravity anchor',frictionCoefficient:.5})
 const weight=a.volume*(2400-1025)*9.81
 assert.ok(Math.abs((weight-a.verticalLoad)*.5-a.horizontalLoad)<1e-6)
 assert.equal(a.cost,a.mass*input.concretePrice)
 assert.equal(anchorCost({...input,type:'gravity anchor',frictionCoefficient:.5,engineeringFactor:4}).cost,2*a.cost)
})
test('concrete screw requires explicit soil resistance and meets both screening loads',()=>{
 assert.throws(()=>anchorCost({...input,type:'concrete screw'}),/requires seabed/)
 const a=anchorCost({...input,type:'concrete screw',pulloutResistance:100000,lateralBearingResistance:100000})
 assert.ok(Math.PI*a.diameter**2/4*100000+a.volume*(2400-1025)*9.81>=a.verticalLoad-1e-6)
 assert.ok(a.diameter*32*100000>=a.horizontalLoad-1e-6)
})
test('depth changes only explicitly specified installation cost',()=>{
 const a=anchorCost({...input,type:'gravity anchor',frictionCoefficient:.5})
 const b=anchorCost({...input,type:'gravity anchor',frictionCoefficient:.5,depth:2000,installationCostPerDepth:10})
 assert.equal(b.materialCost,a.materialCost)
 assert.ok(Math.abs(b.cost-a.cost-20000)<1e-8)
})

test('SEPLA sizes keyed bearing area and costs actual steel plate and connection volumes',()=>{
 const inputs={...input,type:'SEPLA',steelDensity:7930,steelPrice:1,steelYieldStrength:250e6}
 const a=anchorCost(inputs)
 assert.ok(Math.abs(a.area*a.bearingPressure-input.tension*input.engineeringFactor)<1e-6)
 assert.equal(a.volume,a.plateVolume+a.connectionVolume)
 assert.equal(a.mass,a.volume*7930)
 assert.equal(a.cost,a.mass)
 assert.equal(a.requiredEmbedment,4.5*a.width)
 const rotated=anchorCost({...inputs,angle:0})
 assert.equal(rotated.mass,a.mass,'keying aligns the plate with the resultant')
 const larger=anchorCost({...inputs,tension:2*input.tension})
 assert.equal(larger.area,2*a.area)
 assert.ok(Math.abs(larger.mass/a.mass-2**1.5)<1e-12)
 const corroding=anchorCost({...inputs,seplaCorrosionAllowance:.006})
 assert.ok(Math.abs(corroding.mass-a.mass-a.area*.006*7930)<1e-6)
 assert.equal(anchorCost({...inputs,tension:0}).cost,0)
})
