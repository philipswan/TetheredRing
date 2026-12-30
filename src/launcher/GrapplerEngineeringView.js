import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import GUI from 'three/addons/libs/lil-gui.module.min.js'
import { createParameterDefinitions } from '../params/parameterDefinitions.js'
import { ParameterStore } from '../params/ParameterStore.js'
import { applyPreset } from '../presets/presets.js'
import { createEngineeringContact, createEngineeringPadGeometry, createEngineeringScrewGeometry,
  engineeringFlightFaceAngle, engineeringFlightProfile } from './grapplerEngineeringProfile.js'
import { estimateGrapplerStrength, estimateGrapplerPad } from './grapplerStrength.js'
import { sampleGrapplerPeakForce } from './grapplerForceScale.js'
import { grapplerArmGeometry } from './grapplerArmGeometry.js'
import { grapplerPadMount } from './grapplerPadMount.js'
import { screwThreadLayout } from './launcherPhysics.js'
import { GrapplerPlaybackClock } from './GrapplerPlaybackClock.js'
import { createGrapplerLaunchPlayback } from './grapplerLaunchPlayback.js'
import { createGrapplerPlaybackGeometry } from './grapplerPlaybackGeometry.js'
import { installGrapplerShotControls } from './GrapplerShotApp.js'
import { GrapplerForceChartView } from './GrapplerForceChartView.js'
import { meanLoadedPadForce } from './grapplerForceChart.js'
import { GrapplerPlanBuilder } from './GrapplerPlanBuilder.js'
import { restoreGrapplerPlan } from './grapplerCompiledPlan.js'
import { track } from '../core/PendingWork.js'

const format = value => value.toLocaleString('en-US', { maximumFractionDigits: 2 })
const forceColors = { total: '#ffdd66', x: '#ff8877', y: '#88ee99', z: '#66ccff' }

export function startGrapplerEngineeringView(container) {
  const definitions = createParameterDefinitions()
  applyPreset('toMarsHawaii', definitions, {})
  definitions.launcherArchitecture.value = 1
  const store = new ParameterStore(definitions)
  const params = store.derived
  const p = key => params[key].value
  let launch = createGrapplerLaunchPlayback(params)
  let forceWindow = { start: 0, end: launch.endTime }
  let peakForce = sampleGrapplerPeakForce(params, launch, forceWindow).maxForce
  const clock = new GrapplerPlaybackClock(launch.endTime)
  let shotApp, planBuilder, pendingBuild = false, buildError = null, buildVersion = 0, peakVersion = 0
  let planningReady = Promise.resolve()
  container.replaceChildren()
  container.style.cssText = 'position:fixed;inset:0;background:#18212a'
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  container.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x18212a)
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000)
  camera.up.set(0, 0, 1)
  camera.position.set(8, -9, 7)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.target.set(0, 0, p('launcherMassDriverScrewUpwardsOffset'))
  controls.update()
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2))
  const light = new THREE.DirectionalLight(0xffffff, 3)
  light.position.set(3, -4, 8)
  scene.add(light)
  const model = new THREE.Group()
  scene.add(model)
  const hud = document.createElement('pre')
  hud.className = 'grappler-engineering-hud'
  hud.style.cssText = 'position:absolute;left:16px;top:8px;color:#fff;background:#101820e8;padding:12px;font:12px/1.5 monospace;max-width:52vw;white-space:pre-wrap;pointer-events:none'
  container.appendChild(hud)
  const forceReadout = document.createElement('div')
  forceReadout.className = 'grappler-force-readout'
  forceReadout.style.cssText = 'position:absolute;right:16px;bottom:16px;background:#101820e8;padding:12px;font:13px/1.6 monospace;pointer-events:none;color:#fff'
  const forceTitle = document.createElement('div')
  forceReadout.appendChild(forceTitle)
  const forceRows = Object.fromEntries(Object.entries(forceColors).map(([component, color]) => {
    const row = document.createElement('div')
    row.style.color = color
    row.dataset.component = component
    forceReadout.appendChild(row)
    return [component, row]
  }))
  const scaleReadout = document.createElement('div')
  forceReadout.appendChild(scaleReadout)
  container.appendChild(forceReadout)
  const buildStatus = document.createElement('div')
  buildStatus.className = 'grappler-plan-progress'
  buildStatus.setAttribute('role', 'status')
  buildStatus.style.cssText = 'position:absolute;left:50%;bottom:24px;transform:translateX(-50%);background:#101820f0;color:#fff;padding:16px;width:320px;font:14px/1.5 sans-serif;z-index:10;pointer-events:none'
  const buildLabel = document.createElement('div')
  const buildProgress = document.createElement('progress')
  buildProgress.max = 1
  buildProgress.style.cssText = 'width:100%;height:16px;accent-color:#57c78b'
  buildProgress.setAttribute('aria-label', 'Scheduled grappler plan build')
  const buildStyle = document.createElement('style')
  buildStyle.textContent = '@keyframes grapplerPlanPulse { 50% { opacity:0.45 } } .grappler-plan-progress progress { animation:grapplerPlanPulse 1.5s ease-in-out infinite } @media (prefers-reduced-motion:reduce) { .grappler-plan-progress progress { animation:none } }'
  buildStatus.append(buildStyle, buildLabel, buildProgress)
  buildStatus.hidden = true
  container.appendChild(buildStatus)
  const state = {
    mode: 'Launch playback', time: 0, slotNumber: Math.floor(p('adaptiveNutNumGrapplers') / 2) + 1, nSlots: 1,
    phase: 'acceleration', speed: p('launcherMassDriverExitVelocity'),
    acceleration: p('launchVehicleMassDriverForwardAcceleration'), deceleration: 1500,
    angle: 0, engagedSlots: Math.max(1, Math.floor(p('adaptiveNutNumGrapplers') * 0.75)),
  }
  const gui = new GUI({ title: 'Grappler subsystem' })
  gui.add(state, 'mode', ['Launch playback', 'Controlled load']).name('View').onChange(() => {
    shotApp.shots.pause()
    if (state.mode === 'Controlled load') manualFolder.show(); else manualFolder.hide()
    rebuild()
  })
  const playbackFolder = gui.addFolder('Launch playback')
  const sequencingModes = definitions.adaptiveNutGrapplerSequencingMode.options
  playbackFolder.add(store.values, 'adaptiveNutGrapplerSequencingMode', { Original: sequencingModes.Original,
    'Constant rate': sequencingModes.OriginalConstantRate, Scheduled: sequencingModes.Scheduled }).name('Grappler mode')
    .onChange(() => parametersChanged())
  const slotController = playbackFolder.add(state, 'slotNumber', 1, p('adaptiveNutNumGrapplers'), 1)
    .name('First grappler slot').onChange(rebuild)
  const countController = playbackFolder.add(state, 'nSlots', 1, p('adaptiveNutNumGrapplers'), 1)
    .name('nSlots').onChange(rebuild)
  const manualFolder = gui.addFolder('Controlled load')
  manualFolder.add(state, 'phase', ['acceleration', 'deceleration']).onChange(rebuild)
  manualFolder.add(state, 'speed', p('launcherMassDriver1InitialVelocity'), 12000, 1).name('Speed (m/s)').onChange(rebuild)
  manualFolder.add(state, 'acceleration', 1, 1000, 1).name('Drive proper a (m/s2)').onChange(rebuild)
  manualFolder.add(state, 'deceleration', 1, 5000, 1).name('Brake proper a (m/s2)').onChange(rebuild)
  manualFolder.add(state, 'angle', -p('adaptiveNutGrapplerMaxRangeOfMotion') * 360,
    p('adaptiveNutGrapplerMaxRangeOfMotion') * 360, 0.1).name('Pad travel (deg)').onChange(rebuild)
  manualFolder.add(state, 'engagedSlots', 1, p('adaptiveNutNumGrapplers'), 1).name('Engaged slots').onChange(rebuild)
  manualFolder.hide()
  const materialFolder = gui.addFolder('Assumed arm material')
  for (const [key, label] of [
    ['adaptiveNutArmMaterialDensity', 'Density (kg/m3)'],
    ['adaptiveNutArmMaterialYieldStrength', 'Yield (Pa)'],
    ['adaptiveNutArmMaterialElasticModulus', 'Young modulus (Pa)'],
    ['adaptiveNutArmSafetyFactor', 'Safety factor'],
  ]) {
    const definition = definitions[key]
    materialFolder.add(store.values, key, definition.min, definition.max).name(label).onChange(() => parametersChanged())
  }
  const flightFolder = gui.addFolder('Centrifugal flight profile')
  for (const [key, label] of [
    ['launcherMassDriverScrewRevolutionsPerSecond', 'Screw rotation (rev/s)'],
    ['launcherMassDriverScrewMaterialDensity', 'Flight density (kg/m3)'],
    ['launcherMassDriverScrewMaterialYieldStrength', 'Flight yield (Pa)'],
    ['launcherMassDriverScrewEngineeringFactor', 'Flight engineering factor'],
    ['launcherMassDriverScrewThreadThickness', 'Reference thickness (m)'],
    ['launcherMassDriverScrewThreadTaperRatio', 'Tip/reference ratio'],
  ]) {
    const definition = definitions[key]
    flightFolder.add(store.values, key, Math.max(definition.min, 0.001), definition.max)
      .name(label).onChange(() => parametersChanged())
  }
  flightFolder.close()
  const steel = new THREE.MeshPhongMaterial({ color: 0xb89569 })
  const screwMaterial = new THREE.MeshPhongMaterial({ color: 0x879cae, transparent: true, opacity: 0.55 })
  const padMaterial = new THREE.MeshPhongMaterial({ color: 0x57c78b })
  const detachedPadMaterial = new THREE.MeshPhongMaterial({ color: 0xdbab58 })
  const bodyMaterial = new THREE.MeshPhongMaterial({ color: 0x8a648e, transparent: true, opacity: 0.45 })
  const sharedMaterials = new Set([steel, screwMaterial, padMaterial, detachedPadMaterial, bodyMaterial])
  let report, snapshot, snapshots = [], padEstimates = []
  const forceChart = new GrapplerForceChartView(store, gui, container, launch, range => {
    updateForceScale(range)
    rebuild()
  })

  forceChart.sample = (source) => planBuilder && source.launch === launch
    ? planBuilder.request('chart')
    : null

  function parametersChanged({ pause = true } = {}) {
    if (pause) {
      shotApp?.shots.pause()
      clock.pause()
    }
    const version = ++buildVersion
    peakVersion++
    planBuilder?.dispose()
    planBuilder = null
    pendingBuild = false
    buildError = null
    buildStatus.hidden = true
    forceChart.cancelSample()
    store.derive()
    if (p('adaptiveNutGrapplerSequencingMode') === 'scheduled') {
      pendingBuild = true
      // The existing scene remains available to orbit while the new plan builds.
      buildStatus.hidden = false
      buildProgress.hidden = false
      buildProgress.value = 0
      buildLabel.textContent = 'Building Scheduled grappler plan... 0%'
      try { planBuilder = new GrapplerPlanBuilder() }
      catch (error) { showBuildError(error); return }
      const builder = planBuilder
      const buildWindow = { ...forceWindow }
      planningReady = track(builder.request('build', { params, window: buildWindow }, ({ label, fraction }) => {
        if (version !== buildVersion) return
        buildProgress.value = Math.max(buildProgress.value, fraction)
        buildLabel.textContent = `${label}... ${Math.round(buildProgress.value * 100)}%`
      }).then(({ compiled, peak }) => {
        if (version !== buildVersion) return
        launch = createGrapplerLaunchPlayback(params)
        launch.nut.plans.set('0.000000', restoreGrapplerPlan(compiled))
        peakForce = peak
        pendingBuild = false
        buildStatus.hidden = true
        finishParametersChanged()
        if (buildWindow.start !== forceWindow.start || buildWindow.end !== forceWindow.end) {
          updateForceScale(forceWindow, { force: true })
        }
      }).catch(error => {
        if (version === buildVersion) showBuildError(error)
      }))
      return planningReady
    }
    launch = createGrapplerLaunchPlayback(params)
    updateForceScale(forceWindow, { force: true })
    finishParametersChanged()
  }

  function showBuildError(error) {
    // Keep rebuild guarded: a worker failure must never fall back to blocking planning.
    pendingBuild = true
    buildError = error.message
    buildStatus.hidden = false
    buildProgress.hidden = true
    buildLabel.textContent = `Plan build failed: ${error.message}. Change Grappler mode to retry.`
  }

  function finishParametersChanged() {
    clock.setEndTime(launch.endTime)
    slotController.max(p('adaptiveNutNumGrapplers'))
    countController.max(p('adaptiveNutNumGrapplers'))
    state.slotNumber = Math.min(state.slotNumber, p('adaptiveNutNumGrapplers'))
    rebuild()
  }

  function updateForceScale(window, { force = false } = {}) {
    if (!force && window.start === forceWindow.start && window.end === forceWindow.end) return
    forceWindow = { ...window }
    if (pendingBuild) return
    if (planBuilder) {
      const version = ++peakVersion
      const builder = planBuilder
      track(builder.request('peak', { window: forceWindow }).then(peak => {
        if (version !== peakVersion || builder !== planBuilder) return
        peakForce = peak
        rebuild()
      }).catch(error => {
        if (builder === planBuilder && error.name !== 'AbortError') showBuildError(error)
      }))
      return
    }
    peakForce = sampleGrapplerPeakForce(params, launch, forceWindow).maxForce
  }
  function slotIndices() {
    return Array.from({ length: state.nSlots }, (_, i) => state.slotNumber - 1 + i)
  }

  function mesh(geometry, material) {
    const object = new THREE.Mesh(geometry, material)
    model.add(object)
    return object
  }
  function member(from, to, radius) {
    const object = mesh(new THREE.CylinderGeometry(radius, radius, from.distanceTo(to), 12), steel)
    object.position.copy(from).add(to).multiplyScalar(0.5)
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
    return object
  }
  function label(text, position, color) {
    const canvas = document.createElement('canvas')
    canvas.width = 512; canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#101820'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = color
    ctx.font = '24px monospace'
    ctx.fillText(text, 8, 42)
    const material = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false })
    const sprite = new THREE.Sprite(material)
    sprite.position.copy(position)
    sprite.scale.set(2.3, 0.29, 1)
    model.add(sprite)
  }
  function arrow(force, origin, scale, color, component) {
    if (force.length() < 1e-9) return
    const length = force.length() * scale
    const object = new THREE.ArrowHelper(force.clone().normalize(), origin, length, color, Math.min(0.22, length / 4), Math.min(0.1, length / 8))
    object.name = 'engineeringForce'
    object.userData = { component, force: force.toArray(), newtons: force.length(), scale }
    model.add(object)
  }
  function drawPadForces(force, origin) {
    if (peakForce <= 0) return
    const scale = 2 / Math.max(1, peakForce)
    arrow(force, origin, scale, forceColors.total, 'total')
    for (const axis of ['x', 'y', 'z']) {
      arrow(new THREE.Vector3().setComponent({ x: 0, y: 1, z: 2 }[axis], force[axis]), origin, scale, forceColors[axis], axis)
    }
  }
  function updateForceReadout() {
    const system = state.mode === 'Launch playback' ? meanLoadedPadForce(params, snapshot) : null
    for (const [component, row] of Object.entries(forceRows)) {
      const mean = system ? system[component] : padEstimates.reduce((sum, { contactForce }) =>
        sum + (component === 'total' ? contactForce.length() : Math.abs(contactForce[component])), 0) / padEstimates.length
      row.textContent = `${component === 'total' ? '|F| ' : `|F${component}|`}: ${format(mean / 1000)} kN`
      row.dataset.newtons = mean
    }
    forceTitle.textContent = system ? `Mean force per loaded pad (${system.loadedPads} loaded)` :
      `Mean force per pad (${padEstimates.length} pads)`
    scaleReadout.textContent = peakForce > 0
      ? `2 m = ${format(peakForce / 1000)} kN (sampled shot peak)`
      : 'No screw load in this shot window'
  }
  function clearModel() {
    const geometries = new Set(), materials = new Set()
    model.traverse(object => {
      if (object.geometry) geometries.add(object.geometry)
      for (const material of [object.material].flat().filter(Boolean)) {
        if (!sharedMaterials.has(material)) materials.add(material)
      }
    })
    for (const geometry of geometries) geometry.dispose()
    for (const material of materials) { material.map?.dispose(); material.dispose() }
    model.clear()
  }
  function rebuild() {
    if (pendingBuild) return
    clearModel()
    state.time = clock.time
    state.nSlots = Math.max(1, Math.min(p('adaptiveNutNumGrapplers'),
      Number.isFinite(state.nSlots) ? Math.round(state.nSlots) : 1))
    const maximumFirstSlot = p('adaptiveNutNumGrapplers') - state.nSlots + 1
    state.slotNumber = Math.max(1, Math.min(maximumFirstSlot,
      Number.isFinite(state.slotNumber) ? Math.round(state.slotNumber) : 1))
    slotController.max(maximumFirstSlot)
    forceChart.update(launch)
    if (state.mode === 'Controlled load') manualFolder.show(); else manualFolder.hide()
    if (state.mode === 'Launch playback') rebuildLaunch(); else rebuildControlled()
    updateForceReadout()
    for (const controller of gui.controllersRecursive()) controller.updateDisplay()
  }
  function rebuildControlled() {
    padMaterial.color.setHex(0x57c78b)
    const radius = (p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad') +
      p('launcherMassDriverScrewThreadRadius')) / 2
    const angle = state.angle * Math.PI / 180
    const engaged = Array.from({ length: state.engagedSlots }, (_, index) => ({ index, radius, angle, y: 0 }))
    const trainMass = ['launcherAdaptiveNutMass', 'launchSledMass', 'launchVehicleEmptyMass',
      'launchVehiclePayloadMass', 'launchVehiclePropellantMass'].reduce((sum, key) => sum + p(key), 0)
    const forces = { acceleration: trainMass * state.acceleration, deceleration: -p('launcherAdaptiveNutMass') * state.deceleration }
    report = estimateGrapplerStrength(params, Object.entries(forces).map(([phase, forwardForce], i) => ({
      time: i, forwardForce, speed: state.speed, engaged, phase,
      faceAngleAt: r => engineeringFlightFaceAngle(params, r, state.speed, phase === 'acceleration' ? -1 : 1),
    })))
    const profile = engineeringFlightProfile(params)
    const outerPitch = state.speed / (2 * Math.PI * p('launcherMassDriverScrewRevolutionsPerSecond') * profile.tip)
    const rootWidthLimited = profile.rootThickness * Math.hypot(outerPitch, 1) / outerPitch > profile.root
    const layout = screwThreadLayout(params)
    const contactSide = state.phase === 'acceleration' ? -1 : 1
    const spacing = p('adaptiveNutGrapplerLength') / p('adaptiveNutNumGrapplers')
    const span = (state.nSlots - 1) * spacing
    const contacts = slotIndices().map(slot => createEngineeringContact(params, state.speed, slot))
    let referencePhase, referenceY
    padEstimates = []
    for (const [index, contact] of contacts.entries()) {
      const slotY = index * spacing - span / 2
      const { geometry: padTemplate, offset } = createEngineeringPadGeometry(params, contact, contactSide)
      referencePhase ??= offset.phase
      referenceY ??= offset.y + span / 2
      const padAngle = angle + referencePhase - offset.phase
      const operatingPoint = { forwardForce: forces[state.phase] / (4 * state.engagedSlots), speed: state.speed,
        radius, angle: padAngle, y: offset.y - referenceY, anchorY: slotY,
        padMount: grapplerPadMount(padTemplate), padRadius: offset.r,
        faceAngleAt: r => engineeringFlightFaceAngle(params, r, state.speed, contactSide) }
      for (const side of [-1, 1]) {
        if (index === 0) {
          const screw = mesh(createEngineeringScrewGeometry(params, contact, referenceY, 2 + span,
            layout.startsAt(contact.centre)), screwMaterial)
          screw.scale.x = side
          screw.position.set(side * p('launcherMassDriverScrewSidewaysOffset'), 0,
            p('launcherMassDriverScrewUpwardsOffset'))
          screw.name = 'engineeringScrew'
          screw.rotateY(side * (angle + referencePhase))
        }
        for (const row of [0, Math.PI]) {
          const estimate = estimateGrapplerPad(params, { ...operatingPoint, side, row, padMirror: side })
          padEstimates.push(estimate)
          const geometry = grapplerArmGeometry(params, { ...operatingPoint, radius: offset.r, side, row, padMirror: side })
          const shaft = member(geometry.postStart, geometry.postEnd, p('adaptiveNutGrapplerBallJointRadius') / 2)
          shaft.name = 'engineeringPadShaft'
          shaft.userData = { slotIndex: state.slotNumber - 1 + index, side, row }
          for (const { base, pivot } of geometry.arms) {
            member(base, pivot, p('adaptiveNutGrapplerCylinderRadius') / 2)
            const housingEnd = base.clone().lerp(pivot, 0.55)
            member(base, housingEnd, p('adaptiveNutGrapplerCylinderRadius'))
            const ball = mesh(new THREE.SphereGeometry(p('adaptiveNutGrapplerBallJointRadius'), 12, 8), steel)
            ball.position.copy(pivot)
          }
          const padGeometry = padTemplate.clone()
          padGeometry.parameters = { ...padTemplate.parameters }
          const pad = mesh(padGeometry, padMaterial)
          pad.name = 'engineeringPad'
          pad.userData.slotIndex = state.slotNumber - 1 + index
          Object.assign(pad.userData, { side, row })
          pad.scale.x = side
          pad.rotation.y = side * padAngle + row
          pad.position.copy(geometry.origin)
          const force = estimate.contactForce
          drawPadForces(force, geometry.origin)
          label(`${row === 0 ? 'Top' : 'Bottom'} ${side < 0 ? 'L' : 'R'} ${format(force.length() / 1000)} kN`,
            geometry.origin.clone().addScaledVector(force, peakForce > 0 ? 2 / peakForce : 0)
              .add(new THREE.Vector3(0, 0, 0.25)), forceColors.total)
        }
      }
      padTemplate.dispose()
    }
    const body = mesh(new THREE.BoxGeometry(p('adaptiveNutWidth'), 0.6 + span, p('adaptiveNutHeight')), bodyMaterial)
    body.position.z = p('adaptiveNutUpwardsOffset')
    const peakA = report.phases.acceleration, peakB = report.phases.deceleration
    hud.textContent = `Grappler subsystem - ${state.phase} (3D forces; X-Z sizing)\n${state.nSlots} slots: ${4 * state.nSlots} pads, ${12 * state.nSlots} arms, ${4 * state.nSlots} posts\n` +
      `Controlled operating point (NOT a solved trajectory peak)\nSpeed ${format(state.speed)} m/s; ${state.engagedSlots}/${p('adaptiveNutNumGrapplers')} slots engaged\n` +
      `Centrifugal flight: root ${format(profile.rootThickness * 1000)} mm; tip ${format(profile.tipThickness * 1000)} mm\n` +
      `Flat outer span ${format((profile.tip - Math.max(profile.root, profile.taperStart)) * 1000)} mm\n` +
      (contacts[0].inner < profile.taperStart ? 'WARNING: centrifugal taper extends into the pad contact span.\n' : '') +
      (rootWidthLimited ? 'WARNING: projected root width is limited by the shaft at this lead.\n' : '') +
      `X-Z acceleration pad load ${format(peakA.force.length() / 1000)} kN; braking ${format(peakB.force.length() / 1000)} kN\n` +
      `Estimated hardware ${format(report.massPerPad)} kg/pad; ${format(report.massPerSlot)} kg/slot\n` +
      `All slots ${format(report.totalGrapplerMass)} kg (not total nut mass)\n` +
      `Required rod radii: drive ${format(Math.max(...peakA.arms.map(a => a.radius)) * 1000)} mm; ` +
      `brake ${format(Math.max(...peakB.arms.map(a => a.radius)) * 1000)} mm\n` +
      `Yellow: total force; red/green/blue: X/Y/Z\nForward/backward forces excluded from strength sizing.\n` +
      `Geometry shows configured hardware, not automatically resized parts.\n` +
      `Assumptions: steel, guided arms, equal sharing, safety factor ${p('adaptiveNutArmSafetyFactor')}.\n` +
      `Excludes body, guide reinforcement, hydraulics, coils, fatigue, impact.\n` +
      `Drag to orbit; wheel to zoom; right-drag to pan.`;
  }
  function rebuildLaunch() {
    snapshots = slotIndices().map(slot => launch.atTime(clock.time, slot))
    snapshot = snapshots[0]
    const referenceDistance = (snapshot.slotDistance + snapshots.at(-1).slotDistance) / 2
    const centres = snapshots.map(sample => sample.distance + sample.offset.y)
    const start = Math.max(launch.screwStartDistance, Math.min(...centres) - 1)
    const end = Math.min(launch.motion.screwEndDistance, Math.max(...centres) + 1)
    const screwWindow = end > start ? { start, end } : null
    const turns = (snapshot.globalTime * p('launcherMassDriverScrewRevolutionsPerSecond')) % 1
    const radius = (p('launcherMassDriverScrewShaftOuterRadius') + p('adaptiveNutShaftToGrapplerPad') +
      p('launcherMassDriverScrewThreadRadius')) / 2
    padEstimates = []
    for (const [index, sample] of snapshots.entries()) {
      const slotY = sample.slotDistance - referenceDistance
      const frame = createGrapplerPlaybackGeometry(params, sample, launch.motion, launch.threadLayout,
        { includeScrews: index === 0, screwWindow })
      const loadedFace = sample.faceMix === (sample.forwardForce < 0 ? 1 : 0)
      const loaded = sample.pose.attached && loadedFace && sample.engagedSlots > 0
      const forwardForce = loaded ? sample.forwardForce / (4 * sample.engagedSlots) : 0
      const operatingPoint = { forwardForce, speed: sample.poseSpeed, radius,
        angle: frame.padAngle, y: frame.padY + slotY, anchorY: slotY,
        padMount: grapplerPadMount(frame.padGeometry), padTwist: frame.padTwist, padRadius: frame.padRadius,
        faceAngleAt: r => engineeringFlightFaceAngle(params, r, sample.poseSpeed, sample.faceMix > 0.5 ? 1 : -1) }
      for (const side of [-1, 1]) {
        for (const part of frame.screws) {
          const screw = mesh(part.geometry, screwMaterial)
          screw.name = 'engineeringScrew'
          screw.scale.x = -side
          screw.rotation.y = side * turns * 2 * Math.PI
          screw.position.set(side * p('launcherMassDriverScrewSidewaysOffset'), part.y + slotY,
            p('launcherMassDriverScrewUpwardsOffset'))
        }
        for (const row of [0, Math.PI]) {
          const geometry = grapplerArmGeometry(params, { ...operatingPoint, radius: frame.padRadius, side, row })
          const shaft = member(geometry.postStart, geometry.postEnd, p('adaptiveNutGrapplerBallJointRadius') / 2)
          shaft.name = 'engineeringPadShaft'
          shaft.userData = { slotIndex: sample.slotIndex, side, row }
          for (const { base, pivot } of geometry.arms) {
            member(base, pivot, p('adaptiveNutGrapplerCylinderRadius') / 2)
            member(base, base.clone().lerp(pivot, 0.55), p('adaptiveNutGrapplerCylinderRadius'))
            mesh(new THREE.SphereGeometry(p('adaptiveNutGrapplerBallJointRadius'), 12, 8), steel).position.copy(pivot)
          }
          const pad = mesh(frame.padGeometry, sample.pose.attached ? padMaterial : detachedPadMaterial)
          pad.name = 'engineeringPad'
          pad.userData.slotIndex = sample.slotIndex
          Object.assign(pad.userData, { side, row })
          pad.scale.x = -side
          pad.rotation.y = side * frame.padAngle + row
          pad.rotateZ(-side * frame.padTwist)
          pad.position.copy(geometry.origin)
          const estimate = estimateGrapplerPad(params, { ...operatingPoint, side, row })
          padEstimates.push(estimate)
          drawPadForces(estimate.contactForce, geometry.origin)
        }
      }
    }
    const body = mesh(new THREE.BoxGeometry(p('adaptiveNutWidth'),
      0.6 + snapshots.at(-1).slotDistance - snapshot.slotDistance, p('adaptiveNutHeight')), bodyMaterial)
    body.position.z = p('adaptiveNutUpwardsOffset')
    report = { instantaneous: true, time: snapshot.time, phase: snapshot.phase,
      engagedSlots: snapshot.engagedSlots, selectedSlot: snapshot.slotIndex, nSlots: snapshots.length, pad: padEstimates[0] }
    hud.textContent = `Grappler launch playback — ${snapshot.phase}\n` +
      `t = ${format(snapshot.time)} / ${format(launch.endTime)} s; slots ${snapshot.slotIndex + 1}` +
      `${state.nSlots > 1 ? `–${snapshots.at(-1).slotIndex + 1}` : ''} / ${p('adaptiveNutNumGrapplers')}\n` +
      `Speed ${format(snapshot.speed)} m/s; distance ${format(snapshot.distance / 1000)} km\n` +
      `${snapshot.pose.attached ? 'Attached' : 'Detached'}; ${snapshot.engagedSlots}/${p('adaptiveNutNumGrapplers')} slots carrying the current load\n` +
      `Pad travel ${format(snapshot.pose.alpha * 180 / Math.PI)}°; braking face ${format(snapshot.faceMix * 100)}%\n` +
      `Lift ${format(snapshot.pose.lift * p('adaptiveNutGrapplerPadLiftAwayDistance') * 1000)} mm; ` +
      `radial clearance ${format(snapshot.pose.raise * (p('launcherMassDriverScrewThreadRadius') - p('launcherMassDriverScrewShaftOuterRadius')) *
        (1 + p('adaptiveNutGrapplerClearanceFactor')) * 1000)} mm\n` +
      (screwWindow ? 'Screw window: displayed slots plus 1 m at each end, clipped at screw ends.\n' : 'No screw in the displayed slot window.\n') +
      `Green pads: attached; amber: detached.\nYellow/red/green/blue arrows: total force/X/Y/Z.\n` +
      `The view follows these slots; the nut anchors remain fixed.\n` +
      `Scrub to any launch time; slow playback to inspect individual grips.\n` +
      `Drag to orbit; wheel to zoom; right-drag to pan.`
  }
  function resize() {
    if (shotApp) shotApp.onResize()
    else {
      camera.aspect = container.clientWidth / container.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(container.clientWidth, container.clientHeight)
    }
  }
  window.addEventListener('resize', resize)
  resize()
  rebuild()
  const view = { scene, camera, renderer, controls, gui, params, state, clock, forceChart, rebuild, parametersChanged, updateForceScale,
    seek(time) { shotApp.shots.pause(); shotApp.shots.jumpToSimTime(Math.max(0, Math.min(launch.endTime, time))); rebuild() },
    play() {
      if (pendingBuild) return
      state.mode = 'Launch playback'
      if (clock.time === launch.endTime) shotApp.shots.jumpToSimTime(0)
      shotApp.shots.play()
    },
    pause() { shotApp.shots.pause() },
    reset() { view.seek(0) },
    get shots() { return shotApp.shots }, get sidebar() { return shotApp.sidebar }, get shotApp() { return shotApp },
    get planningReady() { return planningReady }, get buildingPlan() { return pendingBuild },
    get buildError() { return buildError },
    get launch() { return launch }, get snapshot() { return snapshot },
    get snapshots() { return snapshots }, get forceWindow() { return { ...forceWindow } },
    get report() { return report }, get padEstimates() { return padEstimates },
    get peakForce() { return peakForce },
    dispose() {
      buildVersion++
      peakVersion++
      planBuilder?.dispose()
      buildStatus.remove()
      renderer.setAnimationLoop(null)
      shotApp.dispose()
      forceChart.dispose()
      window.removeEventListener('resize', resize)
      clearModel()
      for (const material of sharedMaterials) material.dispose()
      controls.dispose()
      renderer.dispose()
      gui.destroy()
      hud.remove()
      forceReadout.remove()
    } }
  shotApp = installGrapplerShotControls(view, store, container)
  return view
}
