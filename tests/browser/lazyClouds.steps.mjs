/* global window */
import assert from 'node:assert/strict'

export default async function ({page}) {
  await page.waitForFunction(() => !!window.tetheredRing?.app?.sidebar, {timeout: 180000})
  console.log('Startup resources:', JSON.stringify(await page.evaluate(() => ({elapsedMs: performance.now(), slowest: performance.getEntriesByType('resource').sort((a,b) => b.duration-a.duration).slice(0,8).map(r => ({path: new URL(r.name).pathname, ms: Math.round(r.duration)}))}))))
  const result = await page.evaluate(() => {
    const app = window.tetheredRing.app
    const disabledInitially = !app.d.showClouds.value && !app.clouds
    const params = app.d
    params.showClouds.value = true
    app.parameterHandlers().adjustClouds(params)
    const instance = app.clouds
    const enabled = !!instance?.enabled
    const correctQuality = instance?.resolution === app.quality.preset.clouds
    params.showClouds.value = false
    app.parameterHandlers().adjustClouds(params)
    const disabled = !app.clouds.enabled
    params.showClouds.value = true
    app.parameterHandlers().adjustClouds(params)
    const reused = app.clouds === instance && app.clouds.enabled
    params.showClouds.value = false
    app.parameterHandlers().adjustClouds(params)
    return {disabledInitially, enabled, correctQuality, disabled, reused}
  })
  for (const [name, passed] of Object.entries(result)) assert.equal(passed, true, name)
  console.log('Lazy cloud checks:', JSON.stringify(result))
}
