// Where each grappler's magnetic pad is as it hops from one flight of the screw to the next.
// Interchangeable algorithms live here so they can be compared directly; a scene picks one with the
// adaptiveNutGrapplerSequencingMode parameter, and AdaptiveNut.js asks for a pose through grapplerPose().
//
// All return the same pose, read the same way by AdaptiveNut.js:
//   { lift, raise, neutral, alpha, attached }
//     lift     0 (pad on the flight's face) -> 1 (lifted clear, away from that face)
//     raise    0 (on the flight) -> 1 (raised radially clear of the flights)
//     neutral  0 (twisted to the flight's pitch) -> 1 (untwisted)
//     alpha    the pad's angle (radians) from the middle of its travel
//     attached whether it is gripping a flight
//
//   'original'  (originalGrapplerPose): the pre-refactor rule. Each grappler is a stateless function of
//               its own position, so evenly spaced grapplers switch over in lockstep: the strips of
//               gripping grapplers stay the same length and never gap. Driven straight from the
//               switchoverSignal that SledGrapplerGeometry.generatePlacementInfo still computes, so the
//               hop gets quicker as the vehicle speeds up (the pad crosses the switchover region faster).
//   'originalConstantRate': choose a repeatable hop of one, two or three physical flights.
//               Lift/untwist times are fixed and swing time is proportional to travel.
//   'scheduled': the lattice planner in grapplerLattice.js. The saved parameter value is retained
//               for compatibility; the legacy integrated scheduler and vehicle lead are no longer used.

// The selectable algorithms (label -> value, for the GUI dropdown and parameter).
export const grapplerSequencingModes = { Original: 'original', OriginalConstantRate: 'originalConstantRate', Scheduled: 'scheduled' }

// For a hop of k flights the available grip time is
// k / (starts * rate * (1 + rate * swingTimePerTurn)) - 2 * baseTime.
// The longest feasible hop therefore wins, even after paying for the extra
// swing. Check the full excursion at slow drift so we can repeat the choice
// without waiting at centre or changing flights in the middle of a grip.
export function grapplerHopFlights(starts, range) {
  for (const flights of [3, 2]) {
    if (flights / (2 * starts) <= range) return flights
  }
  return 1
}

// Budget at most 5% of the remaining drive window for joining a strip.
// Once aligned, neighbours repeat the same long hops at no extra cost.
export const stripGripBudget = .05

// The packed group starts on consecutive flights. As it spreads out, each
// pad drifts toward the centre flight. A shorter first hop puts it on the
// centre pad's sequence of every second (or third) flight. Change back to
// full hops at the centre of the landing flight, where both poses agree.
export function alignEntryStrip(ctx, centerFlight, entryTurns, flights, driving, circlingAtEntry) {
  const { info, screwTurns } = ctx
  const starts = info.threadStarts
  const offset = Math.round(centerFlight - entryTurns * starts)
  const first = Math.abs(offset) % flights
  ctx.screwTurns -= centerFlight / starts
  if (!driving || !first) return
  const drift = Math.sign(offset) * (info.contactTurns(0) + screwTurns - entryTurns) * starts
  // With slower sliders the first grip already uses the arm's travel.
  // Let it complete a full hop before taking the shorter alignment hop.
  const delay = circlingAtEntry && Math.abs(offset) > flights ? flights : 0
  if (drift < delay + first) {
    ctx.screwTurns = screwTurns - entryTurns
    if (drift >= delay || !delay) ctx.hopFlights = first
  }
}

// The pad's angle (radians, wrapped to [-pi, pi]) when it simply follows the flight it is over.
export const followingAngle = (info) => ((info.offset.θ + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI

// The pre-refactor pose mapping, shared by both 'original' modes: a switchover signal (0 while gripping,
// up to 1 at a handover) becomes a pose by splitting the hop into three successive portions:
//   padLiftPortion   the pad lifts off the face (and raises radially clear of the flights),
//   padTwistPortion  the pad untwists to neutral,
//   the remainder    the pad swings circumferentially back to the middle of its travel.
// followingAngle(info) jumps by one flight spacing at a handover, where the signal is 1 and the swing has
// pulled the pad to the middle (thetaFactor 0), so the pad's angle stays continuous across it.
function poseFromSwitchoverSignal(info, s, padLiftPortion, padTwistPortion, out, angle = followingAngle(info)) {
  const liftSpan = Math.max(1e-9, padLiftPortion)
  const twistSpan = Math.max(1e-9, padTwistPortion)
  const lift = Math.min(1, s / liftSpan)
  const raise = Math.max(0, Math.min(1, s / liftSpan))
  const neutral = Math.max(0, Math.min(1, (s - padLiftPortion) / twistSpan))
  const usedPortion = padLiftPortion + padTwistPortion
  const remainingPortion = Math.max(1e-9, 1 - usedPortion)
  const thetaFactor = 1 - Math.max(0, Math.min(1, (s - usedPortion) / remainingPortion))
  const alpha = angle * thetaFactor
  return Object.assign(out, { lift, raise, neutral, alpha, attached: s === 0 })
}

// The pre-refactor sequencing: the pose comes entirely from info.switchoverSignal (0 while gripping, up
// to 1 at the point halfway to the next flight). Because every grappler follows this same rule against
// its own position, neighbouring grapplers hand over together and the gripping strips stay equal length.
export function originalGrapplerPose(info, padLiftPortion, padTwistPortion, out = {}) {
  return poseFromSwitchoverSignal(info, info.switchoverSignal, padLiftPortion, padTwistPortion, out)
}

// Estimate action times from the existing full-travel hop setting. Lift and
// untwist retain their nominal times; swing time scales with the distance moved.
// All angles here are turns relative to the nut, and rates are turns per second.
export function grapplerRepositionTiming(info, switchoverTime, padLiftPortion = .1, padTwistPortion = .1, screwTurns = info.additionalRotation, hopFlights) {
  const rate = Math.abs(info.rotationRate)
  const range = info.launchSledGrapplerMaxRangeOfMotion
  if (!info.engageable || !(range > 0) || !Number.isFinite(rate)) return null
  const flights = hopFlights ?? grapplerHopFlights(info.threadStarts, range)
  const limit = flights * info.maxRotationAway
  // The contact face shifts both ends of the grip interval by the same angle.
  // Pick the nearest pad contact, so that offset shifts the handover instead
  // of shortening both grips and leaving a gap between them.
  const spacing = 2 * limit
  // Count physical flights across whole revolutions. A triple hop on an
  // eight-start screw visits 0, 3, 6, 1, ... and cannot use a wrapped angle.
  const contact = flights === 1 ? info.offset.θ / (2 * Math.PI) : info.contactTurns(0) + screwTurns
  const away = contact - spacing * Math.round(contact / spacing)
  if (rate === 0) return { stationary: true, away, flights, limit }
  const half = switchoverTime / 2
  const liftTime = half * padLiftPortion, twistTime = half * padTwistPortion
  const baseTime = liftTime + twistTime
  const swingTimePerTurn = half * Math.max(0, 1 - padLiftPortion - padTwistPortion) / range
  // At swing start the pad is x turns from centre. While it swings to centre
  // the flight drifts the remaining limit - x = rate * x * swingTimePerTurn.
  const swingStart = Math.min(range, limit / (1 + rate * swingTimePerTurn))
  const start = swingStart - rate * baseTime
  if (!(start > 0)) return null
  const halfDuration = baseTime + swingTimePerTurn * swingStart
  const cycleTime = spacing / rate, holdingTime = 2 * start / rate
  return { away, flights, limit, start, swingStart, halfDuration, cycleTime, holdingTime,
    repositionFraction: 2 * halfDuration / cycleTime,
    liftPortion: liftTime / halfDuration, twistPortion: twistTime / halfDuration }
}

function timedSwitchoverSignal(info, timing) {
  if (!timing) return 1
  if (timing.stationary) return Math.abs(timing.away) <= info.launchSledGrapplerMaxRangeOfMotion ? 0 : 1
  const elapsed = (Math.abs(timing.away) - timing.start) / Math.abs(info.rotationRate)
  return Math.max(0, Math.min(1, elapsed / timing.halfDuration))
}

// Drift slows during acceleration and speeds up during braking. Locate the
// threshold once per slot on each leg, independently of playback direction.
// The cycle straddling it keeps the decision made at its start.
export function gripTimeBoundary(sampleAt, from, to, braking, minimumGripTime, preferStrip = true) {
  const exit = to
  const qualifiesAt = time => {
    const sample = sampleAt(time)
    if (!sample) return false
    if (sample.stationary) return true
    if (!(sample.holdingTime > minimumGripTime)) return false
    if (!braking) return true
    // Drift accelerates on recovery. Check the same flight will still be
    // within the release angle after landing and the requested grip time.
    const until = time + sample.halfDuration + minimumGripTime
    if (until >= exit) return false
    const later = sampleAt(until)
    return !!later && (later.stationary ||
      Math.abs(later.turns - sample.turns) < sample.limit + later.start)
  }
  if (qualifiesAt(braking ? to : from)) return { always: true }
  if (!qualifiesAt(braking ? from : to)) return { always: false }
  while (to - from > 1e-7) {
    const mid = (from + to) / 2
    if (qualifiesAt(mid) === braking) from = mid
    else to = mid
  }
  const time = braking ? from : to
  const { turns, direction, flights } = sampleAt(time)
  const wait = stripGripBudget * (exit - time)
  const later = preferStrip && !braking && flights > 1 && sampleAt(time + wait)
  return { time, turns, direction, stripDrift: later ? Math.abs(later.turns - turns) : 0 }
}

export function gripCycleAllowed(boundary, braking, time, info, timing) {
  if (boundary.always !== undefined) return boundary.always
  if (time <= boundary.time) return braking
  const { direction, turns } = boundary
  const drift = direction * (info.contactTurns(time) - turns)
  const sinceCycleStart = timing.limit + direction * timing.away
  return braking ? drift < sinceCycleStart : drift > sinceCycleStart
}

// A parked pad can start on ANY installed flight. Anchor its repeating hops
// at the first handover after it qualifies, keeping that alignment on rewind
// and during braking. The launch angle is common to both contact samples.
export function alignGripCycle(entry, time, info, timing, screwTurns, stripFlight = 0) {
  if (timing.flights === 1 || !entry.direction) return
  const pitch = 1 / info.threadStarts
  const contactAtEntry = entry.turns + (screwTurns - time * info.revolutionsPerSecond)
  const direction = entry.direction
  const firstFlight = Math.floor((direction * contactAtEntry + timing.limit) / pitch) + 1
  // Prefer a common sequence if its first handover falls inside the budget.
  // Decide once from the entry conditions, never by moving an attached pad.
  const skip = ((direction * stripFlight - firstFlight) % timing.flights + timing.flights) % timing.flights
  const wait = (firstFlight + skip) * pitch - timing.limit - direction * contactAtEntry
  const flight = wait <= entry.stripDrift ? firstFlight + skip : firstFlight
  const spacing = 2 * timing.limit
  const relative = timing.away - direction * (flight % timing.flights) * pitch
  timing.away = relative - spacing * Math.round(relative / spacing)
}

export function originalConstantRateSwitchoverSignal(info, switchoverTime) {
  return timedSwitchoverSignal(info, grapplerRepositionTiming(info, switchoverTime))
}

export function originalConstantRateGrapplerPose(info, padLiftPortion, padTwistPortion, switchoverTime, out = {}, allowCycle, screwTurns, hopFlights) {
  let timing = grapplerRepositionTiming(info, switchoverTime, padLiftPortion, padTwistPortion, screwTurns, hopFlights)
  if (timing && !timing.stationary && allowCycle && !allowCycle(info, timing)) timing = null
  // Once lifted and untwisted, swing from the release angle at constant
  // speed rather than continuing to drift with the departing flight.
  const away = timing?.away ?? 0
  const angle = Math.sign(away) * Math.min(Math.abs(away), timing?.swingStart ?? Infinity)
  return poseFromSwitchoverSignal(info, timedSwitchoverSignal(info, timing),
    timing?.liftPortion ?? padLiftPortion, timing?.twistPortion ?? padTwistPortion, out, 2 * Math.PI * angle)
}

// Picks the algorithm named by `mode` (see grapplerSequencingModes). ctx carries what each one needs:
//   { info, i, deltaT, plan, switchoverTime, padLiftPortion, padTwistPortion }
// Only 'scheduled' needs a lattice plan. Both original modes use the original pose mapping.
export function grapplerPose(mode, ctx, out = {}) {
  if (mode === grapplerSequencingModes.Scheduled) {
    return ctx.plan.pose(ctx.i, ctx.deltaT, ctx.info, out)
  }
  if (mode === grapplerSequencingModes.OriginalConstantRate) {
    return originalConstantRateGrapplerPose(ctx.info, ctx.padLiftPortion, ctx.padTwistPortion, ctx.switchoverTime, out, ctx.allowCycle, ctx.screwTurns, ctx.hopFlights)
  }
  return originalGrapplerPose(ctx.info, ctx.padLiftPortion, ctx.padTwistPortion, out)
}
