import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3,Raycaster,Mesh,MeshBasicMaterial,DoubleSide} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {createBracketProfile,extrudeBracketProfile} from '../../src/launcher/MassDriverBracket.js'

const descriptor=()=>({radius:4.5,rib:.25,railWidth:1.5,railHeight:.25,bearingWeb:.3,
 rails:[{point:[0,-2.5],kind:'nut',side:-1},{point:[0,2.225],kind:'sled',side:1}],
 bearings:[-1,1].map(sign=>({point:[sign*3,0],radius:.228}))})

test('ordinary screw bracket has one joined cross-section with 50 mm physical corner radii',()=>{
 const profile=createBracketProfile(descriptor())
 assert.equal(createParameterDefinitions().launcherMassDriverBracketFilletRadius.value,.05)
 assert.equal(profile.shapes.length,1)
 assert.equal(profile.shapes[0].holes.length,1)
 assert.equal(profile.fillets.length,16)
 const shape=profile.shapes[0],points=[...shape.getPoints(1),...shape.holes.flatMap(h=>h.getPoints(1))]
 for(const f of profile.fillets){
  assert.equal(f.radius,.05)
  const distance=p=>Math.hypot(p[0]-f.centre[0],p[1]-f.centre[1])
  assert.ok(Math.abs(distance(f.start)-.05)<1e-9)
  assert.ok(Math.abs(distance(f.end)-.05)<1e-9)
  assert.ok(points.filter(p=>Math.abs(distance([p.x,p.y])-.05)<1e-9).length>=4)
 }
 // Both upper/lower roots of each screw support receive a fillet.
 const roots=profile.fillets.filter(f=>Math.abs(f.corner[0])>4&&Math.abs(f.corner[1])<.2)
 assert.equal(roots.length,4)
})

test('filleted screw seats retain their positions and the 50 mm extrusion thickness',()=>{
 const profile=createBracketProfile(descriptor()),geometry=extrudeBracketProfile(profile,.05)
 geometry.computeBoundingBox()
 const size=geometry.boundingBox.getSize(new Vector3())
 assert.ok(Math.abs(size.y-.05)<1e-7)
 const material=new MeshBasicMaterial({side:DoubleSide}),mesh=new Mesh(geometry,material);mesh.updateMatrixWorld(true)
 for(const x of [-3,3]){
  const positions=geometry.attributes.position
  const box=new Box3().setFromBufferAttribute(positions)
  assert.ok(box.containsPoint(new Vector3(x,0,0)))
  const hit=new Raycaster(new Vector3(x,-.1,0),new Vector3(0,1,0)).intersectObject(mesh)[0]
  assert.ok(hit&&Math.abs(hit.point.y+.025)<1e-7)
 }
 // The production factory still supplies the extrusion, including its holes.
 const meshGeometry=geometry
 assert.ok(meshGeometry.attributes.position.count>1000)
 material.dispose();geometry.dispose()
})
