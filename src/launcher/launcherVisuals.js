import { Vector3 } from 'three'

// These factors belong only to render transforms. Never feed them back into
// geometry sizing, trajectory design, terrain fitting or engineering costs.
export function launcherVisualScales(params) {
  return { radius: params.launcherVisualRadiusScale?.value ?? 1,
    length: params.launcherVisualLengthScale?.value ?? 1 }
}
export function resetLauncherVisualScale(model) {
  if (model._physicalRenderScale) model.scale.copy(model._physicalRenderScale)
}

export function launchTrainVisualPivot(frame, vehicleCentreOffset) {
  // Keep the spacecraft on its physical centre throughout launch. The nut and
  // sled use the same anchor in their own track frames, even after separation.
  return vehicleCentreOffset
    ? vehicleCentreOffset.clone().applyQuaternion(frame.orientation).add(frame.f.point)
    : frame.centre
}

export function visuallyScaleLauncherPoint(point, pivot, orientation, factors) {
  if (!factors) return point.clone()
  const scale = new Vector3(factors.radius, factors.length, factors.radius)
  return pivot.clone().add(
    point.clone().sub(pivot).applyQuaternion(orientation.clone().invert())
      .multiply(scale).applyQuaternion(orientation))
}

export function applyLauncherVisualScale(model, factors, pivot = model.position) {
  if (!factors) return
  model._physicalRenderScale ??= model.scale.clone()
  resetLauncherVisualScale(model)
  model.position.copy(visuallyScaleLauncherPoint(model.position, pivot, model.quaternion, factors))
  model.scale.multiply(new Vector3(factors.radius, factors.length, factors.radius))
}
