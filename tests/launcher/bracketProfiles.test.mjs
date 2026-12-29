import test from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,MeshBasicMaterial,DoubleSide,Raycaster,Vector3} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {createBracketProfile,extrudeBracketProfile,massDriverBracketModel} from '../../src/launcher/MassDriverBracket.js'
import {displayBracketDescriptor} from '../../src/launcher/bracketLayout.js'
import {forkPinch} from '../../src/launcher/forkTubeGeometry.js'

const base={radius:4.5,rib:.25,railWidth:1.5,railHeight:.25,bearingWeb:.3,filletRadius:0}
const lower={point:[0,-2.5],side:-1,kind:'nut'},upper={point:[0,2.225],side:1,kind:'sled'}
const bearings=[-1,1].map(sign=>({point:[sign*3,0],radius:.228}))
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`)

function checkSolid(profile,thickness=.05) {
  const geometry=extrudeBracketProfile(profile,thickness),positions=geometry.attributes.position
  assert.ok(positions.array.every(Number.isFinite))
  // A closed constant-thickness solid must agree with its net material area.
  let volume=0
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  const edges=new Map(),key=p=>p.toArray().map(v=>Math.round(v*1e6)).join(',')
  for(let i=0;i<positions.count;i+=3) {
    a.fromBufferAttribute(positions,i);b.fromBufferAttribute(positions,i+1);c.fromBufferAttribute(positions,i+2)
    volume+=a.dot(b.clone().cross(c))/6
    // ExtrudeGeometry emits degenerate triangles at closed-path duplicate vertices.
    if(b.clone().sub(a).cross(c.clone().sub(a)).length()<1e-12)continue
    const vertices=[key(a),key(b),key(c)]
    for(let j=0;j<3;j++) {
      const from=vertices[j],to=vertices[(j+1)%3],edge=[from,to].sort().join('|')
      edges.set(edge,(edges.get(edge)??0)+(from<to?1:-1))
    }
  }
  near(Math.abs(volume),profile.area*thickness,Math.max(2e-6,profile.area*thickness*1e-6))
  assert.ok([...edges.values()].every(balance=>balance===0),'solid must have no unpaired or reversed boundary edges')
  geometry.computeBoundingBox()
  near(geometry.boundingBox.max.y-geometry.boundingBox.min.y,thickness)
  geometry.dispose()
}

test('one explicit centre and default parameters use the same profile contract',()=>{
  const params=createParameterDefinitions(),model=new massDriverBracketModel(params)
  const explicit=model.createShape(null,16,{...model.shape,centres:[[0,0]]})
  near(explicit.area,model.shape.area)
  assert.equal(explicit.shapes.length,1)
  assert.equal(explicit.shapes[0].holes.length,1)
  const specs={};model.genSpecs(params,specs)
  near(specs.massDriverBracketArea.value,explicit.area)
  const mesh=model.createModel(20,explicit),geometry=model.createGeometry(explicit)
  geometry.computeBoundingBox();mesh.geometry.computeBoundingBox()
  near(mesh.geometry.boundingBox.min.y,geometry.boundingBox.min.y-10)
  near(mesh.geometry.boundingBox.min.z,geometry.boundingBox.min.z-explicit.placementOffset)
  mesh.geometry.dispose();geometry.dispose();model.massDriverBracketMaterial.dispose()
})

test('all ordinary families are continuous with and without fillets',()=>{
  for(const rails of [[lower],[upper],[lower,upper]])for(const screws of [[],bearings])for(const filletRadius of [0,.05]) {
    const profile=createBracketProfile({...base,rails,bearings:screws,filletRadius})
    assert.equal(profile.shapes.length,1)
    assert.equal(profile.shapes[0].holes.length,1)
    checkSolid(profile)
  }
})

test('fork profiles remain closed through opening and wall separation, including oblique supports',()=>{
  for(const separation of [0,.01,3,6,8.49,8.5,8.51,8.99,9,9.01])for(const screws of [false,true]) {
    const profile=createBracketProfile({...base,separation,pinch:forkPinch(base.radius,separation),
      rails:[{...lower,point:[0,lower.point[1]-separation/2],normal:[.025,1.002],right:[1,.02]},
        {...upper,point:[0,upper.point[1]+separation/2],normal:[-.025,1.002],right:[1,-.02]}],
      bearings:screws?bearings.map(b=>({...b,point:[b.point[0],-separation/2],normal:[.025,1.002],right:[1,.02]})):[]})
    assert.equal(profile.shapes.length,separation>=9?2:1)
    assert.equal(profile.shapes.reduce((n,s)=>n+s.holes.length,0),separation>=8.5?2:1)
    checkSolid(profile)
  }
})

test('rail faces follow projected fork axes and leave the rail envelope clear',()=>{
  const normal=[.3,1.05],right=[1,.2],rail={...upper,normal,right}
  const profile=createBracketProfile({...base,rails:[rail]})
  const points=profile.shapes[0].holes[0].getPoints(1),face=profile.mounts[0].face
  near(face[0],upper.point[0]+normal[0]*base.railHeight/2)
  near(face[1],upper.point[1]+normal[1]*base.railHeight/2)
  for(const sign of [-1,1]) {
    const expected=face.map((v,i)=>v+sign*right[i]*base.railWidth/4)
    assert.ok(points.some(p=>Math.hypot(p.x-expected[0],p.y-expected[1])<1e-8))
  }
  const geometry=extrudeBracketProfile(profile,.05),material=new MeshBasicMaterial({side:DoubleSide})
  const mesh=new Mesh(geometry,material);mesh.updateMatrixWorld(true)
  const hit=point=>new Raycaster(new Vector3(point[0],-.1,point[1]),new Vector3(0,1,0)).intersectObject(mesh).length>0
  assert.equal(hit(rail.point),false,'bracket must not enter the rail centre')
  assert.equal(hit(face.map((v,i)=>v+normal[i]*.1)),true,'bracket must support the rail face')
  material.dispose();geometry.dispose()
})

test('transverse exaggeration scales material area, but leaves physical profile and thickness unchanged',()=>{
  const descriptor={...base,rails:[lower,upper],bearings,filletRadius:.05}
  const original=createBracketProfile(descriptor)
  for(const scale of [10,50]) {
    const profile=createBracketProfile({...descriptor,radius:base.radius*scale,rib:base.rib*scale,
      railWidth:base.railWidth*scale,railHeight:base.railHeight*scale,bearingWeb:base.bearingWeb*scale,filletRadius:.05*scale,
      rails:descriptor.rails.map(r=>({...r,point:r.point.map(v=>v*scale)})),
      bearings:bearings.map(b=>({...b,point:b.point.map(v=>v*scale),radius:b.radius*scale}))})
    near(profile.area/scale**2,original.area)
    checkSolid(profile)
  }
  near(createBracketProfile(descriptor).area,original.area)
})

test('exaggerated fork screw seats scale about the nut branch rather than the sled branch',()=>{
  const separation=400
  const desc={...base,separation,pinch:forkPinch(base.radius*50,separation),centres:[[0,-200],[0,200]],
    rails:[{...upper,point:[0,202.225],anchor:[0,200],contour:1},
      {...lower,point:[0,-202.5],anchor:[0,-200],contour:0}],
    bearings:bearings.map(b=>({...b,point:[b.point[0],-200],contour:0}))}
  const displayed=displayBracketDescriptor(desc,{launcherVisualRadiusScale:{value:50}})
  for(const b of displayed.bearings)near(b.point[1],-200)
  near(displayed.bearings[0].point[0],-150)
  checkSolid(createBracketProfile(displayed))
})
