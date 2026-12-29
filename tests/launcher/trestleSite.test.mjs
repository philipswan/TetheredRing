import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {geodeticToECEF,ecefToGeodetic} from '../../src/physics/geodesy.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {trestleSite} from '../../src/launcher/trestleSite.js'
import {aboveGradeTruss} from '../../src/launcher/aboveGradeTruss.js'
const ellipsoid={a:6378137,f:1/298.257223563},params=createParameterDefinitions()
const ground=(lat,lon)=>({heightMeters:10+20*lat+30*lon})
const p=geodeticToECEF(0,0,200,ellipsoid)
const at={position:[p.x,p.y,p.z],forward:[1,0,.25],altitude:200,outerRadius:5,terrain:10,exactFrame:true}
test('caps follow the tube while tower centreline stays vertical and top width matches its diameter',()=>{
 const site=trestleSite(at,params,ellipsoid,ground),t=aboveGradeTruss({height:site.height,width:site.width,minimumBaseWidth:site.baseWidth,deckSlope:site.deckSlope,spacing:100,loadPerMeter:10000})
 assert.equal(t.topWidth,10)
 const world=p=>site.right.clone().multiplyScalar(p[0]).addScaledVector(site.up,p[1]).addScaledVector(site.forward,p[2])
 const cap=t.members[t.towerMemberCount],direction=world(cap.to).sub(world(cap.from)).normalize(),axis=new Vector3(...at.forward).normalize()
 assert.ok(direction.angleTo(axis)<1e-7)
 const centre=t.members.slice(0,4).reduce((v,m)=>v.add(world(m.to).sub(world(m.from))),new Vector3()).divideScalar(4).normalize()
 assert.ok(centre.angleTo(site.up)<1e-7)
 // Bay attachment points remain on the straight, tapered legs.
 const leg=t.members[0],delta=world(leg.to).sub(world(leg.from))
 const tier=t.members[8].from,offset=world(tier).sub(world(leg.from))
 assert.ok(offset.clone().cross(delta).length()<1e-6)
})
test('four cylindrical foundations reach below local grade and hold all steel feet above it',()=>{
 const site=trestleSite(at,params,ellipsoid,ground)
 assert.equal(site.foundations.length,4);assert.ok(site.terrainKnown)
 for(const f of site.foundations){
  const bottom=ecefToGeodetic(f.bottom.x,f.bottom.y,f.bottom.z,ellipsoid),top=ecefToGeodetic(f.top.x,f.top.y,f.top.z,ellipsoid)
  assert.ok(Math.abs(bottom.alt-(f.terrain-32))<1e-5)
  assert.ok(top.alt>ground(top.lat,top.lon).heightMeters+1)
  assert.ok(Math.abs(f.top.clone().sub(site.origin).dot(site.up)-f.steelFootOffset)<1e-6)
 }
 params.visualExaggerationX.value=100
 const exaggerated=trestleSite(at,params,ellipsoid,ground)
 assert.equal(exaggerated.height,site.height);assert.equal(exaggerated.width,site.width)
})

test('uneven grade uses vertical foot extensions below a level bracing ring',()=>{
 const t=aboveGradeTruss({height:40,width:10,spacing:50,loadPerMeter:10000,deckSlope:.2,footOffsets:[-10,0,-4,-2]})
 const extensions=t.members.slice(t.towerMemberCount-3,t.towerMemberCount)
 assert.equal(extensions.length,3)
 for(const m of extensions){assert.equal(m.to[1],0);assert.ok(m.from[1]<0);assert.equal(m.from[0],m.to[0]);assert.equal(m.from[2],m.to[2])}
})

test('each steel foot lands on its own cylindrical foundation head',()=>{
 const site=trestleSite(at,params,ellipsoid,ground)
 const t=aboveGradeTruss({height:site.height,width:site.width,foundationWidth:site.baseWidth,deckSlope:site.deckSlope,footOffsets:site.footOffsets,spacing:100,loadPerMeter:10000})
 for(let i=0;i<4;i++){
  const p=t.members[i].from
  const foot=site.origin.clone().addScaledVector(site.right,p[0]).addScaledVector(site.forward,p[2]).addScaledVector(site.up,site.footOffsets[i])
  assert.ok(foot.distanceTo(site.foundations[i].top)<1e-6)
 }
})
