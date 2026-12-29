import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {LineSuperCurve3} from '../../src/curves/SuperCurves.js'
import {SuperCurvePath} from '../../src/curves/SuperCurvePath.js'
import {createBracketProfile,extrudeBracketProfile} from '../../src/launcher/MassDriverBracket.js'
import {launcherBracketLayout,displayBracketDescriptor,bracketDisplayStations} from '../../src/launcher/bracketLayout.js'
import {massDriverBracketModel} from '../../src/launcher/MassDriverBracket.js'
import {forkPinch} from '../../src/launcher/forkTubeGeometry.js'

const base={filletRadius:0,radius:4.5,rib:.25,railWidth:1.5,railHeight:.25,bearingWeb:.3}
test('dual rail pedestals attach below the lower rail and above the upper rail',()=>{
  const profile=createBracketProfile({...base,rails:[{point:[0,-2],kind:'nut',side:-1},{point:[0,3],kind:'sled',side:1}]})
  const [lower,upper]=profile.mounts
  assert.equal(lower.face[1],-2.125);assert.equal(upper.face[1],3.125)
  assert.ok(lower.wall.every(p=>p[1]<lower.face[1]))
  assert.ok(upper.wall.every(p=>p[1]>upper.face[1]))
  assert.ok(profile.parts.at(-1).length>4,'pedestal retains its closed original outline')
  const geometry=extrudeBracketProfile(profile,.1),pos=geometry.attributes.position,index=geometry.index
  let volume=0
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  for(let i=0;i<(index?.count??pos.count);i+=3) {
    a.fromBufferAttribute(pos,index?index.getX(i):i);b.fromBufferAttribute(pos,index?index.getX(i+1):i+1);c.fromBufferAttribute(pos,index?index.getX(i+2):i+2)
    volume+=a.dot(b.cross(c))/6
  }
  assert.ok(Math.abs(Math.abs(volume)-profile.area*.1)<1e-6,'mass uses exactly the extruded material profile')
})

test('the Y rib remains finite as the capsule pinches and becomes two circular ribs',()=>{
  for(const separation of [0,3,6,8,8.9,9]) {
    const profile=createBracketProfile({...base,separation,pinch:forkPinch(4.5,separation),
      rails:[{point:[0,separation/2+3],kind:'sled',side:1,contour:1},
        {point:[0,-separation/2-2],kind:'nut',side:-1,contour:0}]})
    assert.ok(Number.isFinite(profile.area)&&profile.area>0)
    assert.equal(profile.mounts.length,2)
    assert.ok(profile.parts.every(p=>p.every(([x,z])=>Number.isFinite(x)&&Number.isFinite(z))))
    const geometry=extrudeBracketProfile(profile,.1)
    assert.ok(geometry.boundingSphere.radius>4)
  }
})

function fixture(separate) {
  const params=createParameterDefinitions();params.launcherArchitecture.value=separate?1:0
  const up=new Vector3(0,0,1)
  const line=(a,b)=>new LineSuperCurve3(new Vector3(0,a,0),new Vector3(0,b,0),up)
  const main=line(0,200)
  const makeNut=length=>({getLength:()=>length,getPointAt:u=>new Vector3(0,u*length,-Math.max(0,u*length-30)*.09),
    getTangentAt:u=>new Vector3(0,1,u*length>30?-.09:0).normalize(),
    getNormalAt:u=>new Vector3(0,u*length>30?.09:0,1).normalize(),
    toWorld:(x,y,z)=>new Vector3(x,y,z),profile:{atDistance:s=>({px:0,py:s,pz:-Math.max(0,s-30)*.09})}})
  const nut=makeNut(300),screw=new SuperCurvePath(),m2=line(-100,0)
  screw.add(m2);screw.add(separate?makeNut(180):line(0,180));screw.updateArcLengths()
  const fork={start:30,end:130,radius:4.5,rampRadius:3.8,
    at:s=>{
      const a=main.getPointAt(s/200),b=nut.getPointAt(s/300),separation=a.distanceTo(b)
      return {a,b,centre:a.clone().add(b).multiplyScalar(.5),split:a.clone().sub(b),separation,pinch:forkPinch(4.5,separation)}
    },tubeAt:()=>({radius:3.8})}
  return {params,launcher:{queueInfrastructure:{curve:line(-160,-150),physicalTubeLength:10},tubeFork:separate?fork:null,launchRampCurve:[nut,main],massDriver1Curve:line(-130,-100),
    feederRailCurve:line(-150,-130),polyCurveForrf0:screw,launcherMassDriver2Length:100,
    massDriverScrewSegments:56,adaptiveNutScrewRampEndDistance:180,adaptiveNutDetachDistance:30,
    launchSledBrakingCurve:line(200,400)}}
}

test('both architectures cover entry, screw sections, with the right mounts, excluding EET steel brackets',()=>{
  for(const separate of [false,true]) {
    const {params,launcher}=fixture(separate),layout=launcherBracketLayout(params,launcher)
    assert.ok(layout.stations.length>0)
    const profiles=region=>layout.stations.filter(s=>s.region===region).map(s=>layout.profiles.get(s.key).descriptor)
    assert.ok(profiles('massDriver').some(p=>p.bearings.length===2))
    assert.ok(profiles('massDriver').some(p=>p.bearings.length===0))
    assert.equal(profiles('eet').length,0)
    assert.equal(layout.regions.eet.mass,0)
    assert.ok(profiles('massDriver').every(p=>p.rails.length===(separate?2:1)))
    assert.ok(layout.stations.filter(s=>s.region==='massDriver').every(s=>!s.cachedFrame),
      'engineering layout must not eagerly place every bracket')
    assert.ok(profiles('eet').every(profile=>profile.radius===params.elevatedEvacuatedTubeInnerRadius.value))
    const summed=Object.values(layout.regions).reduce((n,r)=>n+r.mass,0)
    assert.equal(summed,layout.totals.mass)
    for(const kind of (separate?['sled','nut']:['shared'])) {
      const positions=layout.stations.filter(s=>layout.profiles.get(s.key).descriptor.rails.some(r=>r.kind===kind))
        .map(s=>s.coordinate).sort((a,b)=>a-b)
      for(let i=1;i<positions.length;i++)assert.ok(positions[i]-positions[i-1]>=layout.thickness-1e-7,
        `${kind} brackets overlap at a section boundary`)
    }
    if(separate) {
      const forks=layout.stations.filter(s=>s.phase==='fork').map(s=>layout.profiles.get(s.key).descriptor)
      assert.ok(forks.length>2&&forks.every(p=>p.rails.length===2))
      assert.ok(forks.some(p=>p.pinch>0)&&forks.at(-1).separation>8.9)
      assert.ok(profiles('recovery').some(p=>p.bearings.length===2))
      assert.ok(profiles('recovery').some(p=>p.bearings.length===0))
      assert.ok(profiles('recovery').every(p=>p.rails.length===1&&p.rails[0].kind==='nut'))
      const total=layout.totals.mass
      params.launcherVisualRadiusScale.value=50;params.launcherVisualLengthScale.value=50
      launcher.queueInfrastructure.curve=new LineSuperCurve3(new Vector3(0,-15000,0),new Vector3(0,-150,0),new Vector3(0,0,1))
      assert.equal(launcherBracketLayout(params,launcher).totals.mass,total)
      const entry=layout.profiles.values().next().value
      const display=displayBracketDescriptor(entry.descriptor,params)
      assert.notEqual(display.radius,entry.descriptor.radius)
    }
  }
})

test('exaggerated bracket display preserves section endpoints without changing physical inventory',()=>{
  const stations=['ramp','eet','recovery'].flatMap(region=>Array.from({length:101},(_,i)=>({region,phase:'railOnly',i})))
  assert.equal(bracketDisplayStations(stations,1),stations)
  const shown=bracketDisplayStations(stations,50)
  assert.equal(shown.length,9)
  for(const region of ['ramp','eet','recovery'])assert.deepEqual(shown.filter(s=>s.region===region).map(s=>s.i),[0,50,100])
  assert.equal(stations.length,303)
})


test('ordinary brackets keep screw seats and lower rail fixed when the upper support is added',()=>{
  const params=createParameterDefinitions();params.launcherMassDriverBracketFilletRadius.value=0
  const p=k=>params[k].value
  const lower={point:[0,p('launchRailUpwardsOffset')],kind:'nut',side:-1}
  const desc={filletRadius:0,original:true,radius:p('launcherMassDriverTubeInnerRadius'),rib:p('launcherMassDriverBracketRibWidth'),
    railWidth:p('launcherMassDriverRailWidth'),railHeight:p('launcherMassDriverRailHeight'),
    bearingWeb:p('launcherMassDriverBracketHeight'),rails:[lower],
    bearings:[-1,1].map(sign=>({point:[sign*p('launcherMassDriverScrewSidewaysOffset'),p('launcherMassDriverScrewUpwardsOffset')],radius:p('launcherMassDriverScrewShaftOuterRadius')}))}
  const single=createBracketProfile(desc)
  const dual=createBracketProfile({...desc,rails:[lower,{point:[0,1.2],kind:'sled',side:1}]})
  assert.equal(single.shapes.length,1)
  assert.equal(dual.shapes.length,1)
  assert.equal(single.shapes[0].holes.length,1)
  assert.deepEqual(dual.parts[0],single.parts[0],'upper support must not change the tube-wall contour')
  assert.deepEqual(dual.mounts[0],single.mounts[0],'lower rail attachment must not move')
  const lowerPoints=profile=>profile.shapes[0].holes[0].getPoints(1).filter(v=>v.y<0)
  assert.deepEqual(lowerPoints(dual),lowerPoints(single),'existing lower contour must not move')
  for(const bearing of desc.bearings) {
    const points=dual.shapes[0].holes[0].getPoints(1).filter(v=>Math.abs(Math.hypot(v.x-bearing.point[0],v.y-bearing.point[1])-bearing.radius)<1e-8)
    assert.equal(points.length,17,'preserve the original 16-segment screw-seat arc')
  }
  assert.ok(dual.area>single.area)
  const geometry=extrudeBracketProfile(dual,.1)
  assert.ok(Array.from(geometry.attributes.position.array).every(Number.isFinite))
  geometry.dispose()
  for(const rail of desc.rails)rail.anchor=[0,0]
  params.launcherVisualRadiusScale={value:50}
  const scaled=createBracketProfile(displayBracketDescriptor(desc,params))
  const exaggerated=extrudeBracketProfile(scaled,.1)
  assert.ok(Array.from(exaggerated.attributes.position.array).every(Number.isFinite),'bearing clearance must scale with its original web')
  exaggerated.dispose()
  const railOnly=createBracketProfile({...desc,bearings:[]})
  assert.equal(railOnly.shapes[0].holes.length,1,'preserve the original tube-wall rib opening')
})


test('createShape accepts the two tube centres at a split fork',()=>{
  const model=new massDriverBracketModel(createParameterDefinitions())
  const section={...base,centres:[[0,-5],[0,5]],rails:[],bearings:[]}
  const profile=model.createShape(null,16,section)
  assert.equal(profile.separation,10)
  assert.deepEqual(profile.centres,section.centres)
  assert.ok(Math.abs(Math.max(...profile.parts.flat().map(p=>p[1]))-9.5)<1e-8)
  assert.ok(Math.abs(Math.min(...profile.parts.flat().map(p=>p[1]))+9.5)<1e-8)
  const geometry=model.createGeometry(profile,.1)
  assert.ok(Array.from(geometry.attributes.position.array).every(Number.isFinite))
  geometry.dispose();model.massDriverBracketMaterial.dispose()
})


test('fork entrance uses the regular bracket pitch without an extra boundary bracket',()=>{
  const {params,launcher}=fixture(true),layout=launcherBracketLayout(params,launcher)
  const nearby=layout.stations.filter(s=>s.phase==='fork'||(s.phase==='drive'&&s.region==='ramp'))
    .map(s=>s.coordinate).sort((a,b)=>a-b)
  const pitch=launcher.polyCurveForrf0.getLength()/launcher.massDriverScrewSegments
  for(let i=1;i<nearby.length;i++)assert.ok(nearby[i]-nearby[i-1]>=pitch*.99)
})
