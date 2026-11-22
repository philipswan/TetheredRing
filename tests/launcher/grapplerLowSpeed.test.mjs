import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lowSpeedGrips } from '../../src/launcher/grapplerLowSpeed.js'
import { lowSpeedFixture, normalizedGrips } from './lowSpeedFixture.mjs'

// Captured from the uncached planner before this optimization. These cover
// overlapping opportunities, occupied slots, landing restrictions, ties, and a
// handover beyond the first 10-second horizon (the cache survives horizon growth).
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/lowSpeedGrips.json', import.meta.url)))
for (const { options, expected } of fixtures) {
  test(`candidate caching preserves the complete grip plan: ${JSON.stringify(options)}`, () => {
    assert.deepEqual(normalizedGrips(lowSpeedGrips(lowSpeedFixture(options))), expected)
  })
}
