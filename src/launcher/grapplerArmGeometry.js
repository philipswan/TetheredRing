import { Quaternion, Vector3 } from 'three'

const PAD_UP = new Vector3(0, 1, 0)
const PAD_WIDTH = new Vector3(0, 0, 1)

export const grapplerArmAttachments = [
  { joint: -2, anchor: -2 },
  { joint: 0.5, anchor: -1 },
  { joint: 2, anchor: 2 },
]

// Model axes are rightward, forward, upward. These are physical, unscaled coordinates.
export function grapplerArmGeometry(params, { radius, y, anchorY = y, angle, side = 1, row = 0,
  padMount, padTwist = 0, padMirror = -side }) {
  const p = key => params[key].value
  const theta = angle + row
  const rowSign = row === Math.PI ? -1 : 1
  const edge = radius + (p('launcherMassDriverScrewThreadRadius') -
    p('launcherMassDriverScrewShaftOuterRadius') - p('adaptiveNutShaftToGrapplerPad')) / 2
  const ballRadius = p('adaptiveNutGrapplerBallJointRadius')
  const clearance = p('adaptiveNutGrapplerBallJointClearance')
  const point = r => new Vector3(side * (p('launcherMassDriverScrewSidewaysOffset') + r * Math.sin(theta)),
    y, p('launcherMassDriverScrewUpwardsOffset') + r * Math.cos(theta))
  const origin = point(radius)
  let shaftPoint
  if (padMount) {
    // Follow the pad's exact mesh transform, including its mirrored side and
    // neutralizing twist. Its profiled width need not lie along the screw radius.
    const rotation = new Quaternion().setFromAxisAngle(PAD_UP, side * angle + row)
    if (padTwist) rotation.multiply(new Quaternion().setFromAxisAngle(PAD_WIDTH, -side * padTwist))
    const orient = v => new Vector3(padMirror * v.x, v.y, v.z).applyQuaternion(rotation)
    const mount = orient(padMount.point).add(origin)
    const direction = orient(padMount.direction).normalize()
    shaftPoint = distance => mount.clone().addScaledVector(direction, distance)
  }
  else shaftPoint = distance => point(edge + distance)
  const postStart = shaftPoint(0)
  const postEnd = shaftPoint(clearance + 5 * ballRadius)
  const arms = grapplerArmAttachments.map(({ joint, anchor }) => {
    const pivot = shaftPoint(clearance + (3 + joint) * ballRadius)
    const base = new Vector3(side * p('adaptiveNutWidth') / 2, anchorY,
      p('launcherMassDriverScrewUpwardsOffset') + rowSign * (p('adaptiveNutIntraAnchorUpwardsSeparation') +
        anchor * p('adaptiveNutInterAnchorUpwardsSeparation')))
    return { pivot, base, length: pivot.distanceTo(base) }
  })
  return { origin, postStart, postEnd, arms }
}
