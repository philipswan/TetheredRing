import assert from 'node:assert/strict'
/* global window */

export default async function ({ page, screenshot }) {
  async function inspect(mode, phase, timeKind) {
    return page.evaluate(async ({ mode, phase, timeKind }) => {
      const { Vector3 } = await import('/node_modules/three/build/three.module.js')
      const view = window.grapplerEngineering
      const controls = view.gui.controllersRecursive()
      controls.find(control => control.property === 'mode').setValue(mode)
      controls.find(control => control.property === 'nSlots').setValue(3)
      if (mode === 'Controlled load') controls.find(control => control.property === 'phase').setValue(phase)
      else {
        const launch = view.launch
        if (timeKind === 'handoff') {
          const group = launch.nut.facePlan(0).groups.find(group => group.to - group.from >= 3)
          controls.find(control => control.property === 'slotNumber').setValue(group.from + 1)
          view.seek((group.start + group.end) / 2 - launch.feederTime)
        }
        else view.seek(timeKind === 'brake'
          ? (launch.motion.brakingStartTime + launch.motion.screwEndTime) / 2 : launch.motion.horizontalTime - 0.1)
      }
      view.scene.updateMatrixWorld(true)
      const pads = view.scene.getObjectsByProperty('name', 'engineeringPad')
      const shafts = view.scene.getObjectsByProperty('name', 'engineeringPadShaft')
      let maxGap = 0, maxAxisError = 0
      for (const pad of pads) {
        const shaft = shafts.find(shaft => ['slotIndex', 'side', 'row'].every(key => shaft.userData[key] === pad.userData[key]))
        if (!shaft) throw new Error('Pad shaft missing')
        const { ringWidth: width, contactCorners: corners } = pad.geometry.parameters
        const positions = pad.geometry.getAttribute('position')
        const point = corner => pad.localToWorld(new Vector3().fromBufferAttribute(positions, 4 * width + corner)
          .add(new Vector3().fromBufferAttribute(positions, 4 * width + width - 1 - corner)).multiplyScalar(0.5))
        const outer = point(corners.at(-1)), inner = point(corners[0])
        const start = shaft.localToWorld(new Vector3(0, -shaft.geometry.parameters.height / 2, 0))
        const end = shaft.localToWorld(new Vector3(0, shaft.geometry.parameters.height / 2, 0))
        maxGap = Math.max(maxGap, start.distanceTo(outer))
        maxAxisError = Math.max(maxAxisError, end.sub(start).normalize().distanceTo(outer.sub(inner).normalize()))
      }
      return { pads: pads.length, shafts: shafts.length, maxGap, maxAxisError }
    }, { mode, phase, timeKind })
  }
  for (const args of [['Launch playback', '', 'drive'], ['Launch playback', '', 'handoff'],
    ['Launch playback', '', 'brake'], ['Controlled load', 'acceleration'], ['Controlled load', 'deceleration']]) {
    const result = await inspect(...args)
    assert.equal(result.pads, 12)
    assert.equal(result.shafts, 12)
    assert.ok(result.maxGap < 1e-7, `Pad shaft gap ${result.maxGap} m`)
    assert.ok(result.maxAxisError < 1e-7, `Pad shaft axis error ${result.maxAxisError}`)
  }
  await screenshot('aligned-pad-shafts')
}
