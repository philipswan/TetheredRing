import assert from 'node:assert/strict'
/* global window, document */

export default async function ({ page, screenshot }) {
  const initial = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.seek(0)
    const readout = document.querySelector('.grappler-force-readout')
    const box = readout.getBoundingClientRect()
    return { peak: view.peakForce,
      zero: [...readout.querySelectorAll('[data-newtons]')].every(row => Number(row.dataset.newtons) === 0),
      right: window.innerWidth - box.right, bottom: window.innerHeight - box.bottom }
  })
  assert.ok(initial.peak > 0)
  assert.equal(initial.zero, true)
  assert.equal(initial.right, 16)
  assert.equal(initial.bottom, 16)

  async function inspect(time) {
    return page.evaluate(async time => {
      const { Vector3 } = await import('/node_modules/three/build/three.module.js')
      const view = window.grapplerEngineering
      if (time !== null) {
        for (let i = 0; i < 100; i++) {
          view.seek(time + i * 0.01)
          if (view.padEstimates[0].contactForce.length() > 0) break
        }
      }
      const arrows = view.scene.getObjectsByProperty('name', 'engineeringForce').map(arrow => ({
        ...arrow.userData, origin: arrow.position.toArray(), length: arrow.cone.position.y,
        direction: new Vector3(0, 1, 0).applyQuaternion(arrow.quaternion).toArray(),
        color: `#${arrow.line.material.color.getHexString()}`,
      }))
      const forces = view.padEstimates.map(estimate => estimate.contactForce.toArray())
      const origins = view.scene.getObjectsByProperty('name', 'engineeringPad').map(pad => pad.position.toArray())
      const rows = Object.fromEntries([...document.querySelectorAll('.grappler-force-readout [data-newtons]')]
        .map(row => [row.dataset.component, { value: Number(row.dataset.newtons), color: row.style.color }]))
      return { peak: view.peakForce, arrows, forces, origins, rows, controlled: view.state.mode === 'Controlled load' }
    }, time)
  }
  function check(sample) {
    assert.equal(sample.peak, initial.peak, 'Scale must not change with time, phase, slot or manual operating point')
    assert.equal(sample.arrows.length, 16)
    for (const component of ['total', 'x', 'y', 'z']) {
      const arrows = sample.arrows.filter(arrow => arrow.component === component)
      assert.equal(arrows.length, 4)
      let sum = 0
      for (let i = 0; i < 4; i++) {
        const arrow = arrows[i], force = sample.forces[i]
        const expected = component === 'total' ? force : force.map((value, index) =>
          index === { x: 0, y: 1, z: 2 }[component] ? value : 0)
        const magnitude = Math.hypot(...expected)
        assert.deepEqual(arrow.force, expected)
        assert.deepEqual(arrow.origin, sample.origins[i])
        assert.ok(Math.abs(arrow.length - 2 * magnitude / initial.peak) < 1e-10)
        for (let axis = 0; axis < 3; axis++) {
          assert.ok(Math.abs(arrow.direction[axis] - expected[axis] / magnitude) < 1e-10)
        }
        sum += magnitude
      }
      // Only axial and resultant magnitudes are identical across all loaded slots.
      if (sample.controlled || component === 'total' || component === 'y') {
        assert.ok(Math.abs(sample.rows[component].value - sum / 4) < 1e-8)
      }
    }
    assert.equal(new Set(Object.values(sample.rows).map(row => row.color)).size, 4)
  }

  const times = await page.evaluate(() => {
    const { motion } = window.grapplerEngineering.launch
    return [motion.horizontalTime / 3, motion.horizontalTime * 0.8, motion.brakingStartTime + 1]
  })
  for (const time of times) check(await inspect(time))
  const brake = await inspect(times[2])
  assert.ok(brake.forces.every(force => force[1] < 0))
  await screenshot('force-components-brake')

  await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.state.mode = 'Controlled load'
    view.state.angle = 12
    view.rebuild()
  })
  check(await inspect(null))
  await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.state.phase = 'deceleration'
    view.rebuild()
  })
  check(await inspect(null))
  await screenshot('force-components-controlled')
  const stopped = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.state.mode = 'Launch playback'
    view.seek(view.launch.endTime)
    return { count: view.scene.getObjectsByProperty('name', 'engineeringForce').length,
      values: [...document.querySelectorAll('.grappler-force-readout [data-newtons]')].map(row => Number(row.dataset.newtons)) }
  })
  assert.equal(stopped.count, 0)
  assert.deepEqual(stopped.values, [0, 0, 0, 0])
}
