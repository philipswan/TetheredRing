// Run with ?preset=newZealandLauncher using scripts/smoke.mjs.
export default async ({ page, screenshot }) => {
  await page.waitForFunction(() => globalThis.tetheredRing?.app?.launchSystem?.tubeSuspension && globalThis.tetheredRing?.app?.launchSystem?.tubeStabilization)
  const result = await page.evaluate(async () => {
    const app = globalThis.tetheredRing.app
    app.renderer.setAnimationLoop(null)
    const { Vector3 } = await globalThis.tetheredRing.THREE
    const { MooringCables } = await import('/src/launcher/MooringCables.js')
    const { suspensionBranches } = await import('/src/launcher/suspensionTethers.js')
    const l = app.launchSystem, suspension = l.tubeSuspension, stabilization = l.tubeStabilization
    if (!suspension.root.children.length) throw new Error('Suspension tethers not attached to scene')
    const attachmentSpacing = app.store.derived.launcherSuspensionAttachmentSpacing.value
    for (const s of suspension.stations) {
      if (s.count !== Math.min(2 ** 12, Math.max(1, Math.ceil((s.end - s.start) / attachmentSpacing)))) throw new Error('Attachment spacing not preserved')
    }
    // Spacing tracks the local cable length: trunks crowd together as the tube climbs towards the ring.
    const firstSpacing = suspension.stations[1].distance - suspension.stations[0].distance
    const lastSpacing = suspension.stations.at(-1).distance - suspension.stations.at(-2).distance
    if (!(firstSpacing > 3 * lastSpacing)) throw new Error('Suspension spacing is not proportional to cable length')
    const station = suspension.stations[Math.floor(suspension.stations.length / 2)]
    const { branches } = suspensionBranches({ tubeCurve: l.evacuatedTubeCurve, ringCurves: suspension.ringCurves,
      ringLength: app.ring.mainRingCurve.getLength(), ringPosition: 0.75, station, tubeRadius: l.tubeModelObject.radius })
    const leaves = branches.filter(b => b.attachment)
    for (const b of leaves) {
      if (b.points.at(-1).distanceTo(b.attachment.curve.getPointAt(b.attachment.parameter)) > 1e-6) throw new Error('Fork missed its attachment curve')
    }
    const apex = new Vector3(0, 500, 0), anchor = new Vector3(-500, 0, 0)
    const attachments = Array.from({ length: 16 }, (_, i) => new Vector3((i - 7.5) * 4, 500 + Math.sin(i), 0))
    const mooring = MooringCables.prototype.branches.call({ cableRadius: 0.1, shape: 2, toLocal: (p, target) => target.copy(p) }, apex, anchor, attachments)
    const mooringLeaves = mooring.filter(b => b.attachment)
    if (mooringLeaves.length !== 16 || mooring[0].points[0].distanceTo(anchor) > 1e-8) throw new Error('Mooring topology changed')
    for (const b of mooringLeaves) if (Math.min(...attachments.map(p => p.distanceTo(b.points.at(-1)))) > 1e-8) throw new Error('Mooring attachment moved')
    const { PixelLOD } = await import('/src/scene/PixelLOD.js')
    const budget = PixelLOD.buildBudget
    PixelLOD.buildBudget = Infinity
    const chunk = suspension.root.children[Math.floor(suspension.root.children.length / 2)]
    chunk._build(chunk.pixelLevels[0])
    // The stabilization tethers run down to ground anchors on both sides, fainter than the suspension.
    if (!stabilization.root.children.length) throw new Error('Stabilization tethers not attached to scene')
    const sides = new Set(stabilization.root.children.map(c => c.userData.distance))
    if (stabilization.root.children.length < 1.5 * sides.size) throw new Error('Expected stabilization tethers on both sides')
    const stabilizationChunk = stabilization.root.children[Math.floor(stabilization.root.children.length / 2)]
    stabilizationChunk._build(stabilizationChunk.pixelLevels[0])
    PixelLOD.buildBudget = budget
    const geometry = chunk.pixelLevels[0].object.geometry
    for (const x of geometry.attributes.position.array) if (!Number.isFinite(x)) throw new Error('Non-finite suspension geometry')
    const stabilizationGeometry = stabilizationChunk.pixelLevels[0].object.geometry
    for (const x of stabilizationGeometry.attributes.position.array) if (!Number.isFinite(x)) throw new Error('Non-finite stabilization geometry')
    const target = app.planetCoordSys.localToWorld(chunk.position.clone())
    const up = target.clone().sub(app.planetCoordSys.getWorldPosition(new Vector3())).normalize()
    const side = new Vector3().crossVectors(up, new Vector3(0, 1, 0)).normalize()
    const position = target.clone().addScaledVector(side, 14000).addScaledVector(up, 3000)
    app.camera.setState({ position: position.toArray(), target: target.toArray(), up: up.toArray() })
    app.camera3d.fov = 60; app.camera3d.updateProjectionMatrix()
    app.renderer.setAnimationLoop(() => app.frame())
    return { stations: suspension.root.children.length, bottomAttachments: leaves.filter(b => b.end === 0).length,
      ringAttachments: leaves.filter(b => b.end === 1).length, mooringLeaves: mooringLeaves.length, renderedVertices: geometry.attributes.position.count,
      stabilizationStations: stabilization.root.children.length, stabilizationVertices: stabilizationGeometry.attributes.position.count }
  })
  console.log(JSON.stringify(result))
  await new Promise(resolve => setTimeout(resolve, 5000))
  await screenshot('suspension')
  // Repeated updates and toggling must remove old independent suspension groups.
  await page.evaluate(() => {
    const app = globalThis.tetheredRing.app
    app.renderer.setAnimationLoop(null)
    app.updateLauncher()
    for (const name of ['tubeSuspensionTethers', 'tubeStabilizationTethers']) {
      if (app.planetCoordSys.children.filter(c => c.name === name).length !== 1) throw new Error(`${name} groups leaked on rebuild`)
    }
    app.store.set('showSuspensionTethers', false); app.store.set('showStabilizationTethers', false); app.store.derive(); app.updateLauncher()
    for (const name of ['tubeSuspensionTethers', 'tubeStabilizationTethers']) {
      if (app.planetCoordSys.children.some(c => c.name === name)) throw new Error(`${name} toggle did not remove cables`)
    }
    app.store.set('showSuspensionTethers', true); app.store.set('showStabilizationTethers', true); app.store.derive(); app.updateLauncher()
    app.renderer.setAnimationLoop(() => app.frame())
  })
}
