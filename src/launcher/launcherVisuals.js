import { Vector3 } from 'three'

// These factors normally belong only to render transforms. The explicit
// Spaceport displayed-track fit also uses the sled's rendered bounds to choose
// capture timing; other engineering, terrain and trajectory sizing ignore them.
// The master control preserves each preset's established appearance at 80X.
export function calibratedVisualScale(reference, exaggeration = 80) {
  return 1 + (reference - 1) * (Math.max(1, Math.min(1000, exaggeration)) - 1) / 79
}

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

// Reference range controls are calibrated at about 1080 px / 45 degrees. A telephoto
// camera can resolve the same moving hardware farther away; keep culling consistent
// with that pixel scale, without reducing the configured range for wide views.
export function launchTrainCameraRange(range, pixelsPerRadian = 1300) {
  return range * Math.max(1, pixelsPerRadian / 1300)
}
