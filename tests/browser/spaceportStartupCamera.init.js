/* global window */
// Passed to smoke.mjs --init to inspect the initialized camera before animation.
Object.defineProperty(window, 'tetheredRing', {
  configurable: true,
  set(value) {
    Object.defineProperty(window, 'tetheredRing', { configurable: true, writable: true, value });
    const { app } = value;
    const frame = app.camera.tracker.getFrame(0);
    const point = app.camera.tracker.getPosition(0);
    window.spaceportStartup = {
      tracking: app.camera.tracking,
      following: app.shots.following,
      pending: app.pendingInitialTracking,
      tween: app.camera.tweeningActive,
      time: app.clock.time,
      targetGap: point ? app.camera.controls.target.distanceTo(point) : Infinity,
      upGap: frame ? app.camera3d.up.clone().normalize().distanceTo(frame.upward.clone().normalize()) : Infinity,
      orientation: app.camera3d.quaternion.clone(),
    };
    // Hold simulation time fixed while observing the first camera updates.
    app.shots.pause(); app.clock.paused = true;
  },
})
