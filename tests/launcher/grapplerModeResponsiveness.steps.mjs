import assert from 'node:assert/strict'
/* global window, requestAnimationFrame */

// A separate task deadline is essential: a timer inside page.evaluate cannot fire
// while synchronous launch planning blocks the browser's main thread.
export default async function ({ page }) {
  const client = await page.createCDPSession()
  await client.send('Profiler.enable')
  const timings = []
  async function check(label, action, argument) {
    console.log(`Checking ${label}`)
    await client.send('Profiler.start')
    let timer
    const evaluation = page.evaluate(action, argument)
    try {
      const result = await Promise.race([
        evaluation,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}: main thread did not respond within 15 seconds`)), 15000) }),
      ])
      timings.push({ label, ...result })
      console.log(JSON.stringify(timings.at(-1)))
    } catch (error) {
      console.log(error.message)
      await client.send('Runtime.terminateExecution')
      await evaluation.catch(() => {})
      const { profile } = await client.send('Profiler.stop')
      const counts = new Map()
      for (const id of profile.samples ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
      console.log('CPU hotspots:', profile.nodes.filter(node => counts.has(node.id))
        .sort((a, b) => counts.get(b.id) - counts.get(a.id)).slice(0, 8)
        .map(node => ({ function: node.callFrame.functionName, url: node.callFrame.url,
          line: node.callFrame.lineNumber + 1, samples: counts.get(node.id) })))
      throw error
    } finally {
      clearTimeout(timer)
    }
    await client.send('Profiler.stop')
  }
  try {
    await page.evaluate(() => window.grapplerEngineering.pause())
    await check('initial force history', async () => {
      const start = performance.now()
      await window.grapplerEngineering.forceChart.ready
      return { elapsedMs: performance.now() - start }
    })
    // Use the small configuration for repeated completion checks. The dedicated
    // grapplerPlanBuild smoke test also cancels a full 704-grappler build.
    await page.evaluate(async () => {
      const view = window.grapplerEngineering
      view.shotApp.store.set('adaptiveNutAutoSize', false)
      view.parametersChanged()
      await view.forceChart.ready
    })
    // Existing playback coverage omitted Scheduled and did not wait for the
    // deferred force-history task, which can freeze the UI after a change returns.
    for (let round = 0; round < 2; round++) {
      for (const mode of ['original', 'originalConstantRate', 'scheduled']) {
        await check(`round ${round + 1}: ${mode}`, async mode => {
          const view = window.grapplerEngineering
          const controller = view.gui.controllersRecursive().find(c => c.property === 'adaptiveNutGrapplerSequencingMode')
          const start = performance.now()
          controller.setValue(mode)
          const changeMs = performance.now() - start
          if (mode === 'scheduled') {
            await view.planningReady
            if (view.buildError) throw new Error(view.buildError)
          }
          await view.forceChart.ready
          const chartMs = performance.now() - start - changeMs
          for (const time of [view.launch.motion.horizontalTime / 2, view.launch.motion.brakingStartTime + 0.1]) {
            view.seek(time)
            if (!Number.isFinite(view.snapshot.speed)) throw new Error('Non-finite playback speed')
          }
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          return { mode: view.params.adaptiveNutGrapplerSequencingMode.value,
            changeMs, chartMs, elapsedMs: performance.now() - start }
        }, mode)
        assert.equal(timings.at(-1).mode, mode)
      }
    }
  } finally {
    await client.detach()
  }
}

