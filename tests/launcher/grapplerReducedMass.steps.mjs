import assert from 'node:assert/strict'
/* global window, document */

const massKeys = ['launchVehicleEmptyMass', 'launchVehiclePayloadMass', 'launchVehiclePropellantMass']

// Quarter only the spacecraft masses. Auto-sizing stays enabled; sled/nut mass
// and grappler density remain unchanged. Restore all changed inputs in finally.
export default async function ({ page, screenshot }) {
  const baseline = await page.evaluate(keys => {
    const view = window.grapplerEngineering, store = view.shotApp.store
    view.pause()
    return { masses: Object.fromEntries(keys.map(key => [key, store.get(key)])),
      mode: store.get('adaptiveNutGrapplerSequencingMode'),
      count: view.params.adaptiveNutNumGrapplers.value, length: view.params.adaptiveNutBodyLength.value }
  }, massKeys)
  let timerStarted = false
  try {
    const reduced = await page.evaluate(async ({ keys, baseline }) => {
      const view = window.grapplerEngineering, store = view.shotApp.store
      for (const key of keys) store.set(key, baseline.masses[key] * 0.25)
      store.set('adaptiveNutGrapplerSequencingMode', 'originalConstantRate')
      view.parametersChanged()
      await view.forceChart.ready
      return { masses: Object.fromEntries(keys.map(key => [key, store.get(key)])),
        count: view.params.adaptiveNutNumGrapplers.value, length: view.params.adaptiveNutBodyLength.value,
        autoSize: store.get('adaptiveNutAutoSize') }
    }, { keys: massKeys, baseline })
    console.log('Quarter-mass setup:', { baseline, reduced })
    assert.equal(reduced.autoSize, true)
    assert.ok(reduced.count < baseline.count)
    for (const key of massKeys) assert.equal(reduced.masses[key], baseline.masses[key] * 0.25)
    await page.evaluate(() => {
      window.reducedMassTicks = 0
      window.reducedMassTimer = setInterval(() => window.reducedMassTicks++, 50)
      window.grapplerEngineering.gui.controllersRecursive()
        .find(controller => controller.property === 'adaptiveNutGrapplerSequencingMode').setValue('scheduled')
    })
    timerStarted = true
    const started = Date.now()
    while (true) {
      await new Promise(resolve => setTimeout(resolve, 10000))
      const status = await page.evaluate(() => ({
        building: window.grapplerEngineering.buildingPlan, error: window.grapplerEngineering.buildError,
        ticks: window.reducedMassTicks,
        progress: document.querySelector('.grappler-plan-progress div').textContent,
      }))
      console.log(`Quarter-mass build ${Math.round((Date.now() - started) / 1000)}s:`, status)
      assert.equal(status.error, null)
      if (!status.building) break
      assert.ok(Date.now() - started < 300000, 'Quarter-mass build exceeded five minutes')
    }
    const result = await page.evaluate(async () => {
      const view = window.grapplerEngineering
      await view.planningReady
      await view.forceChart.ready
      const support = [20, 60, 100, view.launch.motion.horizontalTime - 1].map(time => {
        view.seek(time)
        return { time, engaged: view.snapshot.engagedSlots, selectedAttached: view.snapshot.pose.attached }
      })
      const tail = view.launch.atTime(view.launch.motion.screwEndTime + 0.1)
      view.seek(60)
      const first = JSON.stringify({ pose: view.snapshot.pose, engaged: view.snapshot.engagedSlots })
      view.seek(20); view.seek(60)
      return { count: view.params.adaptiveNutNumGrapplers.value, support,
        peak: view.peakForce, chartPoints: view.forceChart.data.points.length,
        nonzeroChart: view.forceChart.data.points.some(point => point.total > 0),
        tailEngaged: tail.engagedSlots, tailAllDetached: tail.poses.grapplerPoses.every(pose => !pose.attached),
        deterministicSeek: first === JSON.stringify({ pose: view.snapshot.pose, engaged: view.snapshot.engagedSlots }),
        ticks: window.reducedMassTicks }
    })
    console.log('Quarter-mass Scheduled result:', result)
    assert.ok(result.support.every(point => point.engaged > 0))
    assert.ok(result.support.some(point => point.selectedAttached))
    assert.ok(result.peak > 0)
    assert.ok(result.chartPoints > 500)
    assert.equal(result.nonzeroChart, true)
    assert.equal(result.tailEngaged, 0)
    assert.equal(result.tailAllDetached, true)
    assert.equal(result.deterministicSeek, true)
    assert.ok(result.ticks > 20)
    await screenshot('quarter-mass-engaged')
  } finally {
    const restored = await page.evaluate(async ({ baseline, timerStarted }) => {
      if (timerStarted) clearInterval(window.reducedMassTimer)
      const view = window.grapplerEngineering, store = view.shotApp.store
      for (const [key, mass] of Object.entries(baseline.masses)) store.set(key, mass)
      store.set('adaptiveNutGrapplerSequencingMode', baseline.mode)
      view.parametersChanged()
      await view.forceChart.ready
      return { masses: Object.fromEntries(Object.keys(baseline.masses).map(key => [key, store.get(key)])),
        mode: store.get('adaptiveNutGrapplerSequencingMode'), count: view.params.adaptiveNutNumGrapplers.value,
        length: view.params.adaptiveNutBodyLength.value }
    }, { baseline, timerStarted })
    assert.deepEqual(restored, baseline)
    console.log('Original mass and grappler sizing restored:', restored)
  }
}
