import assert from 'node:assert/strict'
/* global window */

export default async function ({ page, screenshot }) {
  await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.state.mode = 'Controlled load'
    view.rebuild()
  })
  const workerMismatch = await page.evaluate(async () => {
    const { ScrewGeometry } = await import('/src/launcher/ScrewGeometry.js')
    const { buildScrewGeometry } = await import('/src/launcher/ScrewGeometryBuilder.js')
    const { screwFlightMaterial } = await import('/src/launcher/screwFlightProfile.js')
    const params = window.grapplerEngineering.params, p = key => params[key].value
    const args = [3, p('launcherMassDriverScrewShaftOuterRadius'), p('launcherMassDriverScrewShaftInnerRadius'),
      p('launcherMassDriverScrewThreadRadius'), p('launcherMassDriverScrewThreadThickness'),
      p('launcherMassDriverScrewThreadTaperRatio'), 8, 400000, p('launcherMassDriver1InitialVelocity'),
      p('adaptiveNutBodyLength') / 2, p('launcherMassDriverScrewRevolutionsPerSecond'),
      p('launchVehicleMassDriverForwardAcceleration'), 3, 4, 12, 512, -Infinity, null, screwFlightMaterial(params)]
    const sync = new ScrewGeometry(...args), worker = await buildScrewGeometry(args)
    try {
      let maximum = 0
      for (const name of ['position', 'normal', 'uv']) {
        const a = sync.getAttribute(name).array, b = worker.getAttribute(name).array
        if (a.length !== b.length) throw new Error(`Worker ${name} count differs from synchronous geometry`)
        for (let i = 0; i < a.length; i++) maximum = Math.max(maximum, Math.abs(a[i] - b[i]))
      }
      if (sync.index.count !== worker.index.count) throw new Error('Worker triangle count differs')
      for (let i = 0; i < sync.index.count; i++) {
        if (sync.index.getX(i) !== worker.index.getX(i)) throw new Error('Worker triangle winding differs')
      }
      return maximum
    }
    finally { sync.dispose(); worker.dispose() }
  })
  assert.equal(workerMismatch, 0, 'Production geometry workers must preserve the shared profile, UVs and normals')
  const endCaps = await page.evaluate(async () => {
    const { Vector3, Raycaster, BackSide } = await import('/node_modules/three/build/three.module.js')
    const view = window.grapplerEngineering
    view.scene.updateMatrixWorld(true)
    const checks = []
    for (const screw of view.scene.getObjectsByProperty('name', 'engineeringScrew')) {
      const { length } = screw.geometry.parameters
      const material = screw.material.clone()
      try {
        const probe = screw.clone()
        probe.material = material
        probe.updateMatrixWorld(true)
        for (const end of [-1, 1]) {
          const origin = probe.localToWorld(new Vector3(0.03, end * (length / 2 + 0.5), 0.02))
          const ray = new Raycaster(origin, new Vector3(0, -end, 0))
          material.side = screw.material.side
          const front = ray.intersectObject(probe, false)[0]
          material.side = BackSide
          const back = ray.intersectObject(probe, false)[0]
          checks.push({ mirror: screw.scale.x, end, length, frontDistance: front?.distance, backDistance: back?.distance })
        }
      }
      finally { material.dispose() }
    }
    return checks
  })
  for (const cap of endCaps) {
    assert.ok(Math.abs(cap.frontDistance - 0.5) < 1e-5,
      `Screw ${cap.mirror}, end ${cap.end}: outward cap must be front-facing`)
    assert.ok(Math.abs(cap.backDistance - (cap.length + 0.5)) < 1e-5,
      `Screw ${cap.mirror}, end ${cap.end}: back-face culling must hide the near cap`)
  }
  async function assertContact() {
    const maximumGap = await page.evaluate(async () => {
      const { Vector3, Line3 } = await import('/node_modules/three/build/three.module.js')
      const { createEngineeringContact, createEngineeringScrewGeometry } = await import('/src/launcher/grapplerEngineeringProfile.js')
      const view = window.grapplerEngineering
      view.scene.updateMatrixWorld(true)
      const screws = view.scene.getObjectsByProperty('name', 'engineeringScrew')
      const pads = view.scene.getObjectsByProperty('name', 'engineeringPad')
      const contact = createEngineeringContact(view.params, view.state.speed, view.state.slotNumber - 1)
      let maximum = 0
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i], screw = screws[Math.floor(i / 2)], p = screw.geometry.parameters
        const vertices = pad.geometry.getAttribute('position')
        const front = pad.geometry.parameters.contactSide > 0
        // Every contact rib, not just the pad midpoint or its bounding box.
        for (let rib = 0; rib < 9; rib++) for (const corner of pad.geometry.parameters.contactCorners) {
          const point = new Vector3().fromBufferAttribute(vertices, rib * pad.geometry.parameters.ringWidth + corner)
          screw.worldToLocal(pad.localToWorld(point))
          const slice = createEngineeringScrewGeometry(view.params, contact, p.centre + point.y + 0.005, 0.01, p.starts, 1)
          try {
            const positions = slice.getAttribute('position')
            const target = new Vector3(point.x, -0.005, point.z)
            let gap = Infinity
            const { radialSamples, verticesPerFlight } = slice.parameters
            for (let flight = 0; flight < p.starts; flight++) for (let edge = 0; edge < radialSamples - 1; edge++) {
              const index = flight * verticesPerFlight + (front ? radialSamples : 0) + edge
              const a = new Vector3().fromBufferAttribute(positions, index)
              const b = new Vector3().fromBufferAttribute(positions, index + 1)
              gap = Math.min(gap, target.distanceTo(new Line3(a, b).closestPointToPoint(target, true, new Vector3())))
            }
            maximum = Math.max(maximum, gap)
          }
          finally { slice.dispose() }
        }
      }
      return maximum
    })
    assert.ok(maximumGap < 0.00005, `Pad contact is ${maximumGap} m from the screw face`)
  }
  const acceleration = await page.evaluate(() => {
    const view = window.grapplerEngineering
    if (!view) throw new Error('Grappler engineering view not initialized.')
    return {
      pads: view.scene.getObjectsByProperty('name', 'engineeringPad').length,
      screws: view.scene.getObjectsByProperty('name', 'engineeringScrew').length,
      rightTop: view.padEstimates[2].force.toArray(),
      rightBottom: view.padEstimates[3].force.toArray(),
      massPerSlot: view.report.massPerSlot,
      massPerPad: view.report.massPerPad,
    }
  })
  assert.equal(acceleration.pads, 4)
  assert.equal(acceleration.screws, 2)
  assert.ok(acceleration.rightTop[0] > 0 && acceleration.rightBottom[0] < 0)
  assert.equal(acceleration.rightTop[1], 0)
  assert.equal(acceleration.rightBottom[1], 0)
  assert.ok(acceleration.massPerSlot > 0)
  assert.equal(acceleration.massPerSlot, 4 * acceleration.massPerPad)
  await assertContact()
  await screenshot('drive')
  const braking = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.state.phase = 'deceleration'
    view.rebuild()
    let finite = true
    view.scene.traverse(object => {
      const position = object.geometry?.getAttribute('position')
      if (position) finite &&= [...position.array].every(Number.isFinite)
    })
    return {
      finite,
      rightTop: view.padEstimates[2].force.toArray(),
      rightBottom: view.padEstimates[3].force.toArray(),
      contactFaces: view.scene.getObjectsByProperty('name', 'engineeringPad').map(pad => pad.geometry.parameters.contactSide),
    }
  })
  assert.ok(braking.finite)
  assert.ok(braking.rightTop[0] < 0 && braking.rightBottom[0] > 0)
  assert.equal(braking.rightTop[1], 0)
  assert.equal(braking.rightBottom[1], 0)
  assert.deepEqual(braking.contactFaces, [1, 1, 1, 1])
  await assertContact()
  await screenshot('brake')
  for (const phase of ['acceleration', 'deceleration']) for (const angle of [-30, 30]) for (const speed of [2000, 5500]) {
    await page.evaluate(({ phase, angle, speed }) => {
      const view = window.grapplerEngineering
      Object.assign(view.state, { phase, angle, speed })
      view.rebuild()
    }, { phase, angle, speed })
    await assertContact()
  }
  for (const phase of ['acceleration', 'deceleration']) {
    await page.evaluate(phase => {
      const view = window.grapplerEngineering
      view.params.launcherMassDriverScrewRevolutionsPerSecond.value = 200
      view.state.phase = phase
      view.rebuild()
    }, phase)
    await assertContact()
  }
  // Actual orbit and zoom interactions, not just programmatic camera movement.
  const before = await page.evaluate(() => window.grapplerEngineering.camera.position.toArray())
  await page.mouse.move(720, 500)
  await page.mouse.down()
  await page.mouse.move(830, 550, { steps: 6 })
  await page.mouse.up()
  await page.mouse.wheel({ deltaY: -200 })
  const after = await page.evaluate(() => {
    const view = window.grapplerEngineering
    view.controls.update()
    return view.camera.position.toArray()
  })
  assert.notDeepEqual(after, before)
  await page.evaluate(async () => {
    const { ScrewGeometry } = await import('/src/launcher/ScrewGeometry.js')
    const { screwFlightMaterial } = await import('/src/launcher/screwFlightProfile.js')
    const view = window.grapplerEngineering, p = key => view.params[key].value
    for (const screw of view.scene.getObjectsByProperty('name', 'engineeringScrew')) {
      const { centre, length, starts } = screw.geometry.parameters
      const geometry = new ScrewGeometry(length, p('launcherMassDriverScrewShaftOuterRadius'),
        p('launcherMassDriverScrewShaftInnerRadius'), p('launcherMassDriverScrewThreadRadius'),
        p('launcherMassDriverScrewThreadThickness'), p('launcherMassDriverScrewThreadTaperRatio'), starts,
        centre - length / 2, p('launcherMassDriver1InitialVelocity'), p('adaptiveNutBodyLength') / 2,
        p('launcherMassDriverScrewRevolutionsPerSecond'), p('launchVehicleMassDriverForwardAcceleration'),
        3, 16, 50, 8192, -Infinity, null, screwFlightMaterial(view.params))
      screw.geometry.dispose()
      screw.geometry = geometry
    }
  })
  await screenshot('production-generator')
}
