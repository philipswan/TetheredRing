import assert from 'node:assert/strict'
/* global window */

export default async function ({ page, screenshot }) {
  const report = await page.evaluate(async () => {
    const { Vector3, Quaternion, Matrix4 } = await import('/node_modules/three/build/three.module.js')
    const { app } = window.tetheredRing, launch = app.launchSystem, mission = launch.spaceportMission
    app.shots.pause(); app.clock.paused = true
    app.shots.setViewMode('free'); app.camera.stopTracking()
    const station = launch.spaceportStation, sled = station.captureSled
    if (!sled || !station.root.getObjectByName('spaceportSledGuideRail')) throw new Error('Missing inverted capture sled or underside guide')
    const expectedSpacecraftMass = app.d.launchVehicleEmptyMass.value + app.d.launchVehiclePayloadMass.value + mission.atmosphere.remaining
    if (Math.abs(mission.spacecraftMass - expectedSpacecraftMass) > 1e-6) throw new Error('Capture mass includes consumed propellant')
    const rendezvous = launch.spaceportReleaseTime + mission.apogeeTime
    if (app.d.visualExaggerationX.value === 1 && (Math.abs(mission.captureAcceleration - 80) > 1e-8 || mission.stationLength < 6600 || mission.stationLength > 6800)) throw new Error('Physical capture sizing is incorrect')
    if (!mission.fitTrack) throw new Error('Displayed-track fitting is not enabled')
    const results = [], approach = [], envelopes = []
    const sledMesh = sled.body.getObjectByName('referenceBody')
    const vertices = sledMesh.geometry.getAttribute('position')
    const point = new Vector3(), transform = new Matrix4()
    let parked
    const matchingDuration = mission.sledAccelerationDuration
    for (const delta of [-matchingDuration - 1, -matchingDuration, -matchingDuration / 2,
      -0.001, 0, 1, mission.captureDuration / 2, mission.captureDuration - 0.01, mission.captureDuration,
      mission.captureDuration + 60, 7200, 2, -matchingDuration - 1]) {
      app.shots.jumpToSimTime(rendezvous + delta); app.step(0)
      launch.scene.updateWorldMatrix(true, true)
      const stationState = mission.stationAt(mission.apogeeTime + delta)
      const leading = stationState.leading.position.clone().normalize()
      const tangent = new Vector3().crossVectors(stationState.axis, leading)
      transform.copy(launch.scene.matrixWorld).invert().multiply(sledMesh.matrixWorld)
      let min = Infinity, max = -Infinity
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(transform)
        const lag = -Math.atan2(point.dot(tangent), point.dot(leading)) * mission.radius
        min = Math.min(min, lag); max = Math.max(max, lag)
      }
      if (min < -0.01 || max > mission.stationLength + 0.01) throw new Error(`Sled overhang at ${delta}: ${min} to ${max}`)
      if (delta === -matchingDuration && min > 100) throw new Error('Sled does not start at the leading end')
      if (delta === mission.captureDuration && mission.stationLength - max > (app.d.visualExaggerationX.value === 1 ? 0.02 : 100)) throw new Error('Sled does not stop at the trailing end')
      envelopes.push({ delta, leadingClearance: min, trailingClearance: mission.stationLength - max })
      if (sled.coupled !== (delta >= 0)) throw new Error(`Incorrect coupling state at ${delta}`)
      if (delta >= 0 && delta < mission.captureDuration && Math.abs(sled.motion.tangentialAcceleration - mission.captureAcceleration) > 1e-6) throw new Error('Coupled acceleration differs from the fitted value')
      if (sled.motion.tangentialAcceleration !== 0 && Math.abs(Math.abs(sled.motion.tangentialForce) - mission.captureForce) > 1e-5) throw new Error('Grappler force differs between empty and coupled phases')
      if (delta < 0) {
        const fraction = Math.max(0, Math.min(1, (delta + matchingDuration) / matchingDuration))
        const expectedVelocity = -mission.deltaV * fraction
        if (Math.abs(sled.motion.relativeVelocity - expectedVelocity) > 1e-6) throw new Error('Sled speed matching is not accelerated from rest')
        const expectedPosition = launch.scene.localToWorld(mission.sledStateAt(mission.apogeeTime + delta).position.clone())
        if (sled.root.getWorldPosition(new Vector3()).distanceTo(expectedPosition) > 0.001) throw new Error('Displayed sled misses the accelerated trajectory')
        approach.push({ delta, relativeVelocity: sled.motion.relativeVelocity, phase: sled.motion.phase })
        continue
      }
      const vehicle = launch.movingObjectClass('virtualLaunchVehicles').activeObjects.get(0)?.model
      if (!vehicle?.visible) throw new Error('Missing rendezvous vehicle')
      const hull = vehicle.getObjectByName('launchVehicle_body')
      const contact = hull.localToWorld(new Vector3(0, app.d.launchVehicleBodyLength.value / 2, app.d.launchVehicleRadius.value))
      const gap = contact.distanceTo(sled.couplingPoint.getWorldPosition(new Vector3()))
      if (gap > 0.01) throw new Error(`Vehicle lost its cradle at ${delta}: ${gap} m`)
      const vehicleUp = new Vector3(0, 0, 1).applyQuaternion(vehicle.getWorldQuaternion(new Quaternion()))
      const sledUp = new Vector3(0, 0, 1).applyQuaternion(sled.body.getWorldQuaternion(new Quaternion()))
      if (sledUp.dot(vehicleUp) > -0.999999) throw new Error('Launch sled is not upside down')
      if (delta === mission.captureDuration) parked = sled.root.position.clone()
      if (delta > mission.captureDuration && parked && sled.root.position.distanceTo(parked) > 0.01) throw new Error('Captured sled drifts along the station after braking')
      results.push({ delta, gap })
    }
    app.shots.jumpToSimTime(rendezvous + mission.captureDuration / 2); app.step(0)
    launch.scene.updateWorldMatrix(true, true)
    const vehicle = launch.movingObjectClass('virtualLaunchVehicles').activeObjects.get(0).model
    const orientation = vehicle.getWorldQuaternion(new Quaternion())
    const right = new Vector3(1, 0, 0).applyQuaternion(orientation)
    const forward = new Vector3(0, 1, 0).applyQuaternion(orientation)
    const up = new Vector3(0, 0, 1).applyQuaternion(orientation)
    const target = vehicle.localToWorld(new Vector3(0, (app.d.launchVehicleBodyLength.value + app.d.launchVehicleNoseconeLength.value) / 2, 0))
    target.addScaledVector(up, 2000)
    app.camera.controls.target.copy(target)
    app.camera3d.position.copy(target).addScaledVector(right, 40000).addScaledVector(forward, -25000).addScaledVector(up, -14000)
    app.camera3d.up.copy(up); app.camera3d.zoom = 1; app.camera3d.updateProjectionMatrix()
    app.camera.controls.update(); app.render()
    const events = app.shots.resolver.events({ type: 'world' }, 0, rendezvous + 1)
    if (!events.some(event => event.name === 'Spaceport sled starts speed matching')) throw new Error('Missing sled acceleration timeline event')
    return { stationLength: mission.stationLength, results, approach, envelopes, coupled: sled.coupled, stationLift: station.visualAltitudeOffset,
      preAcceleration: mission.sledAcceleration, preDuration: matchingDuration,
      captureAcceleration: mission.captureAcceleration, captureDuration: mission.captureDuration,
      force: mission.captureForce, spacecraftMass: mission.spacecraftMass, sledMass: mission.sledMass,
      remainingPropellant: mission.atmosphere.remaining, travelDistance: mission.travelDistance,
      ratio: mission.sledAcceleration / mission.captureAcceleration,
      frontReserve: mission.sledFrontClearance, rearReserve: mission.sledRearClearance }
  })
  console.log('Spaceport capture sled:', report)
  assert.equal(report.coupled, true)
  assert.ok(report.results.length >= 8)
  assert.ok(report.approach.some(state => state.relativeVelocity === 0))
  assert.ok(report.approach.some(state => state.relativeVelocity < -400 && state.relativeVelocity > -600))
  await screenshot('coupled-under-station')
}
