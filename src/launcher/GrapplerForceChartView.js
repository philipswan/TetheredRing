import { Overlays } from '../scene/Overlays.js'
import { ChartControls } from '../ui/ChartControls.js'
import { track } from '../core/PendingWork.js'
import { sampleGrapplerForceChart } from './grapplerForceChart.js'

const curves = [
  ['total', '|F|', '#ffdd66', []], ['x', '|Fx|', '#ff8877', [8, 4]],
  ['y', '|Fy|', '#88ee99', [2, 4]], ['z', '|Fz|', '#66ccff', [10, 4, 2, 4]],
]

// The isolated scene shares the normal XY chart, layout controls and video overlay.
// Only its data source and initial time window differ from launch telemetry.
export class GrapplerForceChartView {
  constructor(store, gui, container, launch, rangeChanged = null, savedParameters = {}) {
    Object.assign(this, { store, gui, container, launch, rangeChanged })
    this.domain = { start: 0, end: launch.endTime }
    for (const [key, value] of Object.entries({
      showXYChart: true, launcherXyChartMaxT: launch.endTime,
      chartStartTime: this.domain.start, chartEndTime: this.domain.end,
      chartLeft: 32, chartTop: 60, chartWidth: 43, chartHeight: 37,
      chartGroupByUnits: true, chartHiddenCurves: '[]',
    })) {
      // App has already restored any explicit settings from a copied view.
      if (!Object.hasOwn(savedParameters, key)) store.set(key, value)
    }
    store.derive()
    this.overlays = new Overlays(container.clientWidth, container.clientHeight)
    this.chart = this.overlays.xyChart
    this.chart.title = 'PAD FORCES'
    this.chart.emptyMessage = 'Sampling force history…'
    this.overlays.configureChart(store.derived)
    this.folder = gui.addFolder('Chart')
    this.folder.add(store.values, 'showXYChart').name('Show chart').onChange(() => this.applySettings())
    this.folder.add({ fit: () => this.fitLaunch() }, 'fit').name('Fit full launch')
    this.ready = Promise.resolve()
  }

  attachApp(app) {
    const chartApp = { store: this.store, overlays: this.overlays, renderer: app.renderer, shots: app.shots,
      gui: { folder: () => this.folder, dispatch: () => this.applySettings(), refresh: () => this.refreshGui() } }
    this.controls = new ChartControls(chartApp, { series: [], fitRange: () => this.domain,
      rangeChanged: ({ start, end }) => this.rangeChanged?.({ start, end }),
      help: 'Mean force magnitudes across the displayed pads. Detached pads contribute zero. Colors match the force arrows; time is measured from launch start.' })
    this.folder.add({ apply: () => app.shots.applyChartSettingsToShot() }, 'apply').name('Apply chart settings to shot')
  }

  refreshGui() {
    for (const controller of this.gui.controllersRecursive()) controller.updateDisplay()
  }

  applySettings() {
    this.store.derive()
    this.overlays.configureChart(this.store.derived)
    this.controls?.refresh()
    this.refreshGui()
    this.requestRender?.()
    if (this.source && this.sampledSource !== this.source) this.scheduleSample()
  }

  fitLaunch() {
    if (this.controls) this.controls.setRange(this.domain.start, this.domain.end)
    else {
      this.store.set('chartStartTime', this.domain.start)
      this.store.set('chartEndTime', this.domain.end)
      this.applySettings()
    }
  }

  update(launch, state) {
    if (this.source?.launch === launch && this.source.firstSlot === state.slotNumber - 1 &&
        this.source.nSlots === state.nSlots) return
    if (launch !== this.launch) {
      const follow = this.store.get('chartStartTime') === this.domain.start &&
        this.store.get('chartEndTime') === this.domain.end
      this.launch = launch
      this.domain = { start: 0, end: launch.endTime }
      this.store.set('launcherXyChartMaxT', launch.endTime)
      if (follow) {
        this.store.set('chartStartTime', this.domain.start)
        this.store.set('chartEndTime', this.domain.end)
      }
      this.store.derive()
    }
    this.overlays.configureChart(this.store.derived)
    this.source = { launch, firstSlot: state.slotNumber - 1, nSlots: state.nSlots }
    const slots = state.nSlots === 1 ? `slot ${state.slotNumber}` : `slots ${state.slotNumber}–${state.slotNumber + state.nSlots - 1}`
    this.chart.subtitle = `Mean magnitude · ${slots} · launch time`
    this.chart.emptyMessage = 'Sampling force history…'
    this.chart.clearCurves()
    this.scheduleSample()
  }

  cancelSample() {
    this.sampleVersion = (this.sampleVersion ?? 0) + 1
    clearTimeout(this.timer)
    this.timer = null
    this.resolvePending?.()
    this.resolvePending = null
  }

  scheduleSample() {
    this.cancelSample()
    if (!this.chart.visible) return
    const version = this.sampleVersion
    const source = this.source
    this.ready = track(new Promise((resolve, reject) => {
      this.resolvePending = resolve
      this.runSample = async () => {
        this.timer = null
        try {
          const pending = this.sample?.(source)
          const data = pending ? await pending : sampleGrapplerForceChart(this.store.derived, source.launch, source)
          if (version !== this.sampleVersion) { resolve(); return }
          this.data = data
          this.sampledSource = source
          for (const [key, name, color, dash] of curves) {
            this.chart.addCurve(name, 'kN', this.data.points.map(point => ({ x: point.time, y: point[key] / 1000 })),
              { color, dash })
          }
          this.chart.emptyMessage = 'Choose force curves with Curves…'
          this.controls?.refresh()
          resolve()
        }
        catch (error) {
          if (version !== this.sampleVersion) { resolve(); return }
          this.chart.emptyMessage = `Force history unavailable: ${error.message}`
          this.chart.dirty = true
          reject(error)
        }
        finally { if (version === this.sampleVersion) this.resolvePending = null }
      }
      // Coalesce slot-slider edits; playback and scrubbing never rebuild this data.
      this.timer = setTimeout(this.runSample, 120)
    }))
  }

  prepareRender(recording) {
    if (recording && this.timer !== null && this.timer !== undefined) {
      clearTimeout(this.timer)
      this.runSample()
    }
  }

  resize(width, height) {
    this.overlays.resize(width, height)
    this.controls?.layout()
  }

  render(renderer, time) {
    this.chart.update(time)
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    try {
      renderer.clearDepth()
      this.overlays.render(renderer)
    }
    finally { renderer.autoClear = autoClear }
    this.controls?.layout()
  }

  dispose() {
    this.cancelSample()
    this.controls?.dispose()
    this.chart.dispose()
    this.overlays.scene.clear()
  }
}
