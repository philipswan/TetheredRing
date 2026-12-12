import test from 'node:test'
import assert from 'node:assert/strict'
import {createParameterDefinitions} from '../../src/params/parameterDefinitions.js'
import '../support/rawImports.mjs'
const {massDriverTubeModel}=await import('../../src/launcher/MassDriverTube.js')

test('tube opacity updates the shared wall and far-distance material without changing physical dimensions',()=>{
  const p=createParameterDefinitions(),factory=Object.create(massDriverTubeModel.prototype)
  factory.massDriverTubeMaterial1={opacity:0.15};factory.massDriverTubeMaterial5={opacity:0.5}
  for(const opacity of [0.15,0.075,0,0.3]) {
    p.launcherTubeOpacity.value=opacity;factory.update(p)
    assert.equal(factory.massDriverTubeMaterial1.opacity,opacity)
    assert.equal(factory.massDriverTubeMaterial5.opacity,Math.min(1,0.5*opacity/0.15))
    assert.equal(factory.radius,p.launcherMassDriverTubeInnerRadius.value)
  }
})
