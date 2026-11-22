import test from 'node:test'
import assert from 'node:assert/strict'
import { SimClock } from '../../src/core/SimClock.js'
import { GrapplerPlaybackClock } from '../../src/launcher/GrapplerPlaybackClock.js'

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`)

test('launch playback starts paused at zero and establishes a fresh first-frame timestamp', () => {
  const clock = new GrapplerPlaybackClock(10)
  assert.ok(clock instanceof SimClock)
  assert.equal(clock.time, 0)
  assert.equal(clock.timeScale, 1)
  assert.equal(clock.paused, true)
  assert.equal(clock.tick(1000), 0)
  clock.play()
  assert.equal(clock.tick(2000), 0)
  near(clock.tick(2050), 0.05)
  near(clock.time, 0.05)
})

test('real-time playback applies speed after capping the wall-clock step', () => {
  const clock = new GrapplerPlaybackClock(10)
  clock.timeScale = 2
  clock.play()
  clock.tick(0)
  near(clock.tick(50), 0.1)
  near(clock.tick(10050), 0.2)
  near(clock.time, 0.3)
  assert.equal(clock.tick(10000), 0)
})

test('pause and resume discard wall time accumulated while playback is inactive', () => {
  const clock = new GrapplerPlaybackClock(10)
  clock.play()
  clock.tick(0)
  clock.tick(100)
  clock.pause()
  assert.equal(clock.delta, 0)
  assert.equal(clock.tick(10000), 0)
  near(clock.time, 0.1)
  clock.play()
  assert.equal(clock.tick(20000), 0)
  near(clock.tick(20020), 0.02)
  near(clock.time, 0.12)
})

test('seeking clamps both bounds and resumes without an accumulated wall step', () => {
  const clock = new GrapplerPlaybackClock(10)
  clock.seek(-5)
  assert.equal(clock.time, 0)
  assert.equal(clock.paused, true)
  clock.play()
  clock.tick(0)
  clock.seek(4)
  assert.equal(clock.paused, false)
  assert.equal(clock.delta, 0)
  assert.equal(clock.tick(5000), 0)
  near(clock.tick(5050), 0.05)
  near(clock.time, 4.05)
  clock.seek(15)
  assert.equal(clock.time, 10)
  assert.equal(clock.paused, true)
})

test('the final frame reports only the remaining time and playing again restarts the launch', () => {
  const clock = new GrapplerPlaybackClock(1)
  clock.seek(0.95)
  clock.play()
  clock.tick(0)
  near(clock.tick(100), 0.05)
  assert.equal(clock.time, 1)
  assert.equal(clock.paused, true)
  assert.equal(clock.tick(200), 0)
  clock.play()
  assert.equal(clock.time, 0)
  assert.equal(clock.paused, false)
  assert.equal(clock.tick(300), 0)
  near(clock.tick(350), 0.05)
})

test('fixed-step playback keeps SimClock recording semantics and clamps the final step', () => {
  const clock = new GrapplerPlaybackClock(0.5)
  clock.timeScale = 10
  clock.setFixedStep(0.2)
  clock.play()
  near(clock.tick(0), 0.2)
  near(clock.tick(10000), 0.2)
  near(clock.tick(10001), 0.1)
  assert.equal(clock.time, 0.5)
  assert.equal(clock.paused, true)
  clock.setFixedStep(null)
  clock.play()
  assert.equal(clock.tick(20000), 0)
  near(clock.tick(20010), 0.1)
})

test('shot-driven steps clamp to the launch bounds and report signed seek deltas', () => {
  const clock = new GrapplerPlaybackClock(10)
  assert.equal(clock.moveTo(4), 4)
  assert.equal(clock.moveTo(15), 6)
  assert.equal(clock.time, 10)
  assert.equal(clock.moveTo(3), -7)
  assert.equal(clock.moveTo(-2), -3)
  assert.equal(clock.time, 0)
  assert.throws(() => clock.moveTo(NaN), RangeError)
})

test('rewinding and replaying the same launch timestamps gives the same simulated times', () => {
  const clock = new GrapplerPlaybackClock(10)
  const frames = [1000, 1010, 1040, 1300, 1340]
  const run = () => {
    clock.play()
    return frames.map(timestamp => { clock.tick(timestamp); return clock.time })
  }
  const first = run()
  clock.seek(0)
  assert.deepEqual(run(), first)
  clock.reset()
  assert.equal(clock.time, 0)
  assert.equal(clock.delta, 0)
  assert.equal(clock.paused, true)
  assert.equal(clock.tick(100000), 0)
})

test('changing launch duration preserves playback state except when it reaches the new end', () => {
  const clock = new GrapplerPlaybackClock(10)
  clock.seek(4)
  clock.play()
  clock.setEndTime(6)
  assert.equal(clock.time, 4)
  assert.equal(clock.paused, false)
  assert.equal(clock.tick(5000), 0)
  clock.setEndTime(3)
  assert.equal(clock.time, 3)
  assert.equal(clock.paused, true)
  clock.setEndTime(12)
  assert.equal(clock.time, 3)
  assert.equal(clock.paused, true)
  clock.seek(6)
  clock.play()
  clock.setEndTime(6)
  assert.equal(clock.paused, true)
})

test('invalid durations and nonfinite seek positions are rejected without changing the clock', () => {
  for (const invalid of [0, -1, NaN, Infinity, -Infinity]) {
    assert.throws(() => new GrapplerPlaybackClock(invalid), RangeError)
  }
  const clock = new GrapplerPlaybackClock(10)
  clock.seek(3)
  for (const invalid of [0, -1, NaN, Infinity, -Infinity]) {
    assert.throws(() => clock.setEndTime(invalid), RangeError)
    assert.equal(clock.endTime, 10)
    assert.equal(clock.time, 3)
  }
  for (const invalid of [NaN, Infinity, -Infinity]) {
    assert.throws(() => clock.seek(invalid), RangeError)
    assert.equal(clock.time, 3)
  }
})
