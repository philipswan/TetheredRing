import test from 'node:test'
import assert from 'node:assert/strict'
import {allocateNutDecelerationHardware} from '../../src/launcher/nutRecoveryCosts.js'

test('deceleration hardware belongs to the ramp only in the shared-rail architecture',()=>{
  const inputs={bracketMass:12,screwMass:80,bracketMaterialCost:50,screwMaterialCost:400}
  const shared=allocateNutDecelerationHardware({...inputs,separateRecovery:false})
  assert.deepEqual(shared,{rampMass:92,rampMaterialCost:450,recoveryMass:0,recoveryCost:0})
  const separate=allocateNutDecelerationHardware({...inputs,separateRecovery:true})
  assert.deepEqual(separate,{rampMass:0,rampMaterialCost:0,recoveryMass:92,recoveryCost:450})
  assert.equal(shared.rampMass+shared.recoveryMass,separate.rampMass+separate.recoveryMass)
  assert.equal(shared.rampMaterialCost+shared.recoveryCost,separate.rampMaterialCost+separate.recoveryCost,
    'reclassification must neither lose nor double-count the hardware capital cost')
})
