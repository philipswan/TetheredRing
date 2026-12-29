import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,OrthographicCamera} from 'three'
import {closestCurveDistance,engineeringCurves,engineeringRoutes,fitEngineeringDepthRange} from '../../src/camera/curveEngineeringCamera.js'
test('engineering Go To projects onto its selected curve and clamps to endpoints',()=>{
 const curve={getLength:()=>1000,getPointAt:u=>new Vector3(u*1000,20,30)}
 for(const [point,expected] of [[new Vector3(250,80,-30),250],[new Vector3(-30,20,30),0],[new Vector3(2000,20,30),1000]])assert.ok(Math.abs(closestCurveDistance(curve,point)-expected)<.001)
 assert.deepEqual(Object.keys(engineeringCurves({massDriver2Curve:curve})),['Acceleration screws'])
})

test('continuous engineering routes use the production curves and include both downstream endpoints',()=>{
 const line=(start,length)=>({getLength:()=>length,getPointAt:u=>new Vector3(start+u*length,0,0),getTangentAt:()=>new Vector3(1,0,0),getNormalAt:()=>new Vector3(0,1,0)})
 const first=line(0,100),ramp=line(100,20),eet=line(120,80),recovery=line(100,150)
 const routes=engineeringRoutes({massDriver2Curve:first,launchRampCurve:[recovery,ramp],evacuatedTubeCurve:eet})
 assert.equal(routes['Launch path to EET'].getLength(),200)
 assert.equal(routes['Nut recovery path'].getLength(),250)
 assert.equal(routes['Launch path to EET'].superCurves[0],first)
 assert.equal(routes['Launch path to EET'].getPointAt(1).x,200)
 assert.equal(routes['Nut recovery path'].getPointAt(1).x,250)
 assert.equal(routes['Launch path to EET'].segmentAtDistance(130).distance,10)
})

test('inspection depth distinguishes nearby surfaces at planetary coordinates',()=>{
 const focus=new Vector3(6371000,0,0),camera=new OrthographicCamera(-10,10,10,-10,1,1e8)
 camera.position.copy(focus).add(new Vector3(300,0,0));camera.lookAt(focus);camera.updateMatrixWorld()
 const front=focus.clone().add(new Vector3(.01,0,0))
 const depth24=point=>Math.round((point.clone().project(camera).z+1)/2*(2**24-1))
 assert.equal(depth24(front),depth24(focus),'reproduce the inherited planet-sized depth range')
 for(const distance of [300,30000])for(const radius of [500,5000]) {
  camera.position.copy(focus).add(new Vector3(distance,0,0));camera.lookAt(focus)
  fitEngineeringDepthRange(camera,focus,radius)
  assert.ok(camera.far-camera.near<=2*radius)
  assert.ok(depth24(front)<depth24(focus),'a front surface must remain in front')
  const farEdge=focus.clone().add(new Vector3(-radius*.99,0,0))
  assert.ok(farEdge.project(camera).z<1,'keep the requested inspection extent')
 }
})
