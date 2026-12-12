import assert from 'node:assert/strict'
/* global window */
export default async function ({page, screenshot}) {
  const report = await page.evaluate(async () => {
    const {app} = window.tetheredRing, l = app.launchSystem
    app.shots.pause(); app.clock.paused = true
    const {launchSledLayout} = await import('/src/launcher/LaunchSledGeometry.js')
    const {nutRecoveryCosts} = await import('/src/launcher/nutRecoveryCosts.js')
    const p = app.d, costs = nutRecoveryCosts(p,l,0.1), fork = l.tubeFork
    const result = {architecture:p.launcherArchitecture.value, recovery:!!l.nutRecovery, fork:!!fork,
      deceleration:l.adaptiveNutBrakingDeceleration, driveAcceleration:p.launchVehicleMassDriverForwardAcceleration.value,
      driveForce:l.nutRecovery.driveForce, recoveryForce:l.nutRecovery.recoveryForce,
      duration:l.adaptiveNutBrakingProfile.duration, stopSpeed:l.adaptiveNutBrakingProfile.tTos(l.adaptiveNutBrakingProfile.duration),
      stopDistance:l.adaptiveNutBrakingProfile.stopDistance, turnLength:l.nutRecovery.turnLength,
      diameterRatio:(2*fork.radius+fork.at(fork.end).separation)/(2*fork.radius), smaller:fork.rampRadius<fork.radius,
      sledCentre:launchSledLayout(p).centreZ*p.launchSystemUpwardScaleFactor.value+p.launchSledUpwardsOffset.value,
      vehicleCentre:p.launchVehicleUpwardsOffset.value,
      cost:costs.total, tunnel:costs.specs.adaptiveNutRecoveryTunnelCost.value, track:costs.specs.launcherAdditionalTrackCost.value,
      noChamber:!l.nutRecoveryInfrastructure.getObjectByName('evacuatedTubeForkChamber'),
      lowerRail:!!l.nutRecoveryInfrastructure.getObjectByName('adaptiveNutLowerRail')}
    // Mode switching must remove all extra geometry and recover the original path.
    app.store.set('launcherArchitecture',0);app.store.derive();app.updateLauncher()
    result.originalRestored=!l.tubeFork&&!l.nutRecoveryInfrastructure
    app.store.set('launcherArchitecture',1);app.store.derive();app.updateLauncher()
    result.separateRestored=!!l.tubeFork&&!!l.nutRecoveryInfrastructure
    // Exercise the actual tube factory over the split, including its custom section.
    const path=l.refFrames[l.queueInfrastructure?5:3].curve
    const rampStart=path.superCurves.slice(0,path.superCurves.findIndex(c=>c.name==='launchRampCurve1')).reduce((sum,c)=>sum+c.getLength(),0)
    const segment=Math.min(l.tubeModelObject.massDriverTubeSegments-1,
      Math.floor((rampStart+l.tubeFork.end)/path.getLength()*l.tubeModelObject.massDriverTubeSegments))
    const model=l.tubeModelObject.createModel(path,segment)
    let finite=true
    model.traverse(o=>{const a=o.geometry?.attributes.position?.array;if(a&&!Array.from(a).every(Number.isFinite))finite=false})
    result.finiteTube=finite
    app.planet.setVisible(false)
    app.shots.setViewMode('free');app.camera.stopTracking()
    const {Vector3}=await import('/node_modules/three/build/three.module.js')
    const centre=l.tubeFork.at(l.tubeFork.end).centre
    const target=app.planetCoordSys.localToWorld(centre.clone())
    const up=centre.clone().normalize().transformDirection(app.planetCoordSys.matrixWorld)
    const forward=l.launchRampCurve[1].getTangentAt(l.tubeFork.end/l.launcherRampLength).transformDirection(app.planetCoordSys.matrixWorld)
    const right=new Vector3().crossVectors(forward,up).normalize()
    app.camera.controls.target.copy(target)
    app.camera3d.position.copy(target).addScaledVector(right,250).addScaledVector(forward,-100).addScaledVector(up,80)
    app.camera3d.up.copy(up);app.camera3d.near=0.1;app.camera3d.updateProjectionMatrix()
    app.camera.controls.update();app.step(0);app.render()
    return result
  })
  console.log('Separate nut recovery:',JSON.stringify(report))
  assert.equal(report.architecture,1);assert.ok(report.recovery&&report.fork&&report.noChamber&&report.lowerRail)
  assert.ok(report.deceleration>report.driveAcceleration)
  assert.ok(Math.abs(report.recoveryForce-report.driveForce)<1e-6)
  assert.ok(Math.abs(report.stopSpeed-2)<1e-6);assert.ok(report.stopDistance>report.turnLength)
  assert.ok(Math.abs(report.diameterRatio-2)<1e-6);assert.ok(report.smaller)
  assert.ok(report.sledCentre>report.vehicleCentre)
  assert.ok(report.cost>0&&report.tunnel>0&&report.track>0)
  assert.ok(report.originalRestored&&report.separateRestored&&report.finiteTube)
  await screenshot('separate-nut-recovery')
}
