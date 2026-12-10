// npm run smoke -- --steps tests/browser/defaultRuapehu.steps.mjs --out smoke-ruapehu.png
export default async ({ page, screenshot }) => {
  await page.waitForFunction(() => globalThis.tetheredRing?.app?.launchSystem?.launchRampCurve?.[0])
  const result = await page.evaluate(async () => {
    const app = globalThis.tetheredRing.app
    app.renderer.setAnimationLoop(null)
    const tram = await import('/src/utils/tram.js')
    const curve = app.launchSystem.launchRampCurve[0], rows = []
    for (let i = 0; i <= 200; i++) {
      const point = curve.getPoint(i / 200)
      const geo = tram.ecefToGeodetic(point.x, point.y, point.z, app.planetSpec.ellipsoid)
      const terrain = await app.planet.fixedGroundHeight(geo.lat, geo.lon)
      if (terrain === null) throw new Error('Ruapehu terrain data unavailable')
      rows.push({ fraction: i / 200, ...geo, terrain })
    }
    const exit = rows.at(-1)
    if (Math.abs(exit.lat + 39.281) > 1e-5 || Math.abs(exit.lon - 175.575) > 1e-5 || Math.abs(exit.alt - 2700) > 1) {
      throw new Error(`Default launcher exit missed Ruapehu: ${JSON.stringify(exit)}`)
    }
    const upper = rows.filter(row => row.alt > 1000)
    const rms = Math.sqrt(upper.reduce((sum, row) => sum + (row.alt - row.terrain) ** 2, 0) / upper.length)
    if (rms > 350) throw new Error(`Upper ramp no longer fits Ruapehu: ${rms} m RMS`)
    const world = (lat, lon, alt) => {
      const p = tram.geodeticToECEF(lat, lon, alt, app.planetSpec.ellipsoid)
      return app.planetCoordSys.localToWorld(curve.getPoint(1).set(p.x, p.y, p.z))
    }
    const position = world(-39.39, 175.35, 9000), target = world(-39.27, 175.48, 1800)
    const up = target.clone().sub(app.planetCoordSys.getWorldPosition(target.clone())).normalize()
    app.camera.setState({ position: position.toArray(), target: target.toArray(), up: up.toArray() })
    app.renderer.setAnimationLoop(() => app.frame())
    return { exit, acceleration: app.store.get('launchVehicleRampUpwardAcceleration'), rampLength: curve.getLength(), upperRampRms: rms }
  })
  console.log(JSON.stringify(result))
  await new Promise(resolve => setTimeout(resolve, 8000))
  await screenshot('mountain')
}
