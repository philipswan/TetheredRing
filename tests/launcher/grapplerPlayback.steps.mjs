import assert from 'node:assert/strict'
/* global window */

export default async function ({ page, screenshot }) {
  const initial = await page.evaluate(() => {
    const view = window.grapplerEngineering
    return { mode: view.state.mode, time: view.clock.time, paused: view.clock.paused,
      end: view.launch.endTime, screwEnd: view.launch.motion.screwEndTime,
      accelerationEnd: view.launch.motion.horizontalTime,
      count: view.params.adaptiveNutNumGrapplers.value,
      controls: view.gui.controllersRecursive().map(c => c.property),
      sequencing: view.params.adaptiveNutGrapplerSequencingMode.value }
  })
  assert.equal(initial.mode, 'Launch playback')
  assert.equal(initial.time, initial.accelerationEnd - 0.1)
  assert.equal(initial.paused, true)
  assert.ok(initial.end > initial.screwEnd)
  for (const removed of ['playPause', 'restart', 'timeScale', 'time']) assert.ok(!initial.controls.includes(removed))
  assert.ok(initial.controls.includes('adaptiveNutGrapplerSequencingMode'))

  const selection = await page.evaluate(() => {
    const view = window.grapplerEngineering
    const controllers = view.gui.controllersRecursive()
    view.seek(view.launch.motion.horizontalTime / 2)
    const slots = controllers.find(c => c.property === 'slotNumber')
    slots.setValue(1)
    const first = { index: view.snapshot.slotIndex, centre: view.snapshot.screwWindow.centre }
    slots.setValue(view.params.adaptiveNutNumGrapplers.value)
    const last = { index: view.snapshot.slotIndex, centre: view.snapshot.screwWindow.centre }
    slots.setValue(Math.floor(view.params.adaptiveNutNumGrapplers.value / 2) + 1)
    return { first, last }
  })
  assert.equal(selection.first.index, 0)
  assert.equal(selection.last.index, initial.count - 1)
  assert.ok(selection.last.centre > selection.first.centre)

  const sequencing = await page.evaluate(() => {
    const view = window.grapplerEngineering
    const control = view.gui.controllersRecursive().find(c => c.property === 'adaptiveNutGrapplerSequencingMode')
    control.setValue('original')
    const changed = view.params.adaptiveNutGrapplerSequencingMode.value
    control.setValue('originalConstantRate')
    return { changed, restored: view.params.adaptiveNutGrapplerSequencingMode.value }
  })
  assert.deepEqual(sequencing, { changed: 'original', restored: 'originalConstantRate' })

  async function inspectLoadedPhase(braking) {
    const result = await page.evaluate(async braking => {
      const { Vector3 } = await import('/node_modules/three/build/three.module.js')
      const { engineeringFlightFaceAngle } = await import('/src/launcher/grapplerEngineeringProfile.js')
      const view = window.grapplerEngineering, p = key => view.params[key].value
      const base = braking ? view.launch.motion.brakingStartTime + 1 : view.launch.motion.horizontalTime / 2
      for (let step = 0; step < 100; step++) {
        view.seek(base + step * 0.01)
        if (view.snapshot.pose.attached && view.snapshot.faceMix === (braking ? 1 : 0)) break
      }
      const sample = view.snapshot
      if (!sample.pose.attached) throw new Error('No attached inspection pose found')
      view.scene.updateMatrixWorld(true)
      let maximumGap = 0, finite = true
      const turns = (sample.globalTime * p('launcherMassDriverScrewRevolutionsPerSecond')) % 1
      const pads = view.scene.getObjectsByProperty('name', 'engineeringPad')
      for (const pad of pads) {
        const positions = pad.geometry.attributes.position, side = -pad.scale.x
        for (let rib = 0; rib <= 8; rib++) for (const corner of pad.geometry.parameters.contactCorners) {
          const point = pad.localToWorld(new Vector3().fromBufferAttribute(positions,
            rib * pad.geometry.parameters.ringWidth + corner))
          const x = side * (point.x - side * p('launcherMassDriverScrewSidewaysOffset'))
          const z = point.z - p('launcherMassDriverScrewUpwardsOffset')
          const radius = Math.hypot(x, z), distance = sample.distance + sample.slotDistance + point.y
          const phase = sample.contact.phaseAt(distance) + turns * 2 * Math.PI +
            engineeringFlightFaceAngle(view.params, radius, sample.contact.speedAt(distance), braking ? 1 : -1)
          const difference = sample.threadStarts * (Math.atan2(x, z) - phase)
          maximumGap = Math.max(maximumGap, radius * Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference)) / sample.threadStarts))
        }
      }
      view.scene.traverse(object => {
        const positions = object.geometry?.attributes.position
        if (positions) finite &&= positions.array.every(Number.isFinite)
      })
      const screws = view.scene.getObjectsByProperty('name', 'engineeringScrew')
      return { maximumGap, finite, pads: pads.length, screws: screws.length, phase: sample.phase,
        force: view.padEstimates[0].force.length(),
        span: screws.filter(screw => screw.scale.x === 1).reduce((sum, screw) => sum + screw.geometry.parameters.length, 0) }
    }, braking)
    assert.equal(result.pads, 4)
    assert.ok(result.screws >= 2)
    assert.ok(result.finite)
    assert.ok(result.force > 0)
    assert.ok(Math.abs(result.span - 2) < 1e-6, `Preview span ${result.span} m`)
    assert.ok(result.maximumGap < 0.00005, `Animated pad gap ${result.maximumGap} m`)
    await screenshot(braking ? 'playback-brake' : 'playback-drive')
  }
  await inspectLoadedPhase(false)
  await inspectLoadedPhase(true)

  const rewind = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.seek(40)
    const first = { pose: { ...view.snapshot.pose }, position: view.scene.getObjectByName('engineeringPad').position.toArray() }
    view.seek(view.launch.motion.screwEndTime + 0.1)
    const tail = { phase: view.snapshot.phase, attached: view.snapshot.pose.attached }
    view.seek(40)
    return { first, tail, second: { pose: { ...view.snapshot.pose },
      position: view.scene.getObjectByName('engineeringPad').position.toArray() } }
  })
  assert.deepEqual(rewind.first, rewind.second)
  assert.equal(rewind.tail.phase, 'electromagnetic')
  assert.equal(rewind.tail.attached, false)

  const playingFrom = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.shots.setPlaybackSpeed(0.25)
    view.play()
    return view.clock.time
  })
  await page.waitForFunction(time => window.grapplerEngineering.clock.time > time, { timeout: 10000 }, playingFrom)
  const paused = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.pause()
    return { time: view.clock.time, paused: view.clock.paused, rate: view.clock.timeScale }
  })
  assert.equal(paused.paused, true)
  assert.equal(paused.rate, 0.25)
  await page.waitForFunction(time => window.grapplerEngineering.clock.time === time, {}, paused.time)

  const finished = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.seek(view.launch.endTime)
    const end = { phase: view.snapshot.phase, time: view.clock.time, paused: view.clock.paused,
      screws: view.scene.getObjectsByProperty('name', 'engineeringScrew').length }
    view.reset()
    return { end, reset: { time: view.clock.time, paused: view.clock.paused } }
  })
  assert.equal(finished.end.phase, 'stopped')
  assert.equal(finished.end.time, initial.end)
  assert.equal(finished.end.paused, true)
  assert.equal(finished.end.screws, 0)
  assert.deepEqual(finished.reset, { time: 0, paused: true })
}
