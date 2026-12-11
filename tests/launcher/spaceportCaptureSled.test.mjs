import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3, Quaternion } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { createSpaceportMission } from '../../src/launcher/spaceportOrbit.js'
import { SpaceportCaptureSled, spaceportCaptureSledLayout } from '../../src/launcher/SpaceportCaptureSled.js'
import { quaternionFromFrame } from '../../src/curves/SuperCurves.js'
import { applyLauncherVisualScale, launcherVisualScales } from '../../src/launcher/launcherVisuals.js'

const mu = 3.986004418e14, radius = 6678000
const mission = createSpaceportMission({ position: new Vector3(0, 0, radius),
  velocity: new Vector3(0, Math.sqrt(mu / radius) - 1000, 0), mu, omega: 7.292115e-5,
  deficit: 1000, stationLength: 110000, acceleration: 80, spacecraftMass: 28000, sledMass: 2000 })

function setup({ radiusScale = 1000, lengthScale = 900, custom = false, fitTrack = false } = {}) {
  const definitions = createParameterDefinitions()
  definitions.adaptiveNutAutoSize.value = false
  definitions.visualExaggerationX.value = 80   // derived scales equal the "at 80X" references below
  definitions.launcherVisualRadiusScale.value = radiusScale
  definitions.launcherVisualLengthScale.value = lengthScale
  if (custom) {
    for (const [key, value] of Object.entries({ launchSystemRightwardScaleFactor: 1.3,
      launchSystemForwardScaleFactor: 0.7, launchSystemUpwardScaleFactor: 1.5,
      launchVehicleScaleFactor: 1.2, launchVehicleSidewaysOffset: 0.7, launchSledSidewaysOffset: -0.2 })) definitions[key].value = value
  }
  const params = new ParameterStore(definitions).derived
  const layout = spaceportCaptureSledLayout(params), parent = new Group()
  const activeMission = fitTrack ? createSpaceportMission({ position: new Vector3(0, 0, radius),
    velocity: new Vector3(0, Math.sqrt(mu / radius) - 1000, 0), mu, omega: 7.292115e-5,
    deficit: 1000, stationLength: 110000, acceleration: 80, spacecraftMass: 28000, sledMass: 2000,
    fitTrack: true, sledBounds: layout.bounds }) : mission
  const sled = new SpaceportCaptureSled(parent, activeMission, params, layout.stationLift)
  const update = time => {
    const station = activeMission.stationAt(time), up = station.centre.position.clone().normalize()
    const forward = new Vector3().crossVectors(station.axis, up).normalize()
    const frame = { position: station.centre.position.clone().addScaledVector(up, layout.stationLift), forward, upward: up }
    parent.position.copy(frame.position); parent.quaternion.copy(quaternionFromFrame(forward, up))
    sled.update(time, frame); parent.updateMatrixWorld(true)
  }
  return { params, parent, sled, layout, update, mission: activeMission }
}

for (const options of [{}, { radiusScale: 1, lengthScale: 1 }, { custom: true, radiusScale: 20, lengthScale: 9 }]) {
  test(`inverted sled couples to the displayed hull through capture and seeking: ${JSON.stringify(options)}`, () => {
    const { params, parent, sled, update } = setup(options), p = key => params[key].value
    for (const time of [mission.apogeeTime, mission.apogeeTime + 50,
      mission.apogeeTime + mission.captureDuration - 0.01, mission.apogeeTime + mission.captureDuration,
      mission.duration + 7200, mission.apogeeTime + 50]) {
      update(time)
      const frame = sled.frameAt(time)
      const state = mission.stateAt(time)
      assert.ok(sled.root.getWorldPosition(new Vector3()).distanceTo(state.position) < 1e-6)
      const right = new Vector3().crossVectors(frame.forward, frame.upward)
      const vehicle = new Group()
      vehicle.position.copy(state.position).addScaledVector(right, p('launchVehicleSidewaysOffset'))
        .addScaledVector(frame.upward, p('launchVehicleUpwardsOffset')).addScaledVector(frame.forward, p('launchVehicleForwardsOffset'))
      vehicle.quaternion.copy(frame.orientation)
      vehicle.scale.set(p('launchSystemRightwardScaleFactor'), p('launchSystemForwardScaleFactor'), p('launchSystemUpwardScaleFactor'))
        .multiplyScalar(p('launchVehicleScaleFactor'))
      const centre = vehicle.position.clone().addScaledVector(frame.forward,
        (p('launchVehicleBodyLength') + p('launchVehicleNoseconeLength')) / 2 * vehicle.scale.y)
      applyLauncherVisualScale(vehicle, launcherVisualScales(params), centre)
      vehicle.updateMatrixWorld(true)
      const hullContact = vehicle.localToWorld(new Vector3(0, p('launchVehicleBodyLength') / 2, p('launchVehicleRadius')))
      assert.ok(sled.couplingPoint.getWorldPosition(new Vector3()).distanceTo(hullContact) < 1e-6)
      const sledUp = new Vector3(0, 0, 1).transformDirection(sled.body.matrixWorld)
      assert.ok(sledUp.dot(frame.upward) < -0.999999)
      assert.equal(sled.coupled, true)
    }
    update(mission.apogeeTime - 10)
    assert.equal(sled.coupled, false, 'rewinding must release the capture state')
    const materials = new Set(), geometries = new Set()
    parent.traverse(node => { if (node.geometry) geometries.add(node.geometry); if (node.material) materials.add(node.material) })
    geometries.forEach(geometry => geometry.dispose()); materials.forEach(material => material.dispose())
  })
}

test('capture sled waits on the rail and approaches coupling continuously', () => {
  const { sled, layout, update } = setup()
  const contact = mission.apogeeTime
  const parked = mission.stationAt(contact - 100)
  const expected = parked.leading.position.clone().applyAxisAngle(parked.axis, -mission.sledStartDistance / mission.radius)
  assert.ok(sled.frameAt(contact - 100).position.distanceTo(expected) < 1e-6)
  const before = sled.frameAt(contact - 0.0001), after = sled.frameAt(contact)
  assert.ok(before.position.distanceTo(after.position) < 1, 'no position jump on coupling')
  assert.ok(before.forward.dot(after.forward) > 0.99999999, 'no orientation jump on coupling')
  for (const delta of [-100, -1, 0, 50, 200, 1000]) {
    update(contact + delta)
    const frame = sled.frameAt(contact + delta)
    assert.ok(Math.abs(frame.position.length() - mission.radius) < 1e-6)
  }
  assert.ok(layout.stationLift - 3500 > layout.upperHeight)
  const end = contact + mission.captureDuration
  const a = sled.frameAt(end), b = sled.frameAt(end + 0.001)
  const stationA = mission.stationAt(end), stationB = mission.stationAt(end + 0.001)
  assert.ok(Math.abs(a.position.angleTo(stationA.leading.position) - b.position.angleTo(stationB.leading.position)) < 1e-9)
  assert.ok(sled.root.getWorldQuaternion(new Quaternion()).toArray().every(Number.isFinite))
})

test('equal grappler force accelerates the empty sled faster and the coupled load at 80 m/s2', () => {
  const start = mission.sledAccelerationStartTime, contact = mission.apogeeTime
  const end = contact + mission.captureDuration, halfMatch = mission.sledAccelerationDuration / 2
  assert.ok(Math.abs(mission.captureForce - 2400000) < 1e-5)
  assert.ok(Math.abs(mission.sledAcceleration - 1200) < 1e-7)
  assert.ok(Math.abs(mission.sledAccelerationDuration - 5 / 6) < 1e-7)
  assert.ok(Math.abs(mission.sledAccelerationDistance - 1250 / 3) < 1e-7)
  assert.ok(Math.abs(mission.captureDuration - 12.5) < 1e-7)
  const cases = [
    [start - 1, mission.sledStartDistance, 0, 0, false],
    [start, mission.sledStartDistance, 0, -1200, false],
    [start + halfMatch, mission.sledStartDistance + mission.sledAccelerationDistance / 4, -500, -1200, false],
    [contact, mission.endMargin, -1000, 80, true],
    [contact + mission.captureDuration / 2, mission.endMargin + mission.captureDistance * 0.75, -500, 80, true],
    [end, mission.endMargin + mission.captureDistance, 0, 0, true],
    [end + 7200, mission.endMargin + mission.captureDistance, 0, 0, true],
  ]
  for (const [time, distance, speed, acceleration, coupled] of cases) {
    const state = mission.sledStateAt(time)
    assert.ok(Math.abs(state.stationDistance - distance) < 1e-5)
    assert.ok(Math.abs(state.relativeVelocity - speed) < 1e-6)
    assert.ok(Math.abs(state.tangentialAcceleration - acceleration) < 1e-6)
    assert.equal(state.coupled, coupled)
    assert.ok(state.stationDistance >= 0 && state.stationDistance <= mission.stationLength)
    assert.equal(state.movingMass, coupled ? 30000 : 2000)
    assert.ok(Math.abs(state.tangentialForce - state.movingMass * state.tangentialAcceleration) < 1e-5)
    if (acceleration !== 0) assert.equal(Math.abs(state.tangentialForce), mission.captureForce)
    if (coupled) {
      const vehicle = mission.stateAt(time)
      assert.ok(state.position.distanceTo(vehicle.position) < 1e-8)
      assert.ok(state.velocity.distanceTo(vehicle.velocity) < 1e-8)
    }
  }
  const h = 0.001
  for (const time of [start - 1, start + halfMatch, contact - halfMatch / 2,
    contact + mission.captureDuration / 2, end + 1]) {
    const before = mission.sledStateAt(time - h), after = mission.sledStateAt(time + h)
    const velocity = after.position.clone().sub(before.position).multiplyScalar(1 / (2 * h))
    assert.ok(velocity.distanceTo(mission.sledStateAt(time).velocity) < 0.01)
    const relative = -(after.stationDistance - before.stationDistance) / (2 * h)
    assert.ok(Math.abs(relative - mission.sledStateAt(time).relativeVelocity) < 1e-5)
  }
  for (const time of [start, contact, end]) {
    const before = mission.sledStateAt(time - 0.000001), after = mission.sledStateAt(time + 0.000001)
    assert.ok(before.velocity.distanceTo(after.velocity) < 0.01, 'velocity must be continuous at phase changes')
  }
})

test('infinite-mass station retains its circular speed throughout both sled acceleration phases', () => {
  const omega = 7.292115e-5, pole = new Vector3(0, 1, 0)
  for (const time of [mission.sledAccelerationStartTime - 1, mission.sledAccelerationStartTime + mission.sledAccelerationDuration / 2,
    mission.apogeeTime, mission.apogeeTime + 100, mission.duration + 1000]) {
    const state = mission.stationAt(time).leading
    const inertialPosition = state.position.clone().applyAxisAngle(pole, omega * time)
    const inertialVelocity = state.velocity.clone().applyAxisAngle(pole, omega * time)
      .add(new Vector3().crossVectors(pole.clone().multiplyScalar(omega), inertialPosition))
    assert.ok(Math.abs(inertialVelocity.length() - mission.circularSpeed) < 1e-8)
    assert.ok(Math.abs(inertialPosition.length() - mission.radius) < 1e-6)
  }
})

test('empty-sled acceleration scales with mass while the coupled acceleration stays at 80 m/s2', () => {
  const options = { position: new Vector3(0, 0, radius), velocity: new Vector3(0, Math.sqrt(mu / radius) - 1000, 0),
    mu, omega: 0, deficit: 1000, stationLength: 110000, acceleration: 80, spacecraftMass: 28000, sledMass: 2000 }
  for (const masses of [{ spacecraftMass: 14000 }, { sledMass: 4000 }, { spacecraftMass: 0 }]) {
    const candidate = createSpaceportMission({ ...options, ...masses })
    assert.equal(candidate.captureAcceleration, 80)
    assert.equal(candidate.captureForce, 80 * (candidate.spacecraftMass + candidate.sledMass))
    assert.equal(candidate.sledAcceleration, candidate.captureForce / candidate.sledMass)
    assert.ok(candidate.sledStartDistance >= 0 && candidate.trailingMargin >= 0)
    const state = candidate.sledStateAt(candidate.sledAccelerationStartTime + candidate.sledAccelerationDuration / 2)
    assert.ok(Math.abs(state.tangentialForce + candidate.captureForce) < 1e-6)
  }
  const slowerCapture = createSpaceportMission({ ...options, acceleration: 5 })
  assert.ok(Math.abs(slowerCapture.sledStartDistance) < 1e-6, 'move the rendezvous along the track if needed to fit the force-limited run-up')
  assert.ok(slowerCapture.trailingMargin > 0)
  assert.throws(() => createSpaceportMission({ ...options, sledMass: 0 }), /positive sled mass/)
  assert.throws(() => createSpaceportMission({ ...options, spacecraftMass: -1 }), /nonnegative spacecraft mass/)
  assert.throws(() => createSpaceportMission({ ...options, stationLength: 6500 }), /speed matching and coupled capture/)
})

for (const options of [{}, { radiusScale: 1, lengthScale: 1 }, { custom: true, radiusScale: 20, lengthScale: 9 }]) {
  test(`track fitting preserves force ratio and contains every sled vertex: ${JSON.stringify(options)}`, () => {
    const { sled, update, mission: fitted } = setup({ ...options, fitTrack: true })
    assert.ok(fitted.captureAcceleration < 80)
    assert.ok(Math.abs(fitted.sledAcceleration / fitted.captureAcceleration - 15) < 1e-10)
    assert.ok(Math.abs(fitted.sledAccelerationDistance + fitted.captureDistance - fitted.travelDistance) < 1e-6)
    assert.ok(Math.abs(fitted.sledStartDistance + fitted.travelDistance + fitted.sledRearClearance - fitted.stationLength) < 1e-6)
    const mesh = sled.body.getObjectByName('referenceBody')
    const positions = mesh.geometry.getAttribute('position'), point = new Vector3()
    for (const time of [fitted.sledAccelerationStartTime - 1, fitted.sledAccelerationStartTime,
      fitted.sledAccelerationStartTime + fitted.sledAccelerationDuration / 2, fitted.apogeeTime,
      fitted.apogeeTime + fitted.captureDuration / 2, fitted.apogeeTime + fitted.captureDuration,
      fitted.duration + 7200]) {
      update(time)
      const station = fitted.stationAt(time), leading = station.leading.position.clone().normalize()
      const tangent = new Vector3().crossVectors(station.axis, leading)
      let min = Infinity, max = -Infinity
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld)
        const lag = -Math.atan2(point.dot(tangent), point.dot(leading)) * fitted.radius
        min = Math.min(min, lag); max = Math.max(max, lag)
      }
      assert.ok(min >= -0.01, `sled crosses leading end by ${-min} m`)
      assert.ok(max <= fitted.stationLength + 0.01, `sled crosses trailing end by ${max - fitted.stationLength} m`)
      if (time === fitted.sledAccelerationStartTime) assert.ok(min < 100, 'sled must start near the leading end')
      if (time === fitted.apogeeTime + fitted.captureDuration) {
        const tolerance = options.lengthScale === 1 ? 0.05 : 100
        assert.ok(fitted.stationLength - max < tolerance,
          `sled must stop at the trailing end; gap is ${fitted.stationLength - max} m`)
        if (options.lengthScale === 1) assert.ok(fitted.sledRearClearance < 0,
          'physical sled requires a signed rear offset beyond its reference point')
      }
    }
  })
}


test('capture fitting blends from physical 80 m/s2 sizing to the 110 km visual track', () => {
  const physicalBounds = setup({ radiusScale: 1, lengthScale: 1 }).layout.bounds
  let previousLength = 0
  for (const exaggeration of [1, 20, 40, 80, 100]) {
    const radiusScale = 1 + 999 * (exaggeration - 1) / 79
    const lengthScale = 1 + 899 * (exaggeration - 1) / 79
    const bounds = setup({ radiusScale, lengthScale }).layout.bounds
    const blend = Math.min(1, (exaggeration - 1) / 79)
    const fitted = createSpaceportMission({ position: new Vector3(0, 0, radius),
      velocity: new Vector3(0, Math.sqrt(mu / radius) - 1000, 0), mu, omega: 7.292115e-5,
      deficit: 1000, stationLength: 110000, acceleration: 80, spacecraftMass: 28000, sledMass: 2000,
      fitTrack: true, sledBounds: bounds, physicalSledBounds: physicalBounds, fitTrackBlend: blend })
    assert.ok(Math.abs(fitted.sledAcceleration / fitted.captureAcceleration - 15) < 1e-10)
    assert.ok(fitted.stationLength >= previousLength)
    assert.ok(Math.abs(fitted.stationLength - (fitted.physicalStationLength * (1 - blend) + 110000 * blend)) < 1e-8)
    assert.ok(Math.abs(fitted.sledStartDistance + fitted.travelDistance + fitted.sledRearClearance - fitted.stationLength) < 1e-7)
    if (exaggeration === 1) {
      assert.ok(Math.abs(fitted.captureAcceleration - 80) < 1e-10)
      assert.ok(Math.abs(fitted.sledAcceleration - 1200) < 1e-8)
      assert.ok(fitted.stationLength > 6600 && fitted.stationLength < 6800)
    }
    if (exaggeration >= 80) assert.equal(fitted.stationLength, 110000)
    previousLength = fitted.stationLength
  }
})
