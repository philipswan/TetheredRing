import { createGrapplerLaunchPlayback } from './grapplerLaunchPlayback.js'
import { compileGrapplerPlan } from './grapplerCompiledPlan.js'
import { sampleGrapplerPeakForce } from './grapplerForceScale.js'
import { sampleGrapplerForceChart } from './grapplerForceChart.js'

let launch, params
self.onmessage = ({ data: { id, type, ...options } }) => {
  try {
    if (type === 'build') {
      params = options.params
      const progress = (label, fraction) => self.postMessage({ id, progress: { label, fraction } })
      progress('Preparing launch', 0)
      launch = createGrapplerLaunchPlayback(params)
      const plan = launch.nut.gripPlan(0)
      plan.onProgress = progress
      // Complete global planning before compiling the per-slot motion records.
      void plan.joinMoves
      const compiled = compileGrapplerPlan(plan, launch.endTime + launch.feederTime, progress)
      progress('Sampling force scale', 0.9)
      const peak = sampleGrapplerPeakForce(params, launch, options.window).maxForce
      progress('Plan ready', 1)
      self.postMessage({ id, result: { compiled, peak } }, compiled.slots.map(slot => slot.buffer))
    } else if (type === 'chart') {
      self.postMessage({ id, result: sampleGrapplerForceChart(params, launch, options.selection) })
    } else if (type === 'peak') {
      self.postMessage({ id, result: sampleGrapplerPeakForce(params, launch, options.window).maxForce })
    }
  } catch (error) {
    self.postMessage({ id, error: error.message })
  }
}
