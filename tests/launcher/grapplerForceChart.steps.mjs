import assert from 'node:assert/strict'
/* global window, document */

export default async function ({ page, screenshot }) {
  const initial = await page.evaluate(async () => {
    const view = window.grapplerEngineering, forceChart = view.forceChart
    await forceChart.ready
    view.shotApp.render()
    return { visible: forceChart.chart.visible, start: forceChart.chart.minX, end: forceChart.chart.maxX,
      expectedStart: 0, expectedEnd: view.launch.endTime,
      curves: forceChart.chart.curveInfo.map(curve => ({ name: curve.name, units: curve.units, color: curve.color,
        start: curve.points[0].x, end: curve.points.at(-1).x })),
      count: forceChart.data.points.length, cursor: forceChart.chart.cursor.visible,
      acceleration: forceChart.data.points.some(point => point.time < view.launch.motion.brakingStartTime && point.total > 0),
      deceleration: forceChart.data.points.some(point => point.time > view.launch.motion.brakingStartTime && point.total > 0),
      firstSlot: forceChart.data.firstSlot,
      peak: view.peakForce,
      choices: forceChart.controls.choices().map(curve => curve.name),
      chartControl: view.gui.controllersRecursive().some(control => control.property === 'showXYChart'),
      reactionControl: view.gui.controllersRecursive().some(control => control.property === 'showReaction') }
  })
  assert.equal(initial.visible, true)
  assert.equal(initial.chartControl, true)
  assert.equal(initial.reactionControl, false)
  assert.equal(initial.start, initial.expectedStart)
  assert.equal(initial.end, initial.expectedEnd)
  assert.equal(initial.cursor, true, 'The full-launch chart includes the initial acceleration playhead')
  assert.equal(initial.acceleration, true, 'Acceleration forces must be sampled and visible')
  assert.equal(initial.deceleration, true, 'Deceleration forces must remain sampled and visible')
  assert.ok(initial.count > 1000)
  assert.deepEqual(initial.choices, ['|F|', '|Fx|', '|Fy|', '|Fz|'])
  assert.deepEqual(initial.curves.map(curve => curve.color), ['#ffdd66', '#ff8877', '#88ee99', '#66ccff'])
  for (const curve of initial.curves) {
    assert.equal(curve.units, 'kN')
    assert.equal(curve.start, initial.start)
    assert.equal(curve.end, initial.end)
  }

  const matches = await page.evaluate(() => {
    const view = window.grapplerEngineering, chart = view.forceChart
    const points = chart.data.points
    const data = chart.data, ready = chart.ready
    return [false, true].map(braking => {
      const sample = points.find(point => point.total > 0 &&
        (braking ? point.time > view.launch.motion.brakingStartTime + 0.2
          : point.time > 10 && point.time < view.launch.motion.horizontalTime))
      view.seek(sample.time)
      view.shotApp.render()
      return { sample, cursor: chart.chart.cursor.visible, unchanged: data === chart.data && ready === chart.ready,
        rows: Object.fromEntries([...document.querySelectorAll('.grappler-force-readout [data-newtons]')]
          .map(row => [row.dataset.component, Number(row.dataset.newtons)])) }
    })
  })
  for (const match of matches) {
    assert.equal(match.cursor, true)
    assert.equal(match.unchanged, true, 'Seeking should update the cursor without resampling the force history')
    for (const component of ['total', 'x', 'y', 'z']) {
      assert.ok(Math.abs(match.sample[component] - match.rows[component]) < 1e-5,
        `${component} history must match the instantaneous pad readout during acceleration and deceleration`)
    }
  }
  await screenshot('full-launch-force-chart')

  const selection = await page.evaluate(async () => {
    const view = window.grapplerEngineering, chart = view.forceChart
    const control = view.gui.controllersRecursive().find(control => control.property === 'nSlots')
    const oldReady = chart.ready
    control.setValue(2)
    control.setValue(3)
    await chart.ready
    const group = { nSlots: chart.data.nSlots, firstSlot: chart.data.firstSlot, changed: oldReady !== chart.ready }
    chart.controls.setRange(10, 20)
    const preview = { start: chart.chart.minX, shotStart: view.shots.shot.parameters.chartStartTime,
      forceWindow: view.forceWindow, peak: view.peakForce }
    view.shots.applyChartSettingsToShot()
    const applied = view.shots.shot.parameters.chartStartTime
    chart.fitLaunch()
    chart.controls.renderChoices()
    const choice = chart.controls.list.querySelector('input[data-name="|Fy|"]')
    choice.click()
    const hidden = chart.chart.selectedCurves().map(curve => curve.name)
    choice.click()
    return { group, preview, applied, hidden,
      restored: { start: chart.chart.minX, end: chart.chart.maxX,
        forceWindow: view.forceWindow, peak: view.peakForce } }
  })
  assert.deepEqual(selection.group, { nSlots: 3, firstSlot: initial.firstSlot, changed: true })
  assert.equal(selection.preview.shotStart, initial.start, 'Preview edits must preserve the saved shot baseline')
  assert.deepEqual(selection.preview.forceWindow, { start: 10, end: 20 })
  assert.ok(selection.preview.peak > 0 && selection.preview.peak < initial.peak,
    'An acceleration-only chart range must use its smaller local force peak')
  assert.equal(selection.applied, selection.preview.start)
  assert.deepEqual(selection.hidden, ['|F|', '|Fx|', '|Fz|'])
  assert.deepEqual(selection.restored.forceWindow, { start: initial.start, end: initial.end })
  assert.deepEqual({ start: selection.restored.start, end: selection.restored.end },
    { start: initial.start, end: initial.end })
  assert.equal(selection.restored.peak, initial.peak)

  const capture = await page.evaluate(async () => {
    const view = window.grapplerEngineering, chart = view.forceChart, app = view.shotApp
    // The UI toggle must remove the WebGL overlay as well as its interaction targets.
    const show = view.gui.controllersRecursive().find(control => control.property === 'showXYChart')
    const readPixel = () => {
      app.render()
      const rect = chart.overlays.chartRect, gl = view.renderer.getContext(), pixel = new Uint8Array(4)
      gl.readPixels(Math.round(rect.x + 12), Math.round(chart.overlays.height - rect.y - 12), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      return [...pixel]
    }
    const visiblePixel = readPixel()
    show.setValue(false)
    const hiddenPixel = readPixel(), controlsHidden = chart.controls.root.hidden
    show.setValue(true)
    view.gui.controllersRecursive().find(control => control.property === 'nSlots').setValue(2)
    // Start capture before the debounce fires: even a no-terrain-wait recording
    // must synchronously complete the requested chart data before its first frame.
    let frame
    await view.shots.runFixedStep({ width: 640, height: 480, fps: 1, waitForTerrain: false,
      perFrame: index => index === 0 ? view.shots.jumpToSimTime(view.launch.motion.brakingStartTime + 1) : false,
      progressLabel: () => 'Grappler chart capture',
      afterFrame(index, canvas) {
        const ctx = canvas.getContext('2d'), rect = chart.overlays.chartRect
        frame = { ready: chart.sampledSource === chart.source, nSlots: chart.data.nSlots,
          width: canvas.width, height: canvas.height,
          pixel: [...ctx.getImageData(Math.round(rect.x + 12), Math.round(rect.y + 12), 1, 1).data],
          controlsHidden: chart.controls.root.hidden }
      } })
    return { visiblePixel, hiddenPixel, controlsHidden, frame,
      restoredSize: [chart.overlays.width, chart.overlays.height],
      viewport: [view.renderer.domElement.width, view.renderer.domElement.height] }
  })
  assert.notDeepEqual(capture.visiblePixel, capture.hiddenPixel, 'Force chart must be part of the WebGL output')
  assert.equal(capture.controlsHidden, true, 'Hiding the chart must hide its interaction targets')
  assert.equal(capture.frame.ready, true, 'First captured frame must contain the requested force data')
  assert.equal(capture.frame.nSlots, 2)
  assert.deepEqual([capture.frame.width, capture.frame.height], [640, 480])
  assert.equal(capture.frame.pixel[3], 255)
  assert.equal(capture.frame.controlsHidden, true, 'Capture must hide chart interaction targets')
  assert.deepEqual(capture.restoredSize, capture.viewport)
}
