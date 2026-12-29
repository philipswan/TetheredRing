import test from 'node:test'
import assert from 'node:assert/strict'
import {poweredSledReturnProfile} from '../../src/launcher/poweredSledReturn.js'
import {launchSledFrontalArea} from '../../src/launcher/LaunchSledGeometry.js'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'

const options={startDistance:20000,rampTopDistance:10000,rampStartDistance:0,
  radiusAt:()=>6371000,mu:0,motorAcceleration:1,brakeAcceleration:10,dragFactor:0}
const near=(a,b,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`)

test('return begins immediately from rest with ten m/s2 of motor acceleration plus gravity',()=>{
  const radius=6371000,mu=3.986004418e14,slope=0.1
  const p=poweredSledReturnProfile({...options,motorAcceleration:10,mu,
    radiusAt:s=>radius+s*slope})
  const gravity=mu/(radius+options.startDistance*slope)**2*slope
  near(p.speedAt(0),0)
  for(const t of [0.001,0.01,0.1]) {
    near(p.speedAt(t)/t,10+gravity,0.0001)
    near((options.startDistance-p.distanceAt(t))*2/t**2,10+gravity,0.01)
  }
})

test('battery motor accelerates to cutoff, coasts, then uses the EET brake at the ramp top',()=>{
  const p=poweredSledReturnProfile(options)
  near(p.accelerationDuration,100);near(p.freeCoastDuration,50)
  near(p.brakingEntrySpeed,100);near(p.brakingDuration,10)
  near(p.brakingDistance,500);near(p.endDistance,9500)
  near(p.distanceAt(p.coastDuration),10000)
  near(p.speedAt(50),50);near(p.distanceAt(50),18750)
  near(p.speedAt(155),50);near(p.speedAt(p.duration+100),0)
  for(const t of [p.accelerationDuration,p.coastDuration]) {
    near(p.distanceAt(t-1e-7),p.distanceAt(t+1e-7),3e-5)
    near(p.speedAt(t-1e-7),p.speedAt(t+1e-7),3e-5)
  }
})

test('drag reduces the coast speed and stopping distance; time-step refinement agrees',()=>{
  const p=poweredSledReturnProfile({...options,dragFactor:0.000001})
  assert.ok(p.brakingEntrySpeed<100&&p.brakingDistance<500)
  const fine=poweredSledReturnProfile({...options,dragFactor:0.000001,step:0.05})
  near(p.endDistance,fine.endDistance,1e-5)
  let last=Infinity
  for(let t=0;t<=p.duration;t+=0.137){assert.ok(p.distanceAt(t)<=last);last=p.distanceAt(t)}
})

test('rejects a return that cannot stop on the ramp rather than placing storage elsewhere',()=>{
  assert.throws(()=>poweredSledReturnProfile({...options,brakeAcceleration:0.1}),/does not stop on the ramp/)
})

test('drag reference area uses the sled section and physical scales, never visual exaggeration',()=>{
  const p=createParameterDefinitions(),area=launchSledFrontalArea(p)
  assert.ok(area>0)
  p.launcherArchitecture.value=1
  const slottedArea=launchSledFrontalArea(p);assert.ok(slottedArea<area)
  p.launcherVisualRadiusScale.value=100;p.launcherVisualLengthScale.value=100
  near(launchSledFrontalArea(p),slottedArea)
  p.launchSystemRightwardScaleFactor.value=2;p.launchSystemUpwardScaleFactor.value=3
  assert.ok(launchSledFrontalArea(p)>0)
  assert.notEqual(launchSledFrontalArea(p),area)
})

test('storage centre remains on the ramp even when return braking distance is shorter than the sled offset',async()=>{
  await import('../support/rawImports.mjs')
  const {launcher}=await import('../../src/launcher/launcher.js')
  const {Vector3}=await import('three')
  const {launchSledLayout}=await import('../../src/launcher/LaunchSledGeometry.js')
  const params=createParameterDefinitions(),layout=launchSledLayout(params)
  const offset=(layout.aft+layout.length/2)*params.launchSystemForwardScaleFactor.value
  assert.ok(offset>0)
  const path={getLength:()=>20000,getPointAt:()=>new Vector3(6371000,0,0)}
  const fixture={recoveryParams:params,recoverySpecs:{},mu:0,launchSledBrakingDeceleration:100000,
    stopDistance:()=>20000,rampStartDistance:()=>0,launchRampCurve:[null,{getLength:()=>10000}]}
  const profile=launcher.prototype.fallBackFor.call(fixture,path)
  assert.ok(profile.brakingDistance<offset)
  near(profile.brakingStartDistance+offset,10000)
  near(fixture.stashingRampDistance,10000-profile.brakingDistance)
  assert.ok(fixture.stashingRampDistance<10000)
})
