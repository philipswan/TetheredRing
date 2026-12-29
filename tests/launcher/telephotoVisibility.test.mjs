import test from 'node:test'
import assert from 'node:assert/strict'
import { launchTrainCameraRange } from '../../src/launcher/launcherVisuals.js'

test('telephoto culling keeps a visible exaggerated train at the saved New Zealand camera distance', () => {
  const baseRange = 2000 * 100, cameraDistance = 735637
  const pixelsPerRadian = 720 / (2 * Math.tan(5 * Math.PI / 360))
  assert.ok(cameraDistance > baseRange, 'old distance cutoff hides the train')
  assert.ok(cameraDistance < launchTrainCameraRange(baseRange, pixelsPerRadian), '5 degree telephoto resolves and retains the train')
  const limit = launchTrainCameraRange(baseRange, pixelsPerRadian)
  assert.ok(Math.abs(pixelsPerRadian / limit - 1300 / baseRange) < 1e-12, 'pixel-size cutoff is unchanged')
})

test('wide-angle cameras retain their configured range and range controls are not mutated', () => {
  assert.equal(launchTrainCameraRange(2000), 2000)
  assert.equal(launchTrainCameraRange(2000, 600), 2000)
  assert.equal(launchTrainCameraRange(2000, 2600), 4000)
  assert.equal(launchTrainCameraRange(0, 10000), 0)
})

test('animation expands moving-train zones for zoom without expanding static hardware zones', async () => {
  const { defineAnimate } = await import('../../src/launcher/launcherAnimate.js')
  const { MovingVirtualObject } = await import('../../src/launcher/VirtualObject.js')
  const makeFrame = name => ({ name, cameraRange: 200000, numZones: 1, wedges: [{ moving: [], fixed: [] }],
    curve: { numZones: [1], startZone: [0], superCurves: [{ getStartFinishZoneIndices: (_, range) => range >= 735637 ? [0, 1] : [] }] } })
  const movingFrame = makeFrame('train'), fixedFrame = makeFrame('hardware')
  class Train extends MovingVirtualObject {
    static refFrames = [movingFrame]
    static syncToTime(_, zones) { this.modeled = zones[0] === 1 }
  }
  const fixed = { className: 'fixed', prototype: {}, refFrames: [fixedFrame], isVisible: true }
  const launcher = { refFrames: [movingFrame, fixedFrame], objectClasses: [Train, fixed], glow: { update() {} }, frozenTimeSinceStart: 0, pixelsPerRadian: 1300 }
  const animate = defineAnimate()
  animate.call(launcher, 0, {}, 1)
  assert.equal(Train.modeled, false)
  launcher.pixelsPerRadian = 720 / (2 * Math.tan(5 * Math.PI / 360))
  animate.call(launcher, 0, {}, 1)
  assert.equal(Train.modeled, true)
  assert.equal(fixedFrame.visibleZones[0], 0, 'static tube/screw visibility stays bounded')
  assert.equal(movingFrame.cameraRange, 200000, 'configured world range is retained')
})

test('telephoto keeps the separate static upper rail frame visible beside the moving sled', async t=>{
  const {defineAnimate}=await import('../../src/launcher/launcherAnimate.js')
  const {virtualMassDriverRail:Rail}=await import('../../src/launcher/MassDriverRail.js')
  const previous=Object.getOwnPropertyDescriptors(Rail)
  t.after(()=>Object.defineProperties(Rail,previous))
  const frame={name:'stagedLaunchRailRefFrame',cameraRange:200000,numZones:1,
    wedges:[{virtualMassDriverRails:[]}],curve:{numZones:[1],startZone:[0],
      superCurves:[{getStartFinishZoneIndices:(_,range)=>range>=230000?[0,1]:[]}]}}
  Rail.refFrames=[frame];Rail.isVisible=true
  const launch={refFrames:[frame],objectClasses:[Rail],glow:{update(){}},frozenTimeSinceStart:0,
    pixelsPerRadian:720/(2*Math.tan(1.4*Math.PI/360))}
  defineAnimate().call(launch,0,{},1)
  assert.equal(frame.visibleZones[0],1,'upper track stays modeled at the reported 1.4 degree FOV')
  assert.equal(frame.cameraRange,200000)
})


test('orthographic inspection allocates production hardware around its target, not its camera',async()=>{
  const {Vector3}=await import('three')
  const {defineAnimate}=await import('../../src/launcher/launcherAnimate.js')
  const object={d:0,model:null,placeAndOrientModel(){}}
  const frame={cameraRange:1000,numZones:1,wedges:[{screws:[object]}],curve:{numZones:[1],startZone:[0],
    getPointAt:()=>new Vector3(),superCurves:[{getStartFinishZoneIndices:()=>[0,1]}]}}
  const screws={className:'screws',prototype:{},refFrames:[frame],isVisible:true,modelRange:()=>170,
    acquireModel:()=>({}),releaseModel(){},hasChanged:false,isDynamic:false}
  const launch={refFrames:[frame],objectClasses:[screws],glow:{update(){}},frozenTimeSinceStart:0,pixelsPerRadian:62}
  const animate=defineAnimate(),camera=new Vector3(300,0,0)
  animate.call(launch,0,camera,1)
  assert.equal(object.model,null,'perspective cutoff is shorter than the orthographic camera offset')
  launch.modelInspection={position:new Vector3(),radius:25}
  animate.call(launch,0,camera,1)
  assert.ok(object.model,'the actual hardware under the inspected component must be allocated')
  camera.set(600,0,0);launch.pixelsPerRadian=30
  animate.call(launch,0,camera,1)
  assert.ok(object.model,'zoom and orbit distance must not remove inspected hardware')
  launch.modelInspection=null
  animate.call(launch,0,camera,1)
  assert.equal(object.model,null,'normal perspective culling is restored outside inspection')
})
