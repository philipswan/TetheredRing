import { SimClock } from '../core/SimClock.js'

function requireFinite(name, value, positive = false) {
  if (!Number.isFinite(value) || (positive && value <= 0)) {
    throw new RangeError(`${name} must be ${positive ? 'positive and ' : ''}finite`)
  }
}

// A bounded launch timeline. Keeping the wall-clock anchor fresh when playback
// changes prevents a seek, pause or background tab from advancing the launch.
export class GrapplerPlaybackClock extends SimClock {
  constructor(endTime) {
    super()
    requireFinite('endTime', endTime, true)
    this.endTime = endTime
    this.pause()
  }

  seek(time) {
    requireFinite('time', time)
    this.setTime(Math.min(this.endTime, Math.max(0, time)))
    this._lastWallTime = null
    if (this.time === this.endTime) this.paused = true
    return this.time
  }

  moveTo(time) {
    const previous = this.time
    this.seek(time)
    this.delta = this.time - previous
    return this.delta
  }

  play() {
    if (this.time === this.endTime) this.seek(0)
    this.paused = false
    this.delta = 0
    this._lastWallTime = null
  }

  pause() {
    this.paused = true
    this.delta = 0
    this._lastWallTime = null
  }

  reset() {
    this.seek(0)
    this.pause()
  }

  setEndTime(endTime) {
    requireFinite('endTime', endTime, true)
    this.endTime = endTime
    this.seek(this.time)
  }

  tick(wallTimeMs) {
    const previous = this.time
    super.tick(wallTimeMs)
    this.time = Math.min(this.endTime, Math.max(0, this.time))
    this.delta = this.time - previous
    if (this.time === this.endTime) {
      this.paused = true
      this._lastWallTime = null
    }
    return this.delta
  }
}
