import test from 'node:test'
import assert from 'node:assert/strict'
import { createParameterDefinitions } from '../../src/params/parameterDefinitions.js'
import { massDriverBracketModel } from '../../src/launcher/MassDriverBracket.js'

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-5, `${a} != ${b}`)

test('rail-only bracket spans the tube wall and rail underside without depending on screw mounts', () => {
  const p = createParameterDefinitions(), model = new massDriverBracketModel(p)
  const descriptor = {...model.shape, bearings: [], filletRadius: 0}
  const profile = model.createShape(p, 16, descriptor)
  const points = profile.shapes.map(shape => shape.extractPoints())
  assert.equal(profile.shapes.length, 1)
  assert.equal(profile.shapes[0].holes.length, 1)
  near(profile.mounts[0].face[1], p.launchRailUpwardsOffset.value - p.launcherMassDriverRailHeight.value/2)
  for(const point of points[0].shape) near(Math.hypot(point.x,point.y), p.launcherMassDriverTubeInnerRadius.value)
  for(const key of ['launcherMassDriverScrewSidewaysOffset','launcherMassDriverScrewUpwardsOffset','launcherMassDriverScrewShaftOuterRadius','launcherMassDriverBracketHeight']) p[key].value *= 3
  assert.deepEqual(model.createShape(p, 16, descriptor).shapes.map(s=>s.extractPoints()), points)
  const mesh = model.createModel(0, profile)
  assert.ok(mesh.geometry.getAttribute('position').array.every(Number.isFinite))
  mesh.geometry.computeBoundingBox()
  const box=mesh.geometry.boundingBox
  near(box.max.y-box.min.y, p.launcherMassDriverScrewBracketThickness.value)
  near(box.max.x-box.min.x, 2*p.launcherMassDriverTubeInnerRadius.value)
  mesh.geometry.dispose(); mesh.material.dispose()
})
