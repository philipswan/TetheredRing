import assert from 'node:assert/strict'
/* global window, document */

export default async function ({ page, screenshot }) {
  const initial = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.sidebar.setCollapsed(false)
    return { sidebar: !!document.querySelector('.shot-sidebar'), paused: !view.shots.playing }
  })
  assert.deepEqual(initial, { sidebar: true, paused: true })

  await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.seek(30)
    view.gui.controllersRecursive().find(c => c.property === 'slotNumber').setValue(5)
    view.shots.newShot()
    document.activeElement?.blur()
  })
  await page.keyboard.press('a')
  await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.shots.setPlayhead(1)
    view.camera.position.set(6, -6, 5)
    view.controls.update()
  })
  await page.keyboard.press('a')
  const keys = await page.evaluate(() => window.grapplerEngineering.shots.keyframes)
  assert.equal(keys.length, 2)
  assert.deepEqual(keys.map(key => key.time), [0, 1])
  assert.notDeepEqual(keys[0].position, keys[1].position)

  await page.keyboard.press('b')
  const camera = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.shots.setPlayhead(0.5)
    view.shotApp.step()
    return { locked: !view.controls.enabled, actual: view.camera.position.toArray(),
      expected: view.shots.poseAt(0.5).position, time: view.clock.time }
  })
  assert.equal(camera.locked, true)
  assert.deepEqual(camera.actual, camera.expected)
  assert.equal(camera.time, 30.5)
  await page.keyboard.press('.')
  await page.keyboard.press(',')
  assert.equal(await page.evaluate(() => window.grapplerEngineering.clock.time), 30.5)
  await page.keyboard.press('b')
  await page.keyboard.press('Space')
  assert.equal(await page.evaluate(() => window.grapplerEngineering.shots.playing), true)
  await page.keyboard.press('Space')
  assert.equal(await page.evaluate(() => window.grapplerEngineering.shots.playing), false)

  const restored = await page.evaluate(() => {
    const view = window.grapplerEngineering
    const launchShot = JSON.parse(JSON.stringify(view.shots.shot))
    const controllers = view.gui.controllersRecursive()
    controllers.find(c => c.property === 'mode').setValue('Controlled load')
    controllers.find(c => c.property === 'phase').setValue('deceleration')
    controllers.find(c => c.property === 'angle').setValue(8)
    const controlledShot = JSON.parse(JSON.stringify(view.shots.createShotNow()))
    view.shots.loadShot(launchShot)
    view.shotApp.step()
    const launch = { mode: view.state.mode, slot: view.state.slotNumber, time: view.clock.time }
    view.shots.loadShot(controlledShot)
    view.shotApp.step()
    const controlled = { mode: view.state.mode, phase: view.state.phase, angle: view.state.angle }
    view.shots.loadShot(launchShot)
    view.shotApp.step()
    return { launch, controlled }
  })
  assert.deepEqual(restored.launch, { mode: 'Launch playback', slot: 5, time: 30 })
  assert.deepEqual(restored.controlled, { mode: 'Controlled load', phase: 'deceleration', angle: 8 })

  const capture = await page.evaluate(async () => {
    const view = window.grapplerEngineering, app = view.shotApp, shots = view.shots
    shots.setViewMode('shot')
    shots.shot.parameterTracks = {
      adaptiveNutArmMaterialDensity: [{ time: 0, value: 7850 }, { time: 1, value: 7900 }],
    }
    shots.play()
    shots.setPlayhead(0.25)
    app.step()
    const tracksKeepPlaying = shots.playing
    shots.pause()
    const frames = []
    await shots.runFixedStep({
      width: 160, height: 90, fps: 4, waitForTerrain: false,
      perFrame(i) {
        if (i === 3) return false
        return shots.setPlayhead(i / 4)
      },
      progressLabel: i => `Grappler test frame ${i}`,
      afterFrame(i, canvas) {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        frames.push({ time: view.clock.time, modelTime: view.state.time,
          width: canvas.width, height: canvas.height,
          camera: view.camera.position.toArray(), expected: shots.poseAt(i / 4).position,
          sum: pixels.reduce((sum, value, index) => sum + (index % 4 === 3 ? 0 : value), 0) })
      },
    })
    return { tracksKeepPlaying, frames, recordingSize: shots.recordingSize,
      aspect: view.camera.aspect, expectedAspect: shots.previewAspect }
  })
  assert.equal(capture.tracksKeepPlaying, true)
  assert.deepEqual(capture.frames.map(frame => frame.time), [30, 30.25, 30.5])
  for (const frame of capture.frames) {
    assert.equal(frame.modelTime, frame.time)
    assert.equal(frame.width, 160)
    assert.equal(frame.height, 90)
    assert.deepEqual(frame.camera, frame.expected)
    assert.ok(frame.sum > 0)
  }
  assert.equal(new Set(capture.frames.map(frame => frame.sum)).size, 3)
  assert.equal(capture.recordingSize, null)
  assert.equal(capture.aspect, capture.expectedAspect)
  await screenshot('shot-camera')
}
