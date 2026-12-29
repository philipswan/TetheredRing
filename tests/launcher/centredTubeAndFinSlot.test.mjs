import test from 'node:test'
import assert from 'node:assert/strict'
import {Raycaster,Vector3} from 'three'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import {ParameterStore} from '../../src/params/ParameterStore.js'
import {applyPreset} from '../../src/presets/presets.js'
import {createLaunchSledBody,launchSledLayout} from '../../src/launcher/LaunchSledGeometry.js'
import {createAdaptiveNutBodyGeometry} from '../../src/launcher/AdaptiveNutGeometry.js'
import {rampTunnelEnvelope,recoveryTunnelEnvelope,upperRailOffset} from '../../src/launcher/separateNutRecovery.js'
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)
test('the production overhead sled has an open slot clearing the original top fin',()=>{
 const p=createParameterDefinitions();p.launcherArchitecture.value=1
 const layout=launchSledLayout(p),body=createLaunchSledBody(p),tip=p.launchVehicleUpwardsOffset.value+1.5*p.launchVehicleRadius.value
 body.position.set(p.launchSledSidewaysOffset.value,0,p.launchSledUpwardsOffset.value);body.updateMatrixWorld(true)
 const ray=new Raycaster(new Vector3(p.launchVehicleSidewaysOffset.value,layout.length/2,tip),new Vector3(0,0,1))
 const hits=ray.intersectObject(body,true)
 assert.ok(hits.length>0);near(hits[0].distance,layout.clearance)
 assert.ok(layout.finSlot.halfWidth>p.launchVehicleRadius.value/12)
 body.traverse(o=>{o.geometry?.dispose();o.material?.dispose()})
})
test('the upper rail keeps material above the fin slot and does not move the nut lower-rail pocket',()=>{
 for(const radius of [1.2,1.5,3,6]){
  const p=createParameterDefinitions();p.launchVehicleRadius.value=radius;p.launcherArchitecture.value=1
  const layout=launchSledLayout(p),tip=1.5*radius+p.launchVehicleUpwardsOffset.value
  near(upperRailOffset(p)-p.launcherMassDriverRailHeight.value/2-layout.clearance-(tip+layout.clearance),p.launchSledHeight.value)
  const overhead=createAdaptiveNutBodyGeometry(p);p.launcherArchitecture.value=0
  const original=createAdaptiveNutBodyGeometry(p)
  assert.deepEqual(overhead.attributes.position.array,original.attributes.position.array)
  overhead.dispose();original.dispose()
 }
})
test('ground tubes fit the centred train physically, match the EET bore, and ignore exaggeration',()=>{
 for(const preset of ['newZealandLauncher','bracketEngineering']){
  const store=new ParameterStore(createParameterDefinitions());applyPreset(preset,store.definitions,{});store.derive()
  const p=store.derived,radius=p.launcherMassDriverTubeInnerRadius.value,ramp=rampTunnelEnvelope(p),nut=recoveryTunnelEnvelope(p)
  assert.equal(p.launchVehicleUpwardsOffset.value,0);assert.equal(p.adaptiveNutUpwardsOffset.value,0)
  assert.ok(radius<4.5&&ramp.radius<3.135991)
  assert.ok(radius-p.launcherMassDriverBracketRibWidth.value-ramp.centredRadius>=p.launcherUpperSledTubeClearance.value-1e-6)
  assert.ok(radius-p.launcherMassDriverBracketRibWidth.value-nut.centredRadius>=p.launcherTunnelClearance.value-1e-8)
  const eet=p.elevatedEvacuatedTubeInnerRadius.value
  assert.equal(eet,radius)
  store.set('visualExaggerationX',100);store.derive()
  near(store.derived.launcherMassDriverTubeInnerRadius.value,radius);assert.equal(store.derived.elevatedEvacuatedTubeInnerRadius.value,eet)
  store.set('launcherAutoSizeGroundTube',false);store.derive();assert.equal(store.derived.launcherMassDriverTubeInnerRadius.value,store.get('launcherMassDriverTubeInnerRadius'))
 }
})

 test('compact ramp clearance is independent of the nut and grappler clearance',()=>{
  const store=new ParameterStore(createParameterDefinitions());applyPreset('bracketEngineering',store.definitions,{});store.derive()
  const p=store.derived,compact=rampTunnelEnvelope(p),nut=recoveryTunnelEnvelope(p),ground=p.launcherMassDriverTubeInnerRadius.value
  assert.equal(p.launcherRampTubeClearance.value,.25);assert.equal(p.launcherTunnelClearance.value,.5)
  store.set('launcherRampTubeClearance',.5);store.derive()
  assert.ok(rampTunnelEnvelope(store.derived).radius>compact.radius+.2)
  near(recoveryTunnelEnvelope(store.derived).radius,nut.radius);near(store.derived.launcherMassDriverTubeInnerRadius.value,ground)
  store.set('launcherRampTubeClearance',.25);store.set('visualExaggerationX',50);store.derive()
  near(rampTunnelEnvelope(store.derived).radius,compact.radius)
 })
