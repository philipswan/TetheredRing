import assert from 'node:assert/strict'
/* global window, document */

const near = (actual, expected, tolerance = 1e-8) => assert.ok(
  Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`)

export default async function ({ page, screenshot }) {
  const initial = await page.evaluate(() => {
    const view = window.grapplerEngineering
    return { start: view.shots.shot.simulation.startTime, duration: view.shots.duration,
      end: view.launch.endTime, horizontalEnd: view.launch.motion.horizontalTime,
      time: view.clock.time, paused: view.clock.paused, nSlots: view.state.nSlots,
      first: view.state.slotNumber, count: view.params.adaptiveNutNumGrapplers.value,
      peak: view.peakForce, window: view.forceWindow,
      rows: Object.fromEntries([...document.querySelectorAll('.grappler-force-readout [data-newtons]')]
        .map(row => [row.dataset.component, Number(row.dataset.newtons)])) }
  })
  assert.equal(initial.start, 0)
  near(initial.duration, initial.end)
  near(initial.time, initial.horizontalEnd - 0.1)
  assert.equal(initial.paused, true)
  assert.equal(initial.nSlots, 1)
  assert.ok(initial.peak > 0)
  assert.deepEqual(initial.window, { start: 0, end: initial.end })

  const multiple = await page.evaluate(async () => {
    const { Vector3 } = await import('/node_modules/three/build/three.module.js')
    const { engineeringFlightFaceAngle } = await import('/src/launcher/grapplerEngineeringProfile.js')
    const view = window.grapplerEngineering, p = key => view.params[key].value
    view.gui.controllersRecursive().find(controller => controller.property === 'nSlots').setValue(3)
    view.scene.updateMatrixWorld(true)
    const pads = view.scene.getObjectsByProperty('name', 'engineeringPad')
    const screws = view.scene.getObjectsByProperty('name', 'engineeringScrew')
    const reference = (view.snapshots[0].slotDistance + view.snapshots.at(-1).slotDistance) / 2
    let maximumGap = 0, contactVertices = 0
    for (const pad of pads) {
      const sample = view.snapshots.find(snapshot => snapshot.slotIndex === pad.userData.slotIndex)
      if (!sample.pose.attached) continue
      const positions = pad.geometry.getAttribute('position'), side = -pad.scale.x
      const turns = (sample.globalTime * p('launcherMassDriverScrewRevolutionsPerSecond')) % 1
      for (let rib = 0; rib <= 8; rib++) for (const corner of pad.geometry.parameters.contactCorners) {
        const point = pad.localToWorld(new Vector3().fromBufferAttribute(positions,
          rib * pad.geometry.parameters.ringWidth + corner))
        const x = side * (point.x - side * p('launcherMassDriverScrewSidewaysOffset'))
        const z = point.z - p('launcherMassDriverScrewUpwardsOffset')
        const radius = Math.hypot(x, z), distance = sample.distance + reference + point.y
        const phase = sample.contact.phaseAt(distance) + turns * 2 * Math.PI +
          engineeringFlightFaceAngle(view.params, radius, sample.contact.speedAt(distance), sample.faceMix === 1 ? 1 : -1)
        const difference = sample.threadStarts * (Math.atan2(x, z) - phase)
        maximumGap = Math.max(maximumGap,
          radius * Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference)) / sample.threadStarts))
        contactVertices++
      }
    }
    const forces = view.padEstimates.map(estimate => estimate.contactForce.toArray())
    const arrows = view.scene.getObjectsByProperty('name', 'engineeringForce').map(arrow => ({
      ...arrow.userData, origin: arrow.position.toArray(), length: arrow.cone.position.y,
    }))
    return { first: view.state.slotNumber, count: view.state.nSlots, snapshots: view.snapshots.map(sample => sample.slotIndex),
      pads: pads.map(pad => ({ slot: pad.userData.slotIndex, origin: pad.position.toArray() })),
      screwCount: screws.length,
      screwSpan: screws.filter(screw => screw.scale.x === 1).reduce((sum, screw) => sum + screw.geometry.parameters.length, 0),
      spacing: p('adaptiveNutGrapplerLength') / p('adaptiveNutNumGrapplers'), maximumGap, contactVertices,
      forces, arrows, peak: view.peakForce,
      rows: Object.fromEntries([...document.querySelectorAll('.grappler-force-readout [data-newtons]')]
        .map(row => [row.dataset.component, Number(row.dataset.newtons)])),
      title: document.querySelector('.grappler-force-readout').firstElementChild.textContent }
  })
  assert.equal(multiple.count, 3)
  assert.equal(multiple.first, initial.first)
  assert.deepEqual(multiple.snapshots, [initial.first - 1, initial.first, initial.first + 1])
  assert.equal(multiple.pads.length, 12)
  for (const slot of multiple.snapshots) assert.equal(multiple.pads.filter(pad => pad.slot === slot).length, 4)
  assert.equal(multiple.screwCount, 2, 'Adjacent slots share a single screw section on each side')
  near(multiple.screwSpan, 2 + 2 * multiple.spacing, 1e-6)
  assert.ok(multiple.contactVertices > 0)
  assert.ok(multiple.maximumGap < 0.00005, `Multi-slot pad contact gap ${multiple.maximumGap} m`)
  assert.equal(multiple.peak, initial.peak, 'Adding displayed slots must preserve force scaling')
  assert.match(multiple.title, /per loaded pad/)
  assert.deepEqual(multiple.rows, initial.rows)
  for (const component of ['total', 'x', 'y', 'z']) {
    const arrows = multiple.arrows.filter(arrow => arrow.component === component)
    const expectedForces = multiple.forces.map(force => component === 'total' ? force :
      force.map((value, index) => index === { x: 0, y: 1, z: 2 }[component] ? value : 0))
    assert.equal(arrows.length, expectedForces.filter(force => Math.hypot(...force) > 1e-9).length)
    const nonzero = expectedForces.map((force, index) => ({ force, index })).filter(({ force }) => Math.hypot(...force) > 1e-9)
    for (const [index, arrow] of arrows.entries()) {
      const expected = nonzero[index]
      assert.deepEqual(arrow.force, expected.force)
      assert.deepEqual(arrow.origin, multiple.pads[expected.index].origin)
      near(arrow.length, 2 * Math.hypot(...expected.force) / initial.peak)
    }
  }
  await screenshot('three-slots-loaded')
  const controlled = await page.evaluate(() => {
    const view = window.grapplerEngineering
    const mode = view.gui.controllersRecursive().find(control => control.property === 'mode')
    mode.setValue('Controlled load')
    const pads = view.scene.getObjectsByProperty('name', 'engineeringPad')
    const result = { pads: pads.length, slots: [...new Set(pads.map(pad => pad.userData.slotIndex))],
      longitudinalPositions: [...new Set(pads.map(pad => pad.position.y))],
      estimates: view.padEstimates.length, peak: view.peakForce }
    mode.setValue('Launch playback')
    return result
  })
  assert.equal(controlled.pads, 12)
  assert.equal(controlled.estimates, 12)
  assert.deepEqual(controlled.slots, multiple.snapshots)
  assert.equal(controlled.longitudinalPositions.length, 3)
  assert.equal(controlled.peak, initial.peak)

  const clamped = await page.evaluate(() => {
    const view = window.grapplerEngineering
    const controller = view.gui.controllersRecursive().find(control => control.property === 'slotNumber')
    controller.setValue(view.params.adaptiveNutNumGrapplers.value)
    return { first: view.state.slotNumber, maximum: controller._max, slots: view.snapshots.map(sample => sample.slotIndex) }
  })
  assert.equal(clamped.first, initial.count - 2)
  assert.equal(clamped.maximum, initial.count - 2)
  assert.deepEqual(clamped.slots, [initial.count - 3, initial.count - 2, initial.count - 1])

  const restored = await page.evaluate(() => {
    const view = window.grapplerEngineering, controllers = view.gui.controllersRecursive()
    controllers.find(control => control.property === 'slotNumber').setValue(5)
    view.seek(40)
    const seekPeak = view.peakForce
    const saved = JSON.parse(JSON.stringify(view.shots.createShotNow('Three stored grappler slots')))
    controllers.find(control => control.property === 'nSlots').setValue(1)
    controllers.find(control => control.property === 'slotNumber').setValue(1)
    view.shots.loadShot(saved)
    view.shotApp.step()
    return { seekPeak, saved: saved.simulation.animationState.grapplerEngineering.nSlots,
      count: view.state.nSlots, first: view.state.slotNumber, time: view.clock.time,
      pads: view.scene.getObjectsByProperty('name', 'engineeringPad').length }
  })
  assert.equal(restored.seekPeak, initial.peak, 'Seeking must preserve the current shot-window scale')
  assert.equal(restored.saved, 3)
  assert.equal(restored.count, 3)
  assert.equal(restored.first, 5)
  assert.equal(restored.time, 40)
  assert.equal(restored.pads, 12)

  const windows = await page.evaluate(() => {
    const view = window.grapplerEngineering, shots = view.shots
    const capture = () => ({ window: view.forceWindow, peak: view.peakForce, duration: shots.duration,
      mappedStart: shots.simTimeAt(0), mappedEnd: shots.simTimeAt(shots.duration) })
    shots.setStartTime(view.launch.motion.horizontalTime / 3)
    shots.setDuration(0.12)
    const drive = capture()
    view.seek(view.launch.motion.horizontalTime - 1)
    const seekPeak = view.peakForce
    shots.setStartTime(view.launch.motion.brakingStartTime + 1)
    const brake = capture()
    shots.setPlayhead(0)
    shots.addKeyframe()
    shots.setKeyframeProps(0, { speed: 2 })
    const warped = capture()
    return { drive, seekPeak, brake, warped }
  })
  for (const state of [windows.drive, windows.brake, windows.warped]) {
    near(state.window.start, state.mappedStart)
    near(state.window.end, state.mappedEnd)
    assert.ok(state.peak > 0)
  }
  assert.ok(windows.drive.peak < initial.peak, 'A short early-drive shot should use a smaller peak than the entire launch')
  assert.equal(windows.seekPeak, windows.drive.peak)
  assert.notEqual(windows.brake.peak, windows.drive.peak, 'Changing the shot window must recompute its peak')
  near(windows.warped.window.end - windows.warped.window.start, 2 * windows.warped.duration)
  assert.ok(windows.warped.window.end > windows.brake.window.end, 'Keyframe time speed must change the sampled simulation range')

  const tail = await page.evaluate(() => {
    const view = window.grapplerEngineering, shots = view.shots
    shots.clearKeyframes()
    shots.setStartTime((view.launch.motion.screwEndTime + view.launch.endTime) / 2)
    shots.setDuration(0.1)
    view.seek(shots.simTimeAt(shots.duration / 2))
    return { peak: view.peakForce, phase: view.snapshot.phase,
      arrows: view.scene.getObjectsByProperty('name', 'engineeringForce').length,
      rows: [...document.querySelectorAll('.grappler-force-readout [data-newtons]')].map(row => Number(row.dataset.newtons)) }
  })
  assert.equal(tail.peak, 0)
  assert.equal(tail.phase, 'electromagnetic')
  assert.equal(tail.arrows, 0)
  assert.deepEqual(tail.rows, [0, 0, 0, 0])
  await screenshot('three-slots-electromagnetic')
}
