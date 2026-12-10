/* global window */
export default async function ({ page }) {
  const report = await page.evaluate(async () => {
    const { app } = window.tetheredRing, startup = window.spaceportStartup
    if (!startup || !startup.tracking || startup.pending !== null || startup.tween || startup.time !== 0) throw new Error('Camera was not locked before animation')
    if (startup.following?.type !== 'launchVehicle' || startup.following.launchIndex !== 0) throw new Error('Camera is not locked to spacecraft zero')
    if (startup.targetGap > 0.001 || startup.upGap > 1e-6) throw new Error(`Initial camera is not prepositioned in the spacecraft frame: ${JSON.stringify(startup)}`)
    if (app.d.trackingMode.value !== 1 || app.d.trackingFollow.value !== 1) throw new Error('Camera is not using full spacecraft-frame tracking')
    if (app.camera3d.quaternion.angleTo(startup.orientation) > 1e-6) throw new Error('Camera rotated during the initial animation frames')
    app.camera.playbackActive = false
    for (let i = 0; i < 180; i++) app.camera.update(app.clock.time, 0, 1 / 60)
    const rotation = startup.orientation.angleTo(app.camera3d.quaternion)
    if (rotation > 1e-6 || app.camera.tweeningActive) throw new Error('Startup camera begins a deferred transition')
    app.shots.jumpToSimTime(0.25); app.step(0)
    const trackedPoint = app.camera.tracker.getPosition(0)
    if (!app.camera.tracking || app.camera.controls.target.distanceTo(trackedPoint) > 0.001) throw new Error('Camera did not remain locked as the spacecraft moved')
    return { trackingBeforeAnimation: startup.tracking, targetGap: startup.targetGap, rotation }
  })
  console.log('Spaceport startup camera:', report)
}
