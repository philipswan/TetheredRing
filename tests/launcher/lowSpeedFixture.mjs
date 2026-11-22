export function lowSpeedFixture({ count, seconds, flights = 4, gap = false, fast = false }) {
  const grid = 1 / 30, lastStep = Math.ceil(seconds / grid), transition = Math.floor(lastStep * 0.6)
  return { grid, lastStep, half: 2, fastestDrift: 1.5, holdLimit: 0.18,
    samplesAt(time) {
      return Array.from({ length: count }, (_, i) => ({
        phase: ((time * (0.8 + i % 3 * 0.15) + i * 0.31) % flights + flights) % flights,
        n: flights, rate: fast && i % 3 === 0 ? 2 : 0.2,
        engageable: !gap || (time > 0.2 && !(i % 2 === 0 && time > seconds * 0.4 && time < seconds * 0.5)),
      }))
    },
    latticeHolds(i) { return [[transition, lastStep, (i % flights) / flights]] },
    raw(i, k) { return k >= transition ? (i % flights) / flights : null },
  }
}
export function normalizedGrips(result) {
  return { ...result, guarantee: Array.from(result.guarantee) }
}
