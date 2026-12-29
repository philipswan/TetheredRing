import test from 'node:test'
import assert from 'node:assert/strict'
import {Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three'
import {underwaterTunnelTransition,createTunnelPortalGeometry,portalMooringDistance,fitTunnelPortalLength} from '../../src/launcher/TunnelPortals.js'
const route={samples:[10,0,-10,0,10].map((bottomClearanceMeters,i)=>({distanceMeters:i*100,bottomClearanceMeters,alt:-30,terrainElevationMeters:-35+10*i,outerRadiusMeters:5,positionMeters:[i*100,0,0]}))}
test('portals select underwater entry and recovery exit, respecting section limits',()=>{
 assert.equal(underwaterTunnelTransition(route).distance,100)
 assert.equal(underwaterTunnelTransition(route,{exit:true}).distance,300)
 assert.equal(underwaterTunnelTransition(route,{from:150}),null)
 const dry={samples:route.samples.map(s=>({...s,terrainElevationMeters:10}))}
 assert.equal(underwaterTunnelTransition(dry),null)
})
test('20 by 40 by 100 metre concrete portal has an open tube passage',()=>{
 const geometry=createTunnelPortalGeometry(5,{tubeOuterRadius:4.75});geometry.computeBoundingBox()
 assert.deepEqual(geometry.boundingBox.getSize(new Vector3()).toArray(),[20,40,100])
 assert.equal(geometry.boundingBox.max.y-4.75,1)
 assert.ok(Array.from(geometry.attributes.position.array).every(Number.isFinite))
 const material=new MeshBasicMaterial(),mesh=new Mesh(geometry,material);mesh.updateMatrixWorld(true)
 assert.equal(new Raycaster(new Vector3(0,0,-1),new Vector3(0,0,1)).intersectObject(mesh).length,0)
 assert.ok(new Raycaster(new Vector3(8,0,-1),new Vector3(0,0,1)).intersectObject(mesh).length>0)
 geometry.dispose();material.dispose()
})

test('portal fronts use the final unforked entrance station and first unforked exit station',()=>{
 const plan={stations:[{attachments:[{distance:100}]},{attachments:[{distance:200},{distance:220}]},{attachments:[{distance:300}]},{attachments:[{distance:500}]}]}
 assert.equal(portalMooringDistance(plan,400),300)
 assert.equal(portalMooringDistance(plan,400,true),500)
})
test('the front remains fixed while the rear extends only enough to become buried',async()=>{
 assert.deepEqual(await fitTunnelPortalLength(async length=>length-80),{length:100,cover:20,buried:true})
 const fit=await fitTunnelPortalLength(async length=>length-137)
 assert.ok(fit.length>=137&&fit.length<=138&&fit.cover>=0&&fit.buried)
})
