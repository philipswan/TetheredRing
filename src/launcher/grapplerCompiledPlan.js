import { GrapplerLatticePlan } from './grapplerLattice.js'

// Transfer only the final motion, not the planner's large caches or closures.
// Every grid step is evaluated using the production planner; equal adjacent
// motions share one record. pose() still evaluates continuous hop motion.
export function compileGrapplerPlan(plan, endTime, onProgress = () => {}) {
  const count = plan.samplesAt(0).length
  const last = Math.ceil(endTime / plan.grid) + 1
  const slots = []
  for (let i = 0; i < count; i++) {
    const records = []
    let previous
    for (let k = 0; k <= last; k++) {
      const m = plan.motion(i, k)
      const fields = m.park ? [0, 0, 0, 0, 0] : m.hold !== undefined
        ? [1, m.hold, 0, 0, 0]
        : [2, m.hop[0] ?? NaN, m.hop[1] ?? NaN, m.start, m.end]
      if (!previous || fields.some((value, j) => !Object.is(value, previous[j]))) {
        records.push(k, ...fields)
        previous = fields
      }
    }
    slots.push(new Float64Array(records))
    onProgress('Preparing playback', 0.75 + 0.15 * (i + 1) / count)
  }
  return { end: plan.end, holdLimit: plan.holdLimit, switchoverTime: plan.switchoverTime,
    fastestDrift: plan.fastestDrift, slots }
}

export function restoreGrapplerPlan(data) {
  const plan = new GrapplerLatticePlan(() => { throw new Error('Compiled plans do not sample geometry') }, data.end, data)
  plan.motion = (i, k) => {
    const records = data.slots[i]
    let lo = 0, hi = records.length / 6 - 1
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (records[mid * 6] <= k) lo = mid
      else hi = mid - 1
    }
    const j = lo * 6
    if (records[j + 1] === 0) return { park: true }
    if (records[j + 1] === 1) return { hold: records[j + 2] }
    return { hop: [Number.isNaN(records[j + 2]) ? null : records[j + 2],
      Number.isNaN(records[j + 3]) ? null : records[j + 3]], start: records[j + 4], end: records[j + 5] }
  }
  return plan
}
