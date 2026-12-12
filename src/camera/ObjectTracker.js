import * as THREE from 'three'

import {TRACKED_OBJECTS} from './TrackedObjects.js'

export const TRACKABLE_TYPES = Object.keys(TRACKED_OBJECTS)
const SOURCES = Object.fromEntries(Object.entries(TRACKED_OBJECTS)
  .filter(([, kind]) => kind.className)
  .map(([type, kind]) => [type, {...kind, frame: kind.sourceFrame}]))

const finiteVector = (v) => v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)

// Finds the nearest object of a given type and reports where it is (and will be) in world space.
// Moving objects live in the launch/transit systems' reference frames ("wedges") as virtual
// objects with getFuturePosition(refFrame, dt) / getFutureFrame(refFrame, dt).
export class ObjectTracker {
  // getContext() -> { scene, launchSystem, transitSystem, ringRefCoordSys }
  constructor(getContext) {
    this.getContext = getContext
    this.target = null
  }

  get type() { return this.target?.type ?? null }

  clear() {
    this.target = null
  }

  *candidates(type) {
    const ctx = this.getContext()
    const source = SOURCES[type]
    if (source) {
      const system = source.system === 'launch' ? ctx.launchSystem : ctx.transitSystem
      if (source.system === 'launch' && system?.activeLaunchIndicesAt && system?.movingObjectFrameAt) {
        const now = context => context.simTime ?? context.launchSystem?.movingObjectClass?.(source.className)?.refFrames?.[0]?.timeSinceStart ?? 0
        for (const launchIndex of system.activeLaunchIndicesAt(source.className, now(ctx))) {
          // Bind to the launch identity, not the old virtual object/reference frame:
          // changing exaggeration or engineering parameters rebuilds those frames.
          const frameAt = (dt = 0) => {
            const context = this.getContext(), launch = context.launchSystem
            const frame = launch?.movingObjectFrameAt(source.className, launchIndex, now(context) + dt)
            if (!frame) return null
            const result = { ...frame, position: frame.position.clone(), forward: frame.forward.clone(), upward: frame.upward.clone() }
            if (launch.scene) {
              launch.scene.updateWorldMatrix(true, false)
              result.position.applyMatrix4(launch.scene.matrixWorld)
              result.forward.transformDirection(launch.scene.matrixWorld)
              result.upward.transformDirection(launch.scene.matrixWorld)
            }
            return result
          }
          yield {type, frame: 'world', launchIndex, getPosition: dt => frameAt(dt)?.position ?? null, getFrame: frameAt}
        }
        return
      }
      if (typeof system?.getTrackableObjects === 'function') {
        for (const entry of system.getTrackableObjects(type)) yield { type, ...entry, frame: source.frame }
        return
      }
      for (const refFrame of system?.refFrames ?? []) {
        for (const wedge of refFrame.wedges ?? []) {
          for (const trackableObject of wedge[source.className] ?? []) {
            yield {
              type,
              frame: source.frame,
              refFrame,
              getPosition: (dt) => trackableObject.getFuturePosition(refFrame, dt),
              getFrame: typeof trackableObject.getFutureFrame === 'function' ? (dt) => trackableObject.getFutureFrame(refFrame, dt) : null,
            }
          }
        }
      }
    }
    else {
      const kind = TRACKED_OBJECTS[type]
      if (!kind?.frameAt) return
      const anchors = kind.anchors?.(ctx) ?? [{type, orient: 'follow'}]
      for (const anchor of anchors) {
        const frameAt = (dt = 0) => {
          const context = this.getContext()
          const time = kind.liveTime?.(context) ?? context.simTime ?? 0
          return kind.frameAt(context, anchor, time + dt)
        }
        if (!frameAt()) continue
        yield {type, frame: 'world', getPosition: dt => frameAt(dt)?.position ?? null, getFrame: frameAt}
      }
    }
  }

  toWorld(entry, position) {
    if (!position) return null
    const p = position.clone()
    return entry.frame === 'ring' ? this.getContext().ringRefCoordSys.localToWorld(p) : p
  }

  // Selects the object of `type` closest to `nearPoint` (world). Returns true if one was found.
  findNearest(type, nearPoint) {
    let best = null
    let bestDistance = Infinity
    for (const entry of this.candidates(type)) {
      const position = this.toWorld(entry, entry.getPosition(0))
      if (!finiteVector(position)) continue
      const distance = nearPoint.distanceTo(position)
      if (distance < bestDistance) {
        best = entry
        bestDistance = distance
      }
    }
    this.target = best
    return best !== null
  }

  // World position of the tracked object `dt` seconds from now (null if nothing tracked).
  getPosition(dt = 0) {
    if (!this.target) return null
    const position = this.toWorld(this.target, this.target.getPosition(dt))
    return finiteVector(position) ? position : null
  }

  // Orientation frame of the tracked object (vehicles only) in world directions, or null.
  getFrame(dt = 0) {
    return this.target ? this.frameOf(this.target, dt) : null
  }

  frameOf(entry, dt) {
    const f = entry.getFrame ? entry.getFrame(dt) : null
    if (!f?.forward) return null
    if (entry.frame !== 'ring') return { forward: f.forward.clone(), upward: f.upward?.clone() ?? null }
    const ring = this.getContext().ringRefCoordSys
    ring.updateWorldMatrix(true, false)
    return {
      forward: f.forward.clone().transformDirection(ring.matrixWorld),
      upward: f.upward ? f.upward.clone().transformDirection(ring.matrixWorld) : null,
    }
  }

  // The selected object as { getPosition(dt), getFrame(dt) } in world coordinates (what the camera follows).
  worldEntry(entry = this.target) {
    if (!entry) return null
    return {
      type: entry.type,
      getPosition: (dt = 0) => {
        const p = this.toWorld(entry, entry.getPosition(dt))
        return finiteVector(p) ? p : null
      },
      getFrame: (dt = 0) => this.frameOf(entry, dt),
    }
  }
}
