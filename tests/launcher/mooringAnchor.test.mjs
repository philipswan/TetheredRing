import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {mooringAnchor,MOORING_ANCHOR_LENGTH,MOORING_ANCHOR_SIDES,MOORING_ANCHOR_DIAMETER_SCALE} from '../../src/launcher/mooringAnchor.js'
test('hexagonal anchors have equal length, proportional volume and 80 percent burial',()=>{
 const base=new Vector3(0,0,6371000),factor=MOORING_ANCHOR_SIDES*Math.sin(2*Math.PI/MOORING_ANCHOR_SIDES)/2
 assert.equal(MOORING_ANCHOR_SIDES,6);assert.equal(MOORING_ANCHOR_DIAMETER_SCALE,.25)
 for(const count of [1,2,4,8,16])for(const depth of [10,100,1000]){
  const a=mooringAnchor(base,new Vector3(100,0,base.z+depth),count)
  assert.equal(a.height,MOORING_ANCHOR_LENGTH);assert.equal(a.height,40)
  const previousRadius=Math.sqrt(2000*count/(factor*20))
  assert.ok(Math.abs(a.radius-previousRadius/2)<1e-10)
  assert.ok(Math.abs(factor*a.radius**2*a.height-1000*count)<1e-8)
  assert.equal(a.buriedLength,.8*a.height);assert.equal(a.exposedHeight,.2*a.height)
  assert.ok(a.bottom.distanceTo(base.clone().addScaledVector(a.up,-.8*a.height))<1e-8)
  assert.ok(a.position.distanceTo(base.clone().addScaledVector(a.up,.2*a.height))<1e-8)
 }
})
test('an anchor head without clearance is omitted rather than flattened',()=>{
 const base=new Vector3(0,0,6371000)
 assert.equal(mooringAnchor(base,new Vector3(0,0,base.z+2),4),null)
 assert.equal(mooringAnchor(base,base.clone(),1),null)
})
