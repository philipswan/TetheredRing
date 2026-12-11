import assert from 'node:assert/strict'
/* global window */
export default async function ({ page }) {
  const report = await page.evaluate(async () => {
    const { app } = window.tetheredRing
    const control = app.gui.gui.controllersRecursive().find(c => c.property === 'visualExaggerationX')
    if (!control || control.parent._title !== 'Rendering') throw new Error('Missing Rendering slider')
    app.shots.pause(); app.clock.paused = true
    const report = []
    for (const x of [80, 1, 100, 80]) {
      control.setValue(x)
      app.shots.jumpToSimTime(0); app.step(0)
      const launch = app.launchSystem
      const radius = app.d.launcherVisualRadiusScale.value, length = app.d.launcherVisualLengthScale.value
      if (Math.abs(radius - (1 + 999 * (x - 1) / 79)) > 1e-9) throw new Error('Wrong radial scale')
      if (Math.abs(length - (1 + 899 * (x - 1) / 79)) > 1e-9) throw new Error('Wrong length scale')
      if (!launch.queueInfrastructure || launch.queueInfrastructure.tubeLength <= 0) throw new Error('No entrance extension')
      if (Math.abs(launch.spaceportStation.captureSled.layout.trackRadius - 3.5 * radius) > 1e-9) throw new Error('Stale station geometry')
      const panels = launch.spaceportStation.root.getObjectByName('spaceportSolarPanels')
      const expectedPanels = Math.max(1, Math.floor(Math.max(12, 12 * 900 / length) * launch.spaceportMission.stationLength / 110000))
      if (!panels?.isInstancedMesh || panels.count !== expectedPanels) throw new Error('Incorrect solar panel count')
      report.push({ x, radius, length, panels: panels.count, extension: launch.queueInfrastructure.tubeLength })
    }
    return report
  })
  assert.equal(report.length, 4)
  console.log(JSON.stringify(report))
}
