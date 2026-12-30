import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Triangle, Vector3 } from 'three'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { ParameterStore } from '../../src/params/ParameterStore.js'
import { applyPreset } from '../../src/presets/presets.js'
import { createGrapplerLaunchPlayback } from '../../src/launcher/grapplerLaunchPlayback.js'
import { createGrapplerPlaybackGeometry } from '../../src/launcher/grapplerPlaybackGeometry.js'
import { screwStateAtDistance } from '../../src/launcher/rampMotion.js'
import {engineeringFlightProfile} from '../../src/launcher/grapplerEngineeringProfile.js'
import {screwProfileFaceAngle} from '../../src/launcher/screwFlightProfile.js'

const definitions = createParameterDefinitions()
applyPreset('toMarsHawaii', definitions, {})
const params = new ParameterStore(definitions).derived
let playback = createGrapplerLaunchPlayback(params)
const p = key => params[key].value
const middle = Math.floor(p('adaptiveNutNumGrapplers') / 2)
const near = (actual, expected, tolerance = 1e-8) => assert.ok(
  Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`)
const make = sample => createGrapplerPlaybackGeometry(playback.params, sample, playback.motion, playback.threadLayout)
function dispose(result) {
  result.padGeometry.dispose()
  for (const screw of result.screws) screw.geometry.dispose()
}
function attachedSample(time) {
  const state = playback.atTime(time, middle)
  const index = state.poses.grapplerPoses.findIndex(pose => pose.attached)
  assert.ok(index >= 0, `No engaged pad at ${time}`)
  return playback.atTime(time, index)
}

function padMatrix(result, side, row) {
  const object = new Object3D()
  object.scale.x = -side
  object.rotation.set(0, side * result.padAngle + row, -side * result.padTwist)
  object.position.set(side * result.padRadius * Math.sin(result.padAngle + row),
    result.padY, result.padRadius * Math.cos(result.padAngle + row))
  object.updateMatrix()
  return object.matrix
}
function screwMatrix(sample, screw, side) {
  const object = new Object3D()
  object.scale.x = -side
  object.rotation.y = side * 2 * Math.PI * ((sample.globalTime * p('launcherMassDriverScrewRevolutionsPerSecond')) % 1)
  object.position.y = screw.y
  object.updateMatrix()
  return object.matrix
}
function closestScrewFace(target, screw, sample, side) {
  const local = target.clone().applyMatrix4(screwMatrix(sample, screw, side).invert())
  const positions = screw.geometry.getAttribute('position'), indices = screw.geometry.index
  const { verticesPerFlight, radialSamples } = screw.geometry.parameters
  const width = verticesPerFlight * screw.starts
  const segments = Math.round((positions.count - 2) / width - 3)
  const at = Math.floor((local.y + screw.length / 2) / screw.length * segments)
  const triangle = new Triangle(), closest = new Vector3()
  let gap = Infinity
  for (let rib = Math.max(0, at - 1); rib <= Math.min(segments - 1, at + 1); rib++) {
    for (let flight = 0; flight < screw.starts; flight++) {
      for (let edge = 0; edge < 2 * radialSamples - 1; edge++) {
        if (edge === radialSamples - 1) continue
        const offset = (rib * width + flight * verticesPerFlight + edge) * 6
        for (let half = 0; half < 2; half++) {
          triangle.a.fromBufferAttribute(positions, indices.getX(offset + half * 3))
          triangle.b.fromBufferAttribute(positions, indices.getX(offset + half * 3 + 1))
          triangle.c.fromBufferAttribute(positions, indices.getX(offset + half * 3 + 2))
          triangle.closestPointToPoint(local, closest)
          gap = Math.min(gap, closest.distanceTo(local))
        }
      }
    }
  }
  return gap
}

test('production geometry stays finite through preparation, drive, a hop, face transfer, braking and the EM tail', () => {
  const { motion } = playback
  playback.atTime(0)
  const group = playback.nut.facePlan(0).groups[0]
  const samples = [playback.atTime(0, middle), playback.atTime(motion.horizontalTime / 2, middle),
    playback.atTime(motion.brakingStartTime + 0.1, middle),
    playback.atTime((group.start + group.end) / 2 - playback.feederTime, group.from),
    playback.atTime((motion.brakingStartTime + motion.screwEndTime) / 2, middle),
    playback.atTime((motion.screwEndTime + playback.endTime) / 2, middle),
    playback.atTime(playback.endTime, middle)]
  assert.ok(samples.some(sample => sample.faceMix > 0 && sample.faceMix < 1))
  assert.ok(samples.some(sample => sample.pose.lift > 0 && sample.pose.neutral > 0))
  for (const sample of samples) {
    const result = make(sample)
    try {
      for (const key of ['padRadius', 'padY', 'padAngle', 'padTwist']) assert.ok(Number.isFinite(result[key]))
      for (const geometry of [result.padGeometry, ...result.screws.map(screw => screw.geometry)]) {
        assert.ok([...geometry.getAttribute('position').array].every(Number.isFinite))
        assert.ok([...geometry.getAttribute('normal').array].every(Number.isFinite))
      }
    }
    finally { dispose(result) }
  }
})

test('the displayed screws retain their exact two-metre moving span and physical end clipping', () => {
  const entryTime = (p('launcherMassDriver2InitialVelocity') - p('launcherMassDriver1InitialVelocity')) /
    p('launchVehicleMassDriverForwardAcceleration')
  for (const sample of [playback.atTime(playback.motion.horizontalTime / 2, middle),
    playback.atTime(entryTime, 0), playback.atTime(playback.motion.screwEndTime, 0),
    playback.atTime(playback.endTime, middle)]) {
    const result = make(sample)
    try {
      near(result.screws.reduce((sum, screw) => sum + screw.length, 0), sample.screwWindow?.length ?? 0)
      for (const screw of result.screws) {
        assert.ok(screw.centre - screw.length / 2 >= playback.screwStartDistance - 1e-8)
        assert.ok(screw.centre + screw.length / 2 <= playback.motion.screwEndDistance + 1e-8)
        near(screw.y, screw.centre - sample.distance - sample.slotDistance)
      }
    }
    finally { dispose(result) }
  }
})

test('engaged pads contact the actual screw triangles within 0.05 mm after mirroring and global rotation', () => {
  const { motion } = playback
  const entryTime = (p('launcherMassDriver2InitialVelocity') - p('launcherMassDriver1InitialVelocity')) /
    p('launchVehicleMassDriverForwardAcceleration')
  for (const time of [1.2666666666666693, entryTime + 0.2, motion.horizontalTime / 3, motion.horizontalTime - 1,
    (motion.brakingStartTime + motion.screwEndTime) / 2, motion.screwEndTime - 1]) {
    const sample = attachedSample(time), result = make(sample)
    try {
      assert.equal(sample.pose.lift, 0)
      assert.equal(sample.pose.raise, 0)
      const positions = result.padGeometry.getAttribute('position')
      const { ringWidth, contactCorners } = result.padGeometry.parameters
      for (const side of [-1, 1]) for (const row of [0, Math.PI]) {
        const transform = padMatrix(result, side, row)
        for (const rib of [0, 4, 8]) for (const corner of [contactCorners[0], contactCorners.at(-1)]) {
          const point = new Vector3().fromBufferAttribute(positions, rib * ringWidth + corner).applyMatrix4(transform)
          const distance = sample.distance + sample.slotDistance + point.y
          const screw = result.screws.find(part => distance >= part.centre - part.length / 2 && distance <= part.centre + part.length / 2)
          assert.ok(screw, 'Attached pad contact must remain inside the displayed screw window')
          const gap = closestScrewFace(point, screw, sample, side)
          assert.ok(gap < 0.00005, `${sample.phase}, ${time}, side ${side}, row ${row}, rib ${rib}: ${gap} m`)
        }
      }
    }
    finally { dispose(result) }
  }
})

test('center pad stays outside the screw flight volume at the reported entry frame',()=>{
  const sample=playback.atTime(26.26666666666667-25,middle),result=make(sample)
  const profile=engineeringFlightProfile(params)
  assert.ok(sample.pose.attached)
  try{
    const vertices=result.padGeometry.attributes.position
    for(const side of [-1,1])for(const row of [0,Math.PI]){
      const transform=padMatrix(result,side,row)
      for(let i=0;i<vertices.count;i++){
        const point=new Vector3().fromBufferAttribute(vertices,i).applyMatrix4(transform)
        const distance=sample.distance+sample.slotDistance+point.y
        const screw=result.screws.find(s=>distance>=s.centre-s.length/2&&distance<=s.centre+s.length/2)
        if(!screw)continue
        const local=point.applyMatrix4(screwMatrix(sample,screw,side).invert())
        const radius=Math.hypot(local.x,local.z)
        if(radius<=profile.root||radius>=profile.tip)continue
        const step=2*Math.PI/screw.starts
        const angle=Math.atan2(-local.x,local.z)-sample.contact.phaseAt(distance)
        const relative=angle-step*Math.floor(angle/step+.5)
        const pitch=sample.contact.speedAt(distance)/(2*Math.PI*p('launcherMassDriverScrewRevolutionsPerSecond')*profile.tip)
        const half=screwProfileFaceAngle(profile,radius,pitch,1)
        assert.ok(Math.abs(relative)>=half-.00005/radius,`Pad vertex ${i} penetrates the flight`)
      }
    }
  }finally{dispose(result)}
})

test('rewinding reproduces the same geometry and each returned resource has independent ownership', () => {
  const time = (playback.motion.brakingStartTime + playback.motion.screwEndTime) / 2
  const first = make(playback.atTime(time, middle))
  const other = make(playback.atTime(playback.motion.horizontalTime / 2, middle))
  const rewind = make(playback.atTime(time, middle))
  try {
    assert.deepEqual(first.padGeometry.getAttribute('position').array, rewind.padGeometry.getAttribute('position').array)
    for (const key of ['padRadius', 'padY', 'padAngle', 'padTwist']) assert.equal(first[key], rewind[key])
    assert.equal(first.screws.length, rewind.screws.length)
    for (let index = 0; index < first.screws.length; index++) {
      assert.deepEqual(first.screws[index].geometry.getAttribute('position').array,
        rewind.screws[index].geometry.getAttribute('position').array)
    }
    assert.notEqual(first.padGeometry, rewind.padGeometry)
    let disposed = 0
    const resources = [first, other, rewind].flatMap(result => [result.padGeometry, ...result.screws.map(screw => screw.geometry)])
    for (const geometry of resources) geometry.addEventListener('dispose', () => disposed++)
    dispose(first); dispose(other); dispose(rewind)
    assert.equal(disposed, resources.length)
  }
  catch (error) { dispose(first); dispose(other); dispose(rewind); throw error }
})

test('a window crossing a real production thread-count transition is split into matching screw sections', () => {
  const changed = structuredClone(params)
  changed.launcherMassDriver2InitialVelocity.value = changed.launcherMassDriver1InitialVelocity.value
  playback = createGrapplerLaunchPlayback(changed)
  let result
  try {
    const transition = playback.threadLayout.steps.find(step => Number.isFinite(step.distance) && step.distance > playback.screwStartDistance + 1)
    assert.ok(transition)
    const state = screwStateAtDistance(playback.motion, transition.distance)
    const sample = playback.atTime(state.t, 0)
    result = make(sample)
    assert.ok(result.screws.length >= 2)
    assert.notEqual(result.screws[0].starts, result.screws.at(-1).starts)
    near(result.screws.reduce((sum, screw) => sum + screw.length, 0), sample.screwWindow.length)
    for (const screw of result.screws) assert.equal(screw.starts, playback.threadLayout.startsAt(screw.centre))
  }
  finally { if (result) dispose(result); playback = createGrapplerLaunchPlayback(params) }
})
