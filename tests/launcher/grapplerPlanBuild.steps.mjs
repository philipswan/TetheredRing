import assert from 'node:assert/strict'
/* global window, document, requestAnimationFrame, cancelAnimationFrame */

export default async function ({ page, screenshot }) {
  await page.evaluate(async () => {
    const v = window.grapplerEngineering
    v.pause()
    const store = v.shotApp.store
    store.set('adaptiveNutAutoSize', false)
    v.parametersChanged()
    await v.forceChart.ready
    window.planFrames = 0
    window.planTimerTicks = 0
    const count = () => { window.planFrames++; window.planFrame = requestAnimationFrame(count) }
    window.planFrame = requestAnimationFrame(count)
    window.planTimer = setInterval(() => window.planTimerTicks++, 50)
  })
  const start = await page.evaluate(() => {
    const v = window.grapplerEngineering
    const control = v.gui.controllersRecursive().find(c => c.property === 'adaptiveNutGrapplerSequencingMode')
    const begin = performance.now()
    control.setValue('scheduled')
    return { elapsed: performance.now() - begin, building: v.buildingPlan,
      visible: !document.querySelector('.grappler-plan-progress').hidden }
  })
  assert.ok(start.elapsed < 1000, `mode handler blocked for ${start.elapsed} ms`)
  assert.equal(start.building, true)
  assert.equal(start.visible, true)
  await page.waitForFunction(() => document.querySelector('.grappler-plan-progress progress').value > 0, { timeout: 30000 })
  await screenshot('building-plan')
  await page.waitForFunction(() => !window.grapplerEngineering.buildingPlan || window.grapplerEngineering.buildError, { timeout: 120000 })
  const result = await page.evaluate(async () => {
    const v = window.grapplerEngineering
    await v.planningReady
    await v.forceChart.ready
    const result = { mode: v.params.adaptiveNutGrapplerSequencingMode.value, error: v.buildError, frames: window.planFrames, ticks: window.planTimerTicks,
      visible: !document.querySelector('.grappler-plan-progress').hidden,
      points: v.forceChart.data.points.length, peak: v.peakForce }
    // Compare main-thread playback from transferred motions against the same
    // launch and production planner evaluated in the worker's force sampler.
    const { sampleGrapplerForceChart } = await import('/src/launcher/grapplerForceChart.js')
    const direct = sampleGrapplerForceChart(v.params, v.launch,
      { firstSlot: v.state.slotNumber - 1, nSlots: v.state.nSlots })
    result.chartMatches = direct.points.every((point, i) =>
      ['time', 'total', 'x', 'y', 'z'].every(key => Math.abs(point[key] - v.forceChart.data.points[i][key]) < 1e-6))
    for (const time of [0, v.launch.motion.horizontalTime / 2, v.launch.motion.brakingStartTime + 0.1, v.launch.endTime]) v.seek(time)
    clearInterval(window.planTimer)
    cancelAnimationFrame(window.planFrame)
    return result
  })
  console.log('Async plan result:', result)
  assert.equal(result.mode, 'scheduled')
  assert.equal(result.error, null)
  assert.ok(result.frames > 20)
  assert.ok(result.ticks > 10)
  assert.equal(result.visible, false)
  assert.ok(result.points > 500)
  assert.ok(Number.isFinite(result.peak) && result.peak >= 0)
  assert.equal(result.chartMatches, true)
  // Start the full 704-grappler build, then replace it while it is still running.
  await page.evaluate(() => {
    const v = window.grapplerEngineering
    v.shotApp.store.set('adaptiveNutAutoSize', true)
    v.parametersChanged()
  })
  await page.waitForFunction(() => document.querySelector('.grappler-plan-progress progress').value > 0, { timeout: 30000 })
  const cancelled = await page.evaluate(async () => {
    const v = window.grapplerEngineering
    const old = v.planningReady
    v.shotApp.store.set('adaptiveNutAutoSize', false)
    const control = v.gui.controllersRecursive().find(c => c.property === 'adaptiveNutGrapplerSequencingMode')
    control.setValue('originalConstantRate')
    await old
    await v.forceChart.ready
    return { building: v.buildingPlan, mode: v.params.adaptiveNutGrapplerSequencingMode.value,
      visible: !document.querySelector('.grappler-plan-progress').hidden, error: v.buildError }
  })
  assert.deepEqual(cancelled, { building: false, mode: 'originalConstantRate', visible: false, error: null })
  await screenshot('plan-ready')
}
