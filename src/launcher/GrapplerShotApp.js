import { ShotController } from '../shots/ShotController.js'
import { ShotSidebar } from '../ui/ShotSidebar.js'
import { KEY_BINDINGS, installKeyboardShortcuts } from '../input/KeyboardShortcuts.js'

// The isolated local-coordinate scene supplies the same shot/capture interface as App.
export function installGrapplerShotControls(view, store, container) {
  const { camera, controls, renderer, scene, clock, state } = view
  const pixelRatio = () => Math.min(window.devicePixelRatio, 2)
  const cameraRig = {
    controls, tracker: { type: null },
    getState: () => ({
      position: camera.position.toArray(), target: controls.target.toArray(),
      up: camera.up.toArray(), orbitUp: camera.up.toArray(), fov: camera.fov,
    }),
    setState(pose) {
      camera.position.fromArray(pose.position)
      camera.up.fromArray(pose.up)
      controls.target.fromArray(pose.target)
      camera.fov = pose.fov
      camera.updateProjectionMatrix()
      camera.lookAt(controls.target)
      camera.updateMatrixWorld()
    },
    stopTracking() { cameraRig.tracker.type = null },
  }
  const app = {
    scene, renderer, clock, store, camera: cameraRig, camera3d: camera,
    overlays: view.forceChart.overlays,
    presetId: 'grapplerSubsystem', presetParameters: store.snapshot(),
    nonGUIParams: { initialShotDuration: view.launch.endTime },
    planetRadius: 0, sunFollowsDate: false,
    gui: { refresh: () => view.gui.controllersRecursive().forEach(controller => controller.updateDisplay()) },
    getAnimationState: () => ({ grapplerEngineering: { ...state } }),
    setAnimationState(animation) {
      const saved = animation?.grapplerEngineering
      if (!saved) return
      state.nSlots = 1 // Older shots showed one slot and have no display-count field.
      for (const key of Object.keys(state)) {
        if (typeof saved[key] === typeof state[key]) state[key] = saved[key]
      }
      view.rebuild()
    },
    stopInteractiveAnimations() { clock.pause(); cameraRig.stopTracking() },
    applyAllParameters() {
      view.parametersChanged({ pause: false })
      app.nonGUIParams.initialShotDuration = view.launch.endTime
      app.shots.onSceneChanged()
    },
    switchPreset(preset) {
      const url = new URL(window.location.href)
      url.searchParams.set('preset', preset)
      window.location.assign(url)
    },
    setRenderSize(width, height, { pixelRatio: ratio = pixelRatio() } = {}) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(width, height, false)
      view.forceChart.resize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    },
    onResize() {
      if (app.shots?.recordingSize) return
      let width = container.clientWidth, height = container.clientHeight
      const aspect = app.shots?.previewAspect
      if (aspect) {
        if (width / height > aspect) width = Math.round(height * aspect)
        else height = Math.round(width / aspect)
      }
      app.setRenderSize(width, height)
    },
    onResizeAfterRecording() { app.onResize() },
    step() {
      app.shots.beforeStep()
      if (state.time !== clock.time) view.rebuild()
      if (!app.shots.drivesCamera) controls.update()
    },
    prepareRender() {
      scene.updateMatrixWorld(true)
      app.shots.overlay.update(camera)
      view.forceChart.prepareRender(app.shots.busy || !!app.shots.recordingSize)
    },
    render({ prepared = false } = {}) {
      if (!prepared) app.prepareRender()
      renderer.render(scene, camera)
      view.forceChart.render(renderer, clock.time)
    },
    frame(timestamp = performance.now()) {
      if (app.shots.busy) return
      app.shots.tick(timestamp)
      if (state.mode === 'Launch playback' && clock.time === clock.endTime && app.shots.rate > 0 && !app.shots.playingShot) {
        app.shots.pause()
      }
      app.step()
      app.render()
    },
    togglePause() {
      if (app.shots.playing) app.shots.pause()
      else if (state.mode === 'Launch playback') view.play()
      else app.shots.play()
    },
  }
  app.shots = new ShotController(app)
  app.shots.pause()
  view.forceChart.attachApp(app)
  const removeShotListener = app.shots.subscribe(kind => {
    if (kind === 'shot') {
      view.updateForceScale({ start: app.shots.simTimeAt(0), end: app.shots.simTimeAt(app.shots.duration) })
      view.rebuild()
    }
    if (kind === 'mode') {
      clock.paused = !app.shots.playing
      clock.timeScale = app.shots.playbackSpeed
      view.rebuild()
    }
  })
  // Keep the initial shot at launch zero, while opening on a useful loaded pose.
  app.shots.jumpToSimTime(Math.max(0, view.launch.motion.horizontalTime - 0.1))
  view.rebuild()
  app.sidebar = new ShotSidebar(app)
  const bindings = KEY_BINDINGS.filter(binding => binding.help.startsWith('Shot:') || binding.code === 'Space')
  const removeKeys = installKeyboardShortcuts(app, document, bindings)
  app.onResize()
  renderer.setAnimationLoop(timestamp => app.frame(timestamp))
  app.dispose = () => {
    removeShotListener()
    removeKeys()
    app.sidebar.dispose()
    app.shots.flushAutosave()
    app.shots.cancelPick()
    window.removeEventListener('pagehide', app.shots._flushAutosaveOnExit)
    window.removeEventListener('beforeunload', app.shots._flushAutosaveOnExit)
    app.shots.overlay.group.traverse(object => {
      object.geometry?.dispose()
      for (const material of [object.material].flat().filter(Boolean)) material.dispose()
    })
    scene.remove(app.shots.overlay.group)
    app.shots.queue.ready.then(() => app.shots.queue.db?.close())
  }
  return app
}
