// Consecutive flights pass the nut centre interval seconds apart. Holding
// both at top dead centre requires their mounts to separate at a*interval.
// A chain's actuator speeds add, so constrain both the gap rate and the
// absolute speed of the outer moving carriage relative to the nut.
export function planGrapplerSlides({nominal, minimum, flightFrequency, entrySpeed,
  acceleration, slots, maxSpeed, maxGapSpeed = Infinity, holdTime, transitionTime,
  driveTime, minimumGripTime, hopFlights = 1, switchoverTime = 0, padRimSpeed}) {
  if (!(minimum < nominal && flightFrequency > 0 && acceleration > 0 && maxSpeed > 0 &&
    maxGapSpeed > 0 && entrySpeed > 0 && transitionTime > 0 && holdTime >= 0)) return null
  const stride = Math.max(1, Math.ceil(minimum * flightFrequency / entrySpeed))
  const interval = stride / flightFrequency
  const pitch = entrySpeed * interval
  const flightRate = acceleration * interval
  const half = (slots - 1) / 2
  const clearance = nominal - minimum
  const grip = minimumGripTime + switchoverTime / 2
  // When the chain cannot keep up, the arms must circle from pickup.
  // Over one grip, the accumulated error of the outermost mount must
  // fit within the angular travel available before the next handover.
  const reach = hopFlights * (pitch + flightRate * grip) / (2 * stride)
  // Leave a micrometre/s for the small differential contact-face correction.
  const stepSpeed = Math.min(flightRate, maxGapSpeed - Math.min(1e-6, maxGapSpeed / 1000), maxSpeed / 2)
  const circlingAtEntry = stepSpeed < flightRate
  const slip = (flightRate - stepSpeed) * grip
  const lockSpeed = circlingAtEntry ? entrySpeed : minimum / interval
  // If the motion is too slow to reach nominal spacing, extend the
  // constant-speed part so the deceleration ends just beyond nominal.
  const hold = Math.max(holdTime, minimumGripTime,
    (nominal - pitch + acceleration * half * interval ** 2 / 2) / stepSpeed - transitionTime / 2)
  const holdSpeed = entrySpeed + acceleration * hold
  const peak = pitch + stepSpeed * (hold + transitionTime / 2) - nominal
  const forwardStroke = k => peak + acceleration * k * interval ** 2 / 2
  // Taper to fixed end mounts without closing a gap below minimum or
  // asking the outer actuators to move faster than the inner ones.
  const taperSlots = k => Math.max(k + 1, Math.ceil((k * forwardStroke(k) + holdSpeed * interval) / clearance))
  let group = Math.min(Math.floor(half / 2), Math.floor(maxSpeed / stepSpeed) - 1,
    Math.floor((pitch - minimum) / (flightRate * interval) - .5),
    slip > 0 ? Math.floor(reach / slip) : half)
  while (group > 0 && group + taperSlots(group) > half) group--
  if (group < 1) return null
  const taper = taperSlots(group)
  const pickup = circlingAtEntry ? lockSpeed : lockSpeed + flightRate * (group + .5)
  const start = pitch + stepSpeed * hold - nominal
  const returnHalf = Math.max(forwardStroke(group) / stepSpeed, Math.sqrt(peak * transitionTime / stepSpeed))
  const end = transitionTime + 2 * returnHalf
  if (hold + end >= driveTime) return null

  // Start with the pair either side of the centre pad. Each following
  // pair begins its return partway through the previous pair's hop.
  const stagger = .75 * switchoverTime
  const turnTime = entrySpeed / acceleration
  const inwardSpeed = stepSpeed
  const links = Math.ceil(1.4 * group)
  const releaseTime = hold + transitionTime / 2
  // Pre-position the next mounts a little closer, so they can take up the
  // load as the inner mounts close. Keep their combined speed within the
  // carriage limit as this extra travel eases out.
  const margin = maxSpeed - group * stepSpeed
  const slowdown = group * stepSpeed * releaseTime / transitionTime
  const reserve = Math.min(.39 * clearance, releaseTime / (6 * links) *
    (Math.sqrt(margin) + Math.sqrt(margin + slowdown)) ** 2)
  const lastTurn = stagger * (group - 1) + turnTime * (1 + inwardSpeed / stepSpeed)
  const canPack = group + links + taper <= half && group > 1 && pitch < nominal &&
    padRimSpeed > 0 && nominal * holdSpeed / Math.hypot(holdSpeed, padRimSpeed) <=
      nominal + start - flightRate * group * interval &&
    nominal * acceleration * padRimSpeed ** 2 / Math.hypot(holdSpeed, padRimSpeed) ** 3 < stepSpeed &&
    lastTurn + (start + stepSpeed * lastTurn) / inwardSpeed < end

  // Once the next links have taken up the load, close them onto the
  // centre strip. Spread the displaced stroke across the remaining
  // mounts so the next pair doesn't inherit the entire gap.
  const remainingLinks = half - taper - group - links
  const releaseSpeed = holdSpeed + acceleration * releaseTime
  const shortfall = nominal * (1 - releaseSpeed / Math.hypot(releaseSpeed, padRimSpeed))
  // A smoothstep's peak slope is 1.5. Allow for both the outward
  // stroke and the shorter axial projection of a pad on the helix.
  const stroke = group * (forwardStroke(group) + shortfall) / links + shortfall
  // With staggered starts at most one full stroke passes per stagger,
  // plus one link at its peak speed. Otherwise budget for all links.
  const closeTime = 1.5 * stroke / (stroke + stepSpeed * stagger <= maxSpeed * stagger
    ? stepSpeed : Math.min(stepSpeed, maxSpeed / links))
  const closed = new Float64Array(links + 1)
  const closingRate = new Float64Array(links + 1)

  // All slots in one frame share the same chain. Sum each link once so
  // a seek or rewind gives the same answer as playing through the launch.
  const shift = new Float64Array(2 * group + 1)
  const velocity = new Float64Array(2 * group + 1)
  let previousTime, target, targetRate
  function pack(t) {
    if (t === previousTime) return
    previousTime = t
    const v = holdSpeed + acceleration * t
    const pathSpeed = Math.hypot(v, padRimSpeed)
    // SledGrapplerGeometry makes the length along the helix equal to
    // nominal. Its axial projection is the gap for edge-to-edge contact.
    const span = Math.max(minimum, nominal * v / pathSpeed)
    const spanRate = span === minimum ? 0 : nominal * acceleration * padRimSpeed ** 2 / pathSpeed ** 3
    const blend = Math.max(0, (t - transitionTime) / (end - transitionTime))
    target = span + (nominal - span) * blend
    targetRate = spanRate * (1 - blend) + (blend ? (nominal - span) / (end - transitionTime) : 0)
    for (let i = 1; i <= group; i++) {
      const elapsed = Math.max(0, t - stagger * (i - 1))
      const turn = Math.min(elapsed, turnTime * (1 + inwardSpeed / stepSpeed))
      const gap = nominal + start + stepSpeed * (t - elapsed + turn * (1 - turn / (2 * turnTime)))
        - inwardSpeed * (elapsed - turn)
      // Retain the accelerating helix's different forward/aft pitches
      // until each link closes, then use the pad edges on both sides.
      const skew = flightRate * (i - .5) * interval
      for (let side = -1; side <= 1; side += 2) {
        const slot = group + side * i
        const width = gap + side * skew
        shift[slot] = shift[slot-side] + Math.max(target, width) - nominal
        velocity[slot] = velocity[slot-side] + (width <= target ? targetRate : stepSpeed * (1 - turn / turnTime))
      }
    }
    // Sum the individual link movements so each successive pair starts
    // one stagger later, even when scrubbing backwards through the shot.
    for (let i = 1; i <= links; i++) {
      const u = Math.min(1, Math.max(0, (t - releaseTime - stagger * (i - 1)) / closeTime))
      closed[i] = closed[i-1] + u*u*(3 - 2*u)
      closingRate[i] = closingRate[i-1] + 6*u*(1-u) / closeTime
    }
  }

  return {
    interval, group, lockSpeed: pickup, holdSpeed, transitionTime, circlingAtEntry, inner: Math.floor(group / 4),
    at(speed, index = 0) {
      const t = (Math.max(pickup, speed) - holdSpeed) / acceleration
      if (t >= end) return { spacing: nominal, velocity: 0, correction: 0 }
      const j = Math.abs(index), k = Math.min(j, group), sign = Math.sign(index)
      const weight = Math.min(1, (half - j) / taper)
      const quadratic = sign * flightRate * k * interval / 2
      let delta, rate
      if (t <= 0) {
        delta = start + quadratic + stepSpeed * t
        rate = stepSpeed
      } else if (t < transitionTime) {
        delta = start + quadratic + stepSpeed * t * (1 - t / (2 * transitionTime))
        rate = stepSpeed * (1 - t / transitionTime)
      } else {
        const remaining = end - t
        const u = Math.min(t - transitionTime, remaining) / returnHalf
        delta = (peak + quadratic) * (remaining > returnHalf ? 1 - u*u/2 : u*u/2)
        rate = -(peak + quadratic) * u / returnHalf
      }
      const blend = Math.min(1, Math.max(0, t / transitionTime))
      const correction = 1 - blend * blend * (3 - 2 * blend)
      let offset = k * delta, speedAlongNut = k * rate
      if (canPack) {
        const outside = Math.min(links, Math.max(0, j - group))
        if (t > 0 && j < half - taper) {
          pack(t)
          const slot = group + sign * k
          const fraction = 1 - outside / links
          const excess = (offset - shift[slot]) / links + nominal - target
          const excessRate = (speedAlongNut - velocity[slot]) / links - targetRate
          const share = remainingLinks >= links ? Math.min(1, (half - taper - j) / remainingLinks) : 0
          offset += fraction * (shift[slot] - offset) - share * closed[outside] * excess
          speedAlongNut += fraction * (velocity[slot] - speedAlongNut)
            - share * (closed[outside] * excessRate + closingRate[outside] * excess)
          if (!j) delta = shift[group + 1]
        }
        const u = Math.min(1, Math.max(0, t / releaseTime))
        offset -= outside * reserve * (1 - u*u*(3 - 2*u))
        speedAlongNut += outside * reserve * 6*u*(1-u) / releaseTime
      }
      return {
        spacing: nominal + weight * (j ? offset / j : delta),
        velocity: speed < pickup ? 0 : weight * sign * speedAlongNut,
        correction: weight * correction,
      }
    }
  }
}
