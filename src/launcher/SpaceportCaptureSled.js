import * as THREE from 'three'
import { createLaunchSledBody, createRailWrappingSledGeometry, launchSledLayout } from './LaunchSledGeometry.js'
import { calibratedVisualScale, launcherVisualScales } from './launcherVisuals.js'
import { quaternionFromFrame } from '../curves/SuperCurves.js'

export const spaceportTrackRadius = 3500

export function spaceportDisplayDimensions(params, stationLength = 110000) {
  const exaggeration = params.visualExaggerationX?.value ?? 1
  const radial = Math.max(1, params.visualExaggerationR?.value ?? 1)
  const visual = { radius: calibratedVisualScale(1000, exaggeration) * radial,
    length: calibratedVisualScale(900, exaggeration) }
  const panelLength = 5000 / 900 * visual.length
  // Retain approximately the same occupied track fraction as panels shrink.
  const panelCount = Math.max(1, Math.floor(Math.max(12, 12 * 5000 / panelLength) * stationLength / 110000))
  return { trackRadius: 3.5 * visual.radius, panelWidth: 30 * visual.radius,
    panelLength, panelCount, panelHeight: visual.radius, gap: visual.radius }
}

// Mirror the launch cradle about the vehicle axis, preserving the same displayed
// hull pivot and independent radial/longitudinal exaggeration as the vehicle.
export function spaceportCaptureSledLayout(params) {
  const p = key => params[key].value
  const layout = launchSledLayout(params), visual = launcherVisualScales(params)
  const display = spaceportDisplayDimensions(params)
  const scale = new THREE.Vector3(p('launchSystemRightwardScaleFactor') * visual.radius,
    p('launchSystemForwardScaleFactor') * visual.length, p('launchSystemUpwardScaleFactor') * visual.radius)
  const hullCentre = (p('launchVehicleBodyLength') + p('launchVehicleNoseconeLength')) / 2
  const forwardScale = p('launchSystemForwardScaleFactor') * p('launchVehicleScaleFactor')
  const tail = p('launchVehicleForwardsOffset') + hullCentre * forwardScale * (1 - visual.length)
  const bodyPosition = new THREE.Vector3(p('launchVehicleSidewaysOffset') + layout.vehicleX * scale.x,
    tail, p('launchVehicleUpwardsOffset') + layout.vehicleZ * scale.z)
  const railOffset = bodyPosition.z - (layout.railTop + layout.railBottom) / 2 * scale.z
  const upperHeight = bodyPosition.z - layout.bottom * scale.z
  // Measure the actual inverted body, including its exaggerated length and
  // asymmetric offset around the vehicle's physical centre.
  const geometry = createRailWrappingSledGeometry(layout)
  geometry.computeBoundingBox()
  const transform = new THREE.Matrix4().compose(bodyPosition,
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), scale)
  const bounds = geometry.boundingBox.clone().applyMatrix4(transform)
  geometry.dispose()
  return { scale, bodyPosition, railOffset, upperHeight, bounds, trackRadius: display.trackRadius,
    railWidth: p('launcherMassDriverRailWidth') * visual.radius,
    railHeight: p('launcherMassDriverRailHeight') * visual.radius,
    railX: bodyPosition.x - layout.railX * scale.x,
    couplingPoint: new THREE.Vector3(p('launchVehicleSidewaysOffset'),
      tail + p('launchVehicleBodyLength') / 2 * forwardScale * visual.length,
      p('launchVehicleUpwardsOffset') + layout.vehicleRadius * scale.z),
    stationLift: Math.max(display.trackRadius + p('launchVehicleRadius') * visual.radius + display.gap,
      display.trackRadius + upperHeight + display.gap) }
}

export class SpaceportCaptureSled {
  constructor(parent, mission, params, stationLift) {
    this.mission = mission
    this.layout = spaceportCaptureSledLayout(params)
    this.root = new THREE.Group()
    this.root.name = 'spaceportCaptureSled'
    parent.add(this.root)
    this.body = createLaunchSledBody(params)
    this.body.name = 'spaceportInvertedLaunchSled'
    this.body.rotation.y = Math.PI
    this.body.position.copy(this.layout.bodyPosition)
    this.body.scale.copy(this.layout.scale)
    this.root.add(this.body)
    this.couplingPoint = new THREE.Object3D()
    this.couplingPoint.name = 'spaceportSledCouplingPoint'
    this.couplingPoint.position.copy(this.layout.couplingPoint)
    this.root.add(this.couplingPoint)
    this.addGuide(parent, stationLift)
  }

  addGuide(parent, stationLift) {
    const { mission, layout } = this
    const material = new THREE.MeshBasicMaterial({ color: 0x879cae })
    const count = 160, length = mission.stationLength / count
    const geometry = new THREE.BoxGeometry(layout.railWidth, length, layout.railHeight)
    const pedestalHeight = Math.max(0.01, stationLift - layout.trackRadius - layout.railOffset - layout.railHeight / 2)
    const pedestalGeometry = new THREE.BoxGeometry(layout.railWidth / 2, length, pedestalHeight)
    const guide = new THREE.InstancedMesh(geometry, material, count)
    const pedestal = new THREE.InstancedMesh(pedestalGeometry, material, count)
    guide.name = 'spaceportSledGuideRail'
    pedestal.name = 'spaceportSledGuideMount'
    const matrix = new THREE.Matrix4(), orientation = new THREE.Quaternion(), unit = new THREE.Vector3(1, 1, 1)
    for (let i = 0; i < count; i++) {
      const angle = ((i + 0.5) / count - 0.5) * mission.stationLength / mission.radius
      orientation.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -angle)
      for (const [mesh, height] of [[guide, layout.railOffset],
        [pedestal, layout.railOffset + layout.railHeight / 2 + pedestalHeight / 2]]) {
        const radius = mission.radius + height
        const point = new THREE.Vector3(layout.railX, radius * Math.sin(angle),
          radius * Math.cos(angle) - mission.radius - stationLift)
        mesh.setMatrixAt(i, matrix.compose(point, orientation, unit))
      }
    }
    guide.instanceMatrix.needsUpdate = true
    pedestal.instanceMatrix.needsUpdate = true
    parent.add(guide, pedestal)
  }

  frameAt(time) {
    const state = this.mission.sledStateAt(time)
    const forward = state.velocity.clone().normalize()
    const upward = state.position.clone().normalize()
    upward.addScaledVector(forward, -upward.dot(forward)).normalize()
    return { position: state.position, forward, upward, orientation: quaternionFromFrame(forward, upward), motion: state }
  }

  update(time, stationFrame) {
    const frame = this.frameAt(time)
    const stationOrientation = quaternionFromFrame(stationFrame.forward, stationFrame.upward).invert()
    this.root.position.copy(frame.position).sub(stationFrame.position).applyQuaternion(stationOrientation)
    this.root.quaternion.copy(stationOrientation).multiply(frame.orientation)
    this.motion = frame.motion
    this.coupled = frame.motion.coupled
    this.root.userData.coupled = this.coupled
  }
}
