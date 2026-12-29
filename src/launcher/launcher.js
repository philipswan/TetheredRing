import {updateUnderwaterTunnelPortals} from './TunnelPortals.js'
import {createRecoveryEndPretension} from './AnchorCables.js'
import {submergedRampLoadCheck} from './submergedRampLoads.js'
import {designTubeFork} from './separateNutRecovery.js'
import {marineRecoverySite} from './marineRecovery.js'
import {MIN_DEPTH as terminalMinimumDepth} from './OceanTerminal.js'
import {massDriverBracketModel} from './MassDriverBracket.js'
import {updateAboveGradeSupports} from './AboveGradeSupports.js'
import {tubeWallInstalledMass} from './tubeWallSizing.js'
import {launcherTerrainProfiles} from './launcherTerrainAnalysis.js'
import {LauncherBrackets} from './LauncherBrackets.js'
import {planTubeSuspension} from './suspensionTethers.js'
import {upperRailOffset} from './separateNutRecovery.js'
import {inlineNutStorageLayout} from './inlineNutStorageLayout.js'
import {InlineNutStorage} from './InlineNutStorage.js'
import { attachForkTubeProfile, updateNutRecoveryInfrastructure } from './nutRecoveryInfrastructure.js'
import { attachSpaceportContinuation } from './SpaceportRendezvous.js'
import { launcherVisualScales, launchTrainVisualPivot, resetLauncherVisualScale, applyLauncherVisualScale, visuallyScaleLauncherPoint } from './launcherVisuals.js'
import { StashingFacility, dailyStashingCapacity, aboveGroundStashingStation, STASH_WAIT, STASH_TRANSFER } from './stashingFacility.js'
import { launchSledLayout, launchSledFrontalArea } from './LaunchSledGeometry.js'
import { sequentialLaunchReleaseTime } from './sequentialLaunchRelease.js'
import { launchQueueInfrastructure, launchQueueLayout, queueClearanceTime } from './launchQueue.js'
import { GRAPPLER_CURVES, grapplerTelemetry } from './grapplerTelemetry.js'
import { screwStateAtDistance } from './rampMotion.js'
import * as THREE from 'three'
//import { XYChart } from '../scene/XYChart.js'
import { SuperCurvePath } from '../curves/SuperCurves.js'
import * as tram from '../utils/tram.js'
import { MovingVirtualObject, disposeModels, pathDuration } from './VirtualObject.js'
import { poweredSledReturnProfile } from './poweredSledReturn.js'
import { recoveryHeadway } from './fallBack.js'
import { coiledTubeShape } from './launcherAnimate.js'
import { referenceFrame } from '../core/ReferenceFrame.js'
import { launchVehicleModel, virtualLaunchVehicle } from './LaunchVehicle.js'
import { launchSledModel, virtualLaunchSled } from './LaunchSled.js'
import { adaptiveNutModel, virtualAdaptiveNut } from './AdaptiveNut.js'
import { massDriverTubeModel, virtualMassDriverTube } from './MassDriverTube.js'
import { massDriverRailModel, virtualMassDriverRail } from './MassDriverRail.js'
import { massDriverScrewModel, virtualMassDriverScrew, createScrewModelPair } from './MassDriverScrew.js'
import { InstancedProxyPool } from '../scene/InstancedProxyPool.js'
import { Highlights } from '../scene/Highlights.js'
import { humanFigureModel, virtualHumanFigure } from './HumanFigure.js'
//import { evacuatedTubeModel, virtualEvacuatedTube } from './EvacuatedTube.js'
import * as LauncherAnimate from './launcherAnimate.js'
import * as LaunchTrajectoryUtils from './LaunchTrajectoryUtils.js'
import * as LaunchTrajectoryRocket from './launchTrajectoryRocket.js'
import * as OrbitMath from './OrbitMath.js'
import * as SaveGeometryAsSTL from '../export/SaveGeometryAsSTL.js'
import * as EngineeringDetails from './EngineeringDetails.js'
import { ExtractedTelemetryLoader } from './ExtractedTelemetryLoader.js'
import { nearestOnCurve } from '../curves/curveDistance.js'
import { launchCadence } from './launchCadence.js'
import { terminalSchedule } from './terminalPort.js'
import { MIN_DEPTH } from './OceanTerminal.js'
import { LaunchVehicleGlow } from './LaunchVehicleGlow.js'
import { splitPositions, withRelativeToEye } from '../scene/relativeToEye.js'
import { track } from '../core/PendingWork.js'
import { MooringCables } from './MooringCables.js'
import { TubeSuspension } from './TubeSuspension.js'
import { TubeStabilization } from './TubeStabilization.js'

//import { arrow } from '../ring/markers.js'
//import { FrontSide } from 'three'

// How far above the ground the elevated evacuated tube rests while it is fully coiled up (see findCoilRest).
const COIL_REST_CLEARANCE = 10 // m

export class launcher {

  constructor(dParamWithUnits, timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, xyChart, clock, specs, genLauncherKMLFile, kmlFile) {

    // this.worker = new Worker("worker.js")

    // this.worker.onmessage = function(e) {
    //   console.log('Message received from worker', e.data);
    // }
    
    // this.worker.postMessage("Hello World!");
    // console.log("AmbientPressure at 15km", planetSpec.airPressureAtAltitude(15000))

    this.clock = clock  // THREE.Clock; NOT used for animation (animation is a pure function of timeSinceStart)
    this.versionNumber = 0
    this.frozenTimeSinceStart = timeSinceStart  // animation time used while all animate* flags are off
    this.launchStride = 1
    this.lastElevatedEvacuatedTubeDeploymentAlpha = -1

    this.const_g = 9.8  // Earth gravity, used for ISP and g-force calculations
    this.mu = planetSpec.gravitationalParameter

    // Local gravitational acceleration at the launcher site (used to tilt the passenger pose).
    // radiusAtLatitude takes geodetic latitude in degrees.
    const launcherRadius = tram.radiusAtLatitude(dParamWithUnits['launcherRampEndLatitude'].value, planetSpec.ellipsoid) + dParamWithUnits['launcherMassDriverAltitude'].value
    this.gravityAtLauncherLocation = this.mu / (launcherRadius * launcherRadius)

    this.xyChart = xyChart

    this.scene = planetCoordSys
    this.objectClasses = []
    // The launch vehicles' plasma and exhaust, drawn apart from the main scene (see App.render)
    this.glow = new LaunchVehicleGlow()

    const whiteMaterial = new THREE.MeshLambertMaterial({color: 0xffffff})
    const redMaterial = new THREE.MeshLambertMaterial({color: 0xdf4040})
    const greenMaterial = new THREE.MeshLambertMaterial({color: 0x40df40})
    const blueMaterial = new THREE.MeshLambertMaterial({color: 0x4040df})
    const orangeMaterial = new THREE.MeshLambertMaterial({color: 'orange'})
    this.launchTrajectoryWhiteMarker = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), whiteMaterial)
    const launchTrajectoryMarkerSize = dParamWithUnits['launcherMarkerRadius'].value
    this.launchTrajectoryWhiteMarker.scale.set(launchTrajectoryMarkerSize, launchTrajectoryMarkerSize, launchTrajectoryMarkerSize)
    this.launchTrajectoryRedMarker = this.launchTrajectoryWhiteMarker.clone()
    this.launchTrajectoryRedMarker.material = redMaterial
    this.launchTrajectoryGreenMarker = this.launchTrajectoryWhiteMarker.clone()
    this.launchTrajectoryGreenMarker.material = greenMaterial
    this.launchTrajectoryBlueMarker = this.launchTrajectoryWhiteMarker.clone()
    this.launchTrajectoryBlueMarker.material = blueMaterial
    this.launchTrajectoryOrangeMarker = this.launchTrajectoryWhiteMarker.clone()
    this.launchTrajectoryOrangeMarker.material = orangeMaterial
    this.launchTrajectoryMarker5 = this.launchTrajectoryWhiteMarker.clone()
    this.launchTrajectoryMarker6 = this.launchTrajectoryWhiteMarker.clone()
    planetCoordSys.add(this.launchTrajectoryWhiteMarker)
    planetCoordSys.add(this.launchTrajectoryRedMarker)
    planetCoordSys.add(this.launchTrajectoryGreenMarker)
    planetCoordSys.add(this.launchTrajectoryBlueMarker)
    planetCoordSys.add(this.launchTrajectoryOrangeMarker)
    planetCoordSys.add(this.launchTrajectoryMarker5)
    planetCoordSys.add(this.launchTrajectoryMarker6)

    this.wedgeMarker0 = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), redMaterial)
    this.wedgeMarker1 = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), blueMaterial)
    this.wedgeMarker2 = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), greenMaterial)
    planetCoordSys.add(this.wedgeMarker0)
    planetCoordSys.add(this.wedgeMarker1)
    planetCoordSys.add(this.wedgeMarker2)
    this.wedgeMarker0.visible = false
    this.wedgeMarker1.visible = false
    this.wedgeMarker2.visible = false

    this.launchTrajectoryCurve = null
    this.launchTrajectoryMesh = null
    this.previousTrajectoryCurvesParameters = new Map();
    this.cameraRange = []
    this.cameraRange[0] = dParamWithUnits['massDriverCameraRange'].value
    this.cameraRange[1] = dParamWithUnits['launchSledCameraRange'].value
    this.cameraRange[2] = dParamWithUnits['vehicleInTubeCameraRange'].value
    this.cameraRange[3] = dParamWithUnits['lauchVehicleCameraRange'].value
    this.numZones = 200

    switch (dParamWithUnits['launchTrajectorySelector'].value) {
      default:
        this.tubeModelObject = new massDriverTubeModel(dParamWithUnits)
        this.tubeModelObject.hasOcean=planetSpec.hasOcean
        this.tubeModelObject.ellipsoid = planetSpec.ellipsoid  // for the mooring cables (see setTerrainSampler)
        this.railModelObject = new massDriverRailModel(dParamWithUnits)
        this.bracketModelObject = new massDriverBracketModel(dParamWithUnits)
        this.humanFigureModelObject = new humanFigureModel()  // loads its FBX lazily, on first use

        // Thinking that later we'll need a second reference frame for the rails and sleds so that they can split off from the launch vehicles
        // at the end of the upward ramp, decellerate, and loop back around to the start of the mass driver.
        // const rf1 = new referenceFrame(launchCurve, numZones, this.cameraRange, 0, 0, 0, 'staticLaunchSledReferenceFrame')
        // rf1.addVirtualObject('virtualLaunchSleds')
        // rf1.addVirtualObject('virtualMassDriverRails')
        // this.refFrames.push(rf1)
        
        // Next, create all of the virtual objects that will be placed along the launch trajectory curve

        this.massDriverScrewTexture = new THREE.TextureLoader().load( './textures/steelTexture.jpg' )

        this.massDriverScrewMaterials = []
        this.massDriverScrewMaterials[1] = new THREE.MeshPhongMaterial({color: 0xffffff})
        this.massDriverScrewMaterials[0] = new THREE.MeshPhongMaterial({color: 0x4f4faf})
        this.massDriverScrewMaterials.forEach(m => { m.userData.keep = true })

        this.coilCenterMarker = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), orangeMaterial)
        this.coilCenterMarker.name = 'coilCenterMarker'
        this.coilCenterMarker.visible = false
        this.scene.add(this.coilCenterMarker)

        this.update(dParamWithUnits, timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile)

        break
      case 1:
        // Add the curves from Starship's televised telemetry
        if (dParamWithUnits['showStarshipIFT6Telemetry'].value) {
          // Loaded asynchronously; the rocket trajectory is recomputed once the telemetry arrives.
          new ExtractedTelemetryLoader().loadExtractedTelemetry(dParamWithUnits, this.xyChart).then((empiricalData) => {
            this.empiricalData = empiricalData
            this.update(dParamWithUnits, this.timeSinceStart ?? timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile)
          }).catch((err) => console.error('Failed to load Starship telemetry', err))
        }

        this.update(dParamWithUnits, timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile)
        break
    }

  }

  // Rebuilds the trajectory curves, the reference frames and every virtual object. Safe to call on its
  // own (main.js's parameter sweep does): existing models are released first.
  updateReferenceFrames(dParamWithUnits, timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile) {
    this.bracketInfrastructure?.dispose();this.bracketInfrastructure=null
    this.tubeSuspension?.dispose()
    this.tubeSuspension = null
    this.tubeStabilization?.dispose()
    this.tubeStabilization = null
    this.spaceportStation?.dispose()
    this.spaceportStation = null
    this.spaceportMission = null
    this.referenceFrameArgs = Array.from(arguments)
    this.stashingRampDistance = null
    this.stashingFacility?.dispose()
    this.stashingFacility = null
    this.nutStashingFacility?.dispose()
    this.nutStashingFacility = null
    this.inlineNutStorage?.dispose()
    this.inlineNutStorage = null
    this.recoveryParams = dParamWithUnits
    this.recoverySpecs = specs

    this.objectClasses.forEach(objectClass => objectClass.removeAllVirtualObjects())

    this.planetSpec = planetSpec
    this.refFrames = []
    const numZones = this.numZones
    Highlights.disposeStandIn(this.highlightStandIn)
    this.highlightStandIn = null

    this.queueInfrastructure = null
    this.tubeFork = null
    this.nutRecovery = null
    const makePath = (name, curves) => {
      const path = new SuperCurvePath()
      path.name = name
      curves.forEach(curve => path.add(curve))
      path.updateArcLengths()
      path.subdivide(numZones)
      return path
    }

    switch (dParamWithUnits['launchTrajectorySelector'].value) {
      default: {
        this.updateTrajectoryCurves(dParamWithUnits, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile)
        const rampCurve = (i) => this.launchRampCurve ? this.launchRampCurve[i] : null
        // While the elevated evacuated tube deployment is animated, the vehicles follow the drawn (coiled) tube.
        const tubeCurve = (this.animateElevatedEvacuatedTubeDeployment && this.coiledElevatedEvacuatedTubeCurve) ? this.coiledElevatedEvacuatedTubeCurve : this.evacuatedTubeCurve
        // ToDo: We need another curve right before the mass driver curve for feeding the launch vehicles and sleds into the screws from
        this.polyCurveForrf0 = makePath("massDriver2Path", [this.massDriver2Curve, this.launchScrewRampCurve])
        this.accelerationScrewLength = this.polyCurveForrf0.getLength()
        this.polyCurveForrf1 = makePath("adaptiveNutPath", [this.feederRailCurve, this.massDriver1Curve, this.massDriver2Curve, rampCurve(0)])
        // The sled stays with the vehicle over the ramp, then brakes on the track in the elevated evacuated tube.
        this.polyCurveForrf2 = makePath("launchSledPath", [this.feederRailCurve, this.massDriver1Curve, this.massDriver2Curve, rampCurve(1), this.launchSledBrakingCurve])
        this.polyCurveForrf3 = makePath("launchVehicleInTubePath", [this.feederRailCurve, this.massDriver1Curve, this.massDriver2Curve, rampCurve(1), tubeCurve])
        this.polyCurveForrf4 = makePath("launchVehiclePath", [this.feederRailCurve, this.massDriver1Curve, this.massDriver2Curve, rampCurve(1), tubeCurve, this.freeFlightPositionCurve])
        this.polyCurveForrf4.exitTube = tubeCurve

        attachSpaceportContinuation(this)

        this.refFrames.push(
          new referenceFrame(this.polyCurveForrf0, numZones, this.cameraRange[0], 0, 0, 0, 'massDriver2RefFrame'),
          new referenceFrame(this.polyCurveForrf1, numZones, this.cameraRange[1], 0, 0, 0, 'adaptiveNutRefFrame'),
          new referenceFrame(this.polyCurveForrf2, numZones, this.cameraRange[1], 0, 0, 0, 'launchSledRefFrame'),
          new referenceFrame(this.polyCurveForrf3, numZones, this.cameraRange[2], 0, 0, 0, 'launchVehicleInTubeRefFrame'),
          new referenceFrame(this.polyCurveForrf4, numZones, this.cameraRange[3], 0, 0, 0, 'launchVehicleRefFrame'))
        this.queueInfrastructure = launchQueueInfrastructure(dParamWithUnits, this.feederRailCurve)
        if (this.queueInfrastructure) {
          const tubePath = makePath('stagedLaunchTubePath', [this.queueInfrastructure.curve, ...this.polyCurveForrf3.superCurves])
          this.refFrames.push(new referenceFrame(tubePath, numZones, this.cameraRange[2], 0, 0, 0, 'stagedLaunchTubeRefFrame'))
        }
        attachForkTubeProfile(this.refFrames[this.queueInfrastructure ? 5 : 3].curve, this.tubeFork,dParamWithUnits.elevatedEvacuatedTubeInnerRadius.value,dParamWithUnits.launcherMassDriverTubeInnerRadius.value)
        if(this.queueInfrastructure&&planetSpec.hasOcean) {
          const terminal=this.queueInfrastructure.terminalFrame
          const altitude=tram.ecefToGeodetic(...terminal.point.toArray(),planetSpec.ellipsoid).alt
          if(altitude<=-terminalMinimumDepth)this.refFrames[5].curve.tubeStartDistance=Math.max(0,this.queueInfrastructure.curve.getLength()+this.queueInfrastructure.terminalForward)
        }
        let railRefIndex = 2
        if (this.queueInfrastructure) {
          railRefIndex = this.refFrames.length
          const railPath = makePath('stagedLaunchRailPath', [this.queueInfrastructure.curve, ...this.polyCurveForrf2.superCurves])
          this.refFrames.push(new referenceFrame(railPath, numZones, this.cameraRange[1], 0, 0, 0, 'stagedLaunchRailRefFrame'))
        }
        this.launchTrajectoryLine = this.polyCurveForrf4
        this.updateTerrainFits()

        // Which reference frame each class of virtual object lives in
        this.classRefFrameIndex = new Map([
          [virtualMassDriverTube, this.queueInfrastructure ? 5 : 3], [virtualMassDriverRail, railRefIndex], [virtualMassDriverScrew, 0],
          [virtualAdaptiveNut, 1], [virtualLaunchSled, 2], [virtualLaunchVehicle, 4], [virtualHumanFigure, 0]])
        this.virtualMassDriverTube = virtualMassDriverTube
        // The mass driver's highlight from afar, where its models are not drawn.
        this.highlightStandIn = Highlights.curveStandIn(this.polyCurveForrf3, 'massDriver', { chunks: 128 })
        planetCoordSys.add(this.highlightStandIn)
        break
      }
      case 1:
        this.updateTrajectoryCurvesRocket(dParamWithUnits, planetSpec)
        this.polyCurveForrf0 = makePath("freeFlightCurve", [this.freeFlightPositionCurve])
        this.accelerationScrewLength = this.polyCurveForrf0.getLength()
        this.refFrames.push(new referenceFrame(this.polyCurveForrf0, numZones, this.cameraRange[3], 0, 0, 0, 'rocketLaunchRefFrame'))
        this.launchTrajectoryLine = this.polyCurveForrf0
        this.classRefFrameIndex = new Map([[virtualLaunchVehicle, 0]])
        break
    }
    this.objectClasses = Array.from(this.classRefFrameIndex.keys())
    this.launchTrajectoryCurve = this.launchTrajectoryLine
    this.durationOfLaunchTrajectory = this.launchTrajectoryLine.getDuration()

    this.objectClasses.forEach(objectClass => {
      const refFrame = this.refFrames[this.classRefFrameIndex.get(objectClass)]
      refFrame.addVirtualObject(objectClass.className)
      objectClass.refFrames = [refFrame]
      objectClass.scene = this.scene
    })
    this.refFrames.forEach(refFrame => {
      refFrame.initialize()
      refFrame.timeSinceStart = timeSinceStart
      refFrame.forceVisibilityRefresh = true
    })

    this.configureObjectClasses(dParamWithUnits, planetSpec)
    this.buildModelPools(dParamWithUnits)
    this.configureStashingFacility(dParamWithUnits)
    this.configureBrackets(dParamWithUnits)
    this.tubeWallMassPerMeter=tubeWallInstalledMass(dParamWithUnits,this)
    this.tubeModelObject.wallInstalledMass=this.tubeWallMassPerMeter
    this.updateTerrainFits()
    this.objectClasses.forEach(objectClass => {
      if (objectClass.numObjects > 0) objectClass.addNewVirtualObjects(objectClass.refFrames)
    })
  }

  // Pushes the current parameter values into every virtual object class. Called on every update() so that
  // values such as the version number are never captured stale.
  // Parameters with the trajectory's edge-case clamps applied (so screws/nuts match the trajectory).
  effectiveParams(dParamWithUnits) {
    if (this.effectiveForwardAcceleration === undefined) return dParamWithUnits
    return {
      ...dParamWithUnits,
      launchVehicleMassDriverForwardAcceleration: { ...dParamWithUnits['launchVehicleMassDriverForwardAcceleration'], value: this.effectiveForwardAcceleration },
      launcherMassDriver1InitialVelocity: { ...dParamWithUnits['launcherMassDriver1InitialVelocity'], value: this.effectiveMassDriver1InitialVelocity },
    }
  }

  configureObjectClasses(dParamWithUnits, planetSpec) {
    dParamWithUnits = this.effectiveParams(dParamWithUnits)
    const segments = this.massDriverScrewSegments
    const length = this.accelerationScrewLength
    this.tubeInnerRadius = dParamWithUnits['launcherMassDriverTubeInnerRadius'].value
    // One thread layout (where the thread starts and how many starts it has where) for the screws and
    // the nuts' grapplers, so they always agree.
    this.threadLayout = tram.screwThreadLayout(dParamWithUnits, length / Math.max(1, segments), this.launcherMassDriver1Length)
    this.threadLayout.motion = this.screwMotion
    // Use the same clearance sequence while the pitch decreases on the braking screws.
    const originalStartsAt = this.threadLayout.startsAt
    this.threadLayout.startsAt = d => {
      if (!this.screwMotion || d <= this.screwMotion.horizontalLength) return originalStartsAt(d)
      const centre = this.launcherMassDriver1Length + Math.floor((d - this.launcherMassDriver1Length) / (length / segments)) * (length / segments)
      const speed = screwStateAtDistance(this.screwMotion, centre).v
      const equivalentDistance = dParamWithUnits['adaptiveNutBodyLength'].value / 2 + (speed ** 2 - this.effectiveMassDriver1InitialVelocity ** 2) / (2 * this.effectiveForwardAcceleration)
      return originalStartsAt(equivalentDistance)
    }
    this.threadLayout.flightsAt = d => {
      if (!this.screwMotion || d <= this.screwMotion.horizontalLength) return d >= this.threadLayout.threadStartDistance ? this.threadLayout.startsAt(d) : 0
      const speed = screwStateAtDistance(this.screwMotion, d).v
      const equivalentDistance = dParamWithUnits['adaptiveNutBodyLength'].value / 2 + (speed ** 2 - this.effectiveMassDriver1InitialVelocity ** 2) / (2 * this.effectiveForwardAcceleration)
      return equivalentDistance >= this.threadLayout.threadStartDistance ? this.threadLayout.startsAt(d) : 0
    }
    virtualMassDriverScrew.startDistance = this.launcherMassDriver1Length
    virtualAdaptiveNut.screwStartDistance = this.launcherMassDriver1Length
    virtualMassDriverScrew.motion = this.screwMotion
    virtualAdaptiveNut.motion = this.screwMotion
    virtualMassDriverScrew.threadLayout = this.threadLayout
    virtualAdaptiveNut.threadLayout = this.threadLayout
    this.objectClasses.forEach(objectClass => {
      switch (objectClass) {
        case virtualLaunchVehicle: objectClass.update(dParamWithUnits, planetSpec); break
        case virtualLaunchSled: objectClass.update(dParamWithUnits); break
        case virtualAdaptiveNut: objectClass.update(dParamWithUnits, length); break
        case virtualMassDriverScrew: objectClass.update(dParamWithUnits, length, segments, length, this.massDriverScrewMaterials, this.versionNumber); break
        case virtualMassDriverRail: objectClass.update(dParamWithUnits, this.versionNumber); objectClass.modelFactory = this.railModelObject; break
        case virtualMassDriverTube: objectClass.update(dParamWithUnits, this.versionNumber); objectClass.modelFactory = this.tubeModelObject; break
        case virtualHumanFigure: objectClass.update(dParamWithUnits, this.versionNumber); objectClass.modelFactory = this.humanFigureModelObject; break
      }
    })
    for (const Class of [virtualLaunchVehicle, virtualLaunchSled, virtualAdaptiveNut]) {
      Class.visualScale = launcherVisualScales(dParamWithUnits)
    }
    const vehicle = virtualLaunchVehicle
    virtualAdaptiveNut.vehicleCentreOffset = virtualLaunchSled.vehicleCentreOffset = new THREE.Vector3(
      vehicle.sidewaysOffset, vehicle.forwardsOffset + vehicle.hullCentre * vehicle.forwardScale, vehicle.upwardsOffset)
    this.updateCadence(dParamWithUnits, planetSpec)
    this.updateLaunchStride()
  }

  // The launch cadence (launchCadence.js): whether the launches leave from an ocean terminal (the breech
  // deep enough under the sea for one: OceanTerminal.js; whether it is drawn does not matter), so are
  // drawn out of it first, and the timetable of the ships that bring their cargo.
  updateCadence(dParamWithUnits, planetSpec) {
    const breech = this.objectClasses.includes(virtualMassDriverTube) ? this.startFrame() : null
    let terminal = false
    if (breech && planetSpec.hasOcean) {
      const geo = tram.ecefToGeodetic(breech.point.x, breech.point.y, breech.point.z, planetSpec.ellipsoid)
      terminal = geo.alt <= -MIN_DEPTH
    }
    MovingVirtualObject.stagedLaunches = Math.max(0, Math.round(dParamWithUnits['launcherStagedLaunches']?.value ?? 0))
    MovingVirtualObject.prepopulatedLaunches = Math.max(0, Math.round(dParamWithUnits['launcherPrepopulatedLaunches']?.value ?? 0))
    MovingVirtualObject.queueMotion = launchQueueLayout(dParamWithUnits)
    if (MovingVirtualObject.stagedLaunches > 0 || MovingVirtualObject.prepopulatedLaunches > 0) terminal = false
    const queue=MovingVirtualObject.queueMotion
    if(MovingVirtualObject.stagedLaunches>1) {
      queue.advanceDelay=Math.max(queue.advanceDelay,queueClearanceTime(this.polyCurveForrf1,queue.displaySpacing))
      if(this.polyCurveForrf2?.fallBack) {
        this.sequentialLaunchRelease=sequentialLaunchReleaseTime({nutPath:this.polyCurveForrf1,
          sledPath:this.polyCurveForrf2,vehiclePath:this.polyCurveForrf3,params:dParamWithUnits})
        queue.advanceDelay=Math.max(queue.advanceDelay,this.sequentialLaunchRelease.time)
      }
    }
    let spacing=dParamWithUnits.launchVehicleSpacingInSeconds.value
    if(MovingVirtualObject.stagedLaunches>1)spacing=Math.max(spacing,queue.advanceDelay+queue.advanceDuration)
    if(this.nutRecovery) {
      const layout=inlineNutStorageLayout(dParamWithUnits),speed=dParamWithUnits.adaptiveNutStowingSpeed?.value??2
      const rate=dParamWithUnits.launcherMassDriverScrewRevolutionsPerSecond.value
      spacing=Math.max(spacing,Math.ceil((layout.pitch/speed+speed/0.5)*rate)/rate)
    }
    for(const Class of [virtualAdaptiveNut,virtualLaunchSled,virtualLaunchVehicle])Class.tInc=spacing
    MovingVirtualObject.queueMotion.period=spacing
    MovingVirtualObject.inlineStorageLaunchLimit=this.nutRecovery?inlineNutStorageLayout(dParamWithUnits).capacity:Infinity
    this.cadence = launchCadence({
      spacing,
      slowDown: dParamWithUnits['launcherSlowDownPassageOfTime'].value,
      startDelay: dParamWithUnits['launcherStartDelayInSeconds'].value,
      egressDuration: dParamWithUnits['launcherTerminalEgressDuration'].value,
      endSpeed: dParamWithUnits['launcherMassDriver1InitialVelocity'].value,
      terminal,
    })
    MovingVirtualObject.egress = this.cadence.egress
    this.shipSchedule = terminalSchedule(terminal ? this.cadence : null)
  }

  // The ocean terminal's timetable (terminalPort.js), on the launch cadence.
  terminalSchedule() {
    return this.shipSchedule ?? terminalSchedule(null)
  }

  // If numVirtual* is too small to hold every launch that is in flight at the configured spacing, only
  // every launchStride-th launch is shown. A single stride is shared by vehicles, sleds and nuts so that
  // each shown launch has all three. At an ocean terminal it is a whole number of ships, so that the
  // launches shown are each the first a ship brings cargo for (launchCadence.js).
  updateLaunchStride() {
    const moving = this.objectClasses.filter(c => c.prototype instanceof MovingVirtualObject)
    let stride = 1
    if (MovingVirtualObject.stagedLaunches > 0 || MovingVirtualObject.prepopulatedLaunches > 0) {
      moving.forEach(c => { c.launchStride = 1 })
      this.launchStride = 1
      return
    }
    moving.forEach(c => {
      if (c.numObjects > 0 && c.refFrames[0]) stride = Math.max(stride, c.strideNeeded(pathDuration(c.refFrames[0].curve) + c.egressDuration))
    })
    const perShip = this.cadence?.terminal ? this.cadence.launchesPerShip : 1
    stride = Math.ceil(stride / perShip) * perShip
    moving.forEach(c => { c.launchStride = stride })
    this.launchStride = stride
  }

  // (Re)builds the pooled models of recyclable classes whose model-defining parameters have changed
  // (e.g. adaptiveNutNumGrapplers). The old pool is released and disposed first.
  buildModelPools(dParamWithUnits) {
    dParamWithUnits = this.effectiveParams(dParamWithUnits)
    const builders = new Map([
      [virtualLaunchVehicle, () => new launchVehicleModel(dParamWithUnits, this.scene, virtualLaunchVehicle.unallocatedModels, 0, this.gravityAtLauncherLocation)],
      [virtualLaunchSled, () => new launchSledModel(dParamWithUnits, this.scene, virtualLaunchSled.unallocatedModels, 0, this.massDriverScrewTexture)],
      [virtualAdaptiveNut, () => new adaptiveNutModel(dParamWithUnits, this.scene, virtualAdaptiveNut.unallocatedModels, 0, this.massDriverScrewTexture)],
      [virtualMassDriverScrew, () => {
        if (dParamWithUnits['saveMassDriverScrewSTL'].value) {
          const screwModelObject = new massDriverScrewModel()
          const saveModel = screwModelObject.createModel(dParamWithUnits, this.accelerationScrewLength, this.massDriverScrewSegments, 0, this.massDriverScrewMaterials, true)
          this.saveGeometryAsSTL(saveModel, 'massDriverScrew.stl')
        }
        const threadRadius = dParamWithUnits['launcherMassDriverScrewThreadRadius'].value
        // Distant screws are plain cylinders; draw all of them with one instanced mesh.
        virtualMassDriverScrew.cylinderPool?.dispose()
        const nominalLength = this.accelerationScrewLength / Math.max(1, this.massDriverScrewSegments)
        const cylinderGeometry = new THREE.CylinderGeometry(threadRadius * 0.9, threadRadius * 0.9, nominalLength, 12, 1, false)
        const cylinderPool = new InstancedProxyPool({
          name: 'massDriverScrew',
          highlight: 'massDriver',
          parent: this.scene,
          size: 2 * threadRadius,
          levels: [{ geometry: cylinderGeometry, material: this.massDriverScrewMaterials[0], minPixels: 0 }],
        })
        cylinderPool.nominalLength = nominalLength
        virtualMassDriverScrew.cylinderPool = cylinderPool
        virtualMassDriverScrew.createPooledModel = () => createScrewModelPair(this.massDriverScrewMaterials, threadRadius, cylinderPool)
        const screwModels = virtualMassDriverScrew.createPooledModel()
        screwModels.visible = false
        virtualMassDriverScrew.unallocatedModels.push(screwModels)
      }],
    ])
    this.objectClasses.forEach(objectClass => {
      const build = builders.get(objectClass)
      if (!build) return
      // Screw templates are shaped by the trajectory curves too
      const curveDependent = (objectClass === virtualMassDriverScrew)
      const signature = objectClass.signatureOf(dParamWithUnits) + (curveDependent ? '|' + this.trajectoryVersion : '')
      if (signature !== objectClass.poolSignature || objectClass.unallocatedModels.length === 0) {
        objectClass.removeAllVirtualObjects()
        objectClass.disposePool()
        build()
        objectClass.poolSignature = signature
        objectClass.needsObjects = true
      }
    })
  }

  // ---- Fitting the launcher to the terrain ------------------------------------------------------
  // The stashing facility is fitted to the mountain portal and the coiled tube to the ground using
  // fixed terrain data (setFixedTerrainHeight), which loads asynchronously. Until it arrives, storage
  // uses the upper-ramp design station and the coil rests where it was designed to.
  // terrainReady resolves once the terrain has been consulted. Recordings wait for it, also when a shot's
  // parameter track rebuilds the launcher partway through (it counts as pending work: PendingWork.js).

  updateTerrainFits() {
    const generation = this.terrainFitGeneration = (this.terrainFitGeneration ?? 0) + 1
    this.terrainReady = track(Promise.all([this.updateFallBacks(), this.updateCoilRest(generation), this.fitStashingSite(generation), this.updateEngineeringTerrain(generation)])
      .catch(error => console.warn('Could not fit the launcher to the terrain:', error)))
  }

  // The nut stops on its uphill run; the sled coasts back to the same storage
  // station. The facility takes over each model at rest, so neither falls farther.
  updateFallBacks() {
    if (this.polyCurveForrf1) delete this.polyCurveForrf1.fallBack
    if (this.polyCurveForrf2) {
      delete this.polyCurveForrf2.fallBack
      if (this.stashingRampDistance !== null && this.planetSpec?.name !== 'Moon') {
        this.polyCurveForrf2.fallBack = this.fallBackFor(this.polyCurveForrf2)
      }
    }
    this.checkRecoveryClearance()
    return Promise.resolve()
  }

  async fitStashingSite(generation) {
    await Promise.resolve()
    const facility = this.nutStashingFacility
    if (this.nutRecovery) return // The return dynamics fix the receiving station; terrain cannot move it.
    if (!facility || !this.fixedTerrainHeight || this.nutStashingRampDistance === null) return
    const ramp = this.launchRampCurve[1], bounds = facility.plan.bounds
    const start = this.nutStashingRampDistance
    const end = Math.min(ramp.getLength(), start + Math.max(0,
      this.adaptiveNutTubeClearance - this.recoveryParams.adaptiveNutStopClearance.value))
    const clearanceAt = async distance => {
      const u = distance / ramp.getLength()
      const point = ramp.getPointAt(u), forward = ramp.getTangentAt(u), upward = ramp.getNormalAt(u)
      const rightward = new THREE.Vector3().crossVectors(forward, upward).normalize()
      let clearance = Infinity
      for (let ix = 0; ix <= 8; ix++) for (let iy = 0; iy <= 8; iy++) {
        const position = point.clone().addScaledVector(rightward, THREE.MathUtils.lerp(bounds.min.x, bounds.max.x, ix / 8))
          .addScaledVector(forward, THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, iy / 8))
          .addScaledVector(upward, bounds.min.z)
        const geo = tram.ecefToGeodetic(position.x, position.y, position.z, this.planetSpec.ellipsoid)
        const height = await this.fixedTerrainHeight(geo.lat, geo.lon)
        if (height === null) return null
        clearance = Math.min(clearance, geo.alt - height)
      }
      return clearance
    }
    const distance = await aboveGroundStashingStation({ startDistance: start, endDistance: end, clearanceAt })
    if (generation !== this.terrainFitGeneration || facility !== this.nutStashingFacility) return
    if (distance === null) {
      this.recoverySpecs.adaptiveNutStashingFacilityAboveGround = {value: 0, units: ''}
      return
    }
    if (Math.abs(distance - start) < 0.1) {
      this.recoverySpecs.adaptiveNutStashingFacilityAboveGround = {value: 1, units: ''}
      return
    }
    this.stashingSiteOverride = { key: this.stashingSiteKey, distance }
    this.trajectoryVersion = (this.trajectoryVersion ?? 0) + 1
    const args = [...this.referenceFrameArgs]
    args[1] = this.timeSinceStart ?? args[1]
    this.updateReferenceFrames(...args)
    return this.terrainReady
  }

  configureBrackets(params) {
    const radial=params.launcherVisualRadiusScale?.value??1
    this.visualTubeFork=this.tubeFork&&radial>1?designTubeFork(params,this.launchRampCurve[1],this.launchRampCurve[0],this.nutRecovery,radial):this.tubeFork
    for(const frame of this.refFrames??[])if(frame.curve.tubeProfileAt)attachForkTubeProfile(frame.curve,this.visualTubeFork,params.elevatedEvacuatedTubeInnerRadius.value,params.launcherMassDriverTubeInnerRadius.value)
    this.bracketInfrastructure?.dispose();this.bracketInfrastructure=null
    if(params.launchTrajectorySelector.value===0&&this.launchRampCurve&&this.launchSledBrakingCurve) {
      this.bracketInfrastructure=new LauncherBrackets({params,launcher:this,parent:this.scene})
    }
  }

  configureStashingFacility(params) {
    this.stashingFacility?.dispose();this.stashingFacility=null
    this.nutStashingFacility?.dispose();this.nutStashingFacility=null
    this.inlineNutStorage?.dispose()
    this.inlineNutStorage=null
    if(this.nutRecovery) {
      this.inlineNutStorage=new InlineNutStorage({params,Class:virtualAdaptiveNut,parent:this.scene,
        path:this.polyCurveForrf1,motionCurve:this.launchRampCurve[0],
      })
      const location=tram.ecefToGeodetic(...this.inlineNutStorage.stopFrame.f.point.toArray(),this.planetSpec.ellipsoid)
      const specs=this.recoverySpecs,layout=this.inlineNutStorage.layout
      specs.adaptiveNutInlineStorageLatitude={value:location.lat,units:'degrees'}
      specs.adaptiveNutInlineStorageLongitude={value:location.lon,units:'degrees'}
      specs.adaptiveNutInlineStorageAltitude={value:location.alt,units:'m'}
      specs.adaptiveNutInlineStorageCapacity={value:layout.capacity,units:'nuts'}
      specs.adaptiveNutInlineStorageLength={value:layout.length,units:'m'}
      const diameter=2*(params.launcherMassDriverTubeInnerRadius.value+params.launcherMassDriverTubeWallThickness.value)
      specs.adaptiveNutInlineStorageWidth={value:diameter,units:'m'}
      specs.adaptiveNutInlineStorageHeight={value:diameter,units:'m'}
      delete specs.adaptiveNutInlineStorageAboveGround
      specs.adaptiveNutInlineStorageLift={value:0,units:'m'}
    }
    if (!this.polyCurveForrf2?.fallBack || this.stashingRampDistance === null) return
    this.stashingFacility=this.createRampStashingFacility(params,{kind:'sled',station:this.stashingRampDistance,
      Class:virtualLaunchSled,path:this.polyCurveForrf2,specPrefix:'stashingFacility'})
    if(!this.nutRecovery&&this.nutStashingRampDistance!==null) {
      this.nutStashingFacility=this.createRampStashingFacility(params,{kind:'nut',station:this.nutStashingRampDistance,
        Class:virtualAdaptiveNut,path:this.polyCurveForrf1,specPrefix:'adaptiveNutStashingFacility'})
    }
    this.terrainReady=track(Promise.all([this.terrainReady,this.fitStashingSite(this.terrainFitGeneration)])
      .catch(error=>console.warn('Could not fit nut storage to the terrain:',error)))
  }

  createRampStashingFacility(params,{kind,station,Class,path,specPrefix}) {
    const ramp = this.launchRampCurve[1]
    const u = station / ramp.getLength()
    const point = ramp.getPointAt(u)
    const forward = ramp.getTangentAt(u), upward = ramp.getNormalAt(u)
    const frame = { point, forward, upward,
      rightward: new THREE.Vector3().crossVectors(forward, upward).normalize() }
    const geo = tram.ecefToGeodetic(point.x, point.y, point.z, this.planetSpec.ellipsoid)
    const longitude = geo.lon * Math.PI / 180
    const east = new THREE.Vector3(Math.cos(longitude), 0, -Math.sin(longitude))
    const side = (east.dot(frame.rightward) >= 0 ? 1 : -1)*(kind==='nut'?-1:1)
    const tubeOuterRadius = params.launcherMassDriverTubeInnerRadius.value + params.launcherMassDriverTubeWallThickness.value
    const inverseFrame = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(frame.rightward, forward, upward)).invert()
    const obstacleBoundsAtRange = (lowY, highY) => {
      const distanceAtY = y => {
        let lo = 0, hi = ramp.getLength()
        for (let i = 0; i < 40; i++) {
          const mid = (lo + hi) / 2
          if (ramp.getPointAt(mid / ramp.getLength()).sub(point).dot(forward) < y) lo = mid; else hi = mid
        }
        return (lo + hi) / 2
      }
      const lo = distanceAtY(lowY), hi = distanceAtY(highY)
      const bounds = new THREE.Box3()
      for (let i = 0; i <= 32; i++) {
        const fraction = THREE.MathUtils.lerp(lo, hi, i / 32) / ramp.getLength()
        const centre = ramp.getPointAt(fraction), normal = ramp.getNormalAt(fraction)
        const right = new THREE.Vector3().crossVectors(ramp.getTangentAt(fraction), normal).normalize()
        for (let j = 0; j < 32; j++) {
          const angle = 2 * Math.PI * j / 32
          const edge = centre.clone().addScaledVector(normal, tubeOuterRadius * Math.cos(angle))
            .addScaledVector(right, tubeOuterRadius * Math.sin(angle)).sub(point).applyQuaternion(inverseFrame)
          bounds.expandByPoint(edge)
        }
      }
      return bounds.expandByScalar(0.01)
    }
    const makeComponent = (Class, path) => {
      const refFrame = Class.refFrames[0]
      const stopTime = path.getDuration() + (path.fallBack?.duration ?? 0)
      const object = new Class(0)
      object.clampedDeltaT = () => stopTime
      const stopFrame=object.frameAt(refFrame,stopTime)
      const poseFrame = { ...refFrame, timeSinceStart: Class.launcherStartDelayInSeconds + stopTime / Class.slowDownPassageOfTime }
      return { stopTime, visualScale: Class.visualScale, visible: () => Class.isVisible,
        create: () => Class.acquireModel(object, refFrame),
        pose: (model, launchIndex = 0) => {
          resetLauncherVisualScale(model)
          object.launchIndex = launchIndex
          object.timeLaunched = launchIndex * Class.tInc
          poseFrame.timeSinceStart = Class.launcherStartDelayInSeconds + (stopTime + object.timeLaunched) / Class.slowDownPassageOfTime
          if (model.grappler) {
            model.grappler.padsLod.onScreenPixels = Infinity
            model.grappler.hardwareLod.onScreenPixels = Infinity
          }
          const wasVisible = Class.isVisible
          Class.isVisible = true
          try { object.placeAndOrientModel(model, poseFrame) }
          finally { Class.isVisible = wasVisible }
        },
        displayCentre: centre => visuallyScaleLauncherPoint(centre,
          launchTrainVisualPivot(stopFrame,Class.vehicleCentreOffset),stopFrame.orientation,Class.visualScale),
        render: (model, centre) => applyLauncherVisualScale(model, Class.visualScale, centre),
        release: model => { resetLauncherVisualScale(model); model.removeFromParent(); Class.releaseModel(model) } }
    }
    const capacity = Math.max(dailyStashingCapacity(params), MovingVirtualObject.stagedLaunches, MovingVirtualObject.prepopulatedLaunches)
    const railTop=(this.nutRecovery?upperRailOffset(params):params.launchRailUpwardsOffset.value)+
      params.launcherMassDriverRailHeight.value/2
    const radial=params.launcherVisualRadiusScale?.value??1
    const displayRailTop=params.launchVehicleUpwardsOffset.value+
      (railTop-params.launchVehicleUpwardsOffset.value)*radial
    const facility = new StashingFacility({ parent: this.scene, frame, capacity, side, obstacleBoundsAtRange,
      railTop,displayRailTop,
      tubeRadius: tubeOuterRadius,
      screwTop: params.launcherMassDriverScrewUpwardsOffset.value + Math.max(
        params.launcherMassDriverScrewThreadRadius.value, params.launcherMassDriverScrewShaftOuterRadius.value),
      components: {[kind]:makeComponent(Class,path)} })
    facility.root.name=kind==='sled'?'launchSledStashingFacility':'adaptiveNutStashingFacility'
    facility.root.visible = this.showStashingFacility
    const storageCentre = facility.plan.centre.clone().applyQuaternion(facility.root.quaternion).add(point)
    const location = tram.ecefToGeodetic(storageCentre.x, storageCentre.y, storageCentre.z, this.planetSpec.ellipsoid)
    const specs = this.recoverySpecs
    specs[`${specPrefix}RampDistance`]={value:station,units:'m'}
    specs[`${specPrefix}Latitude`] = {value: location.lat, units: 'degrees'}
    specs[`${specPrefix}Longitude`] = {value: location.lon, units: 'degrees'}
    specs[`${specPrefix}Altitude`] = {value: location.alt, units: 'm'}
    specs[`${specPrefix}Capacity`] = {value: capacity, units: kind==='sled'?'sleds':'nuts'}
    for (const [axis, name] of [['x', 'Width'], ['y', 'Length'], ['z', 'Height']]) {
      specs[`${specPrefix}${name}`] = {value: facility.plan.size[axis], units: 'm'}
    }
    specs[`${specPrefix}StorageLift`] = {value: facility.plan.storageFloor, units: 'm'}
    return facility
  }

  // While it is fully coiled up (its deployment is animated), the elevated evacuated tube rests as close to the
  // ground as it can without touching it: COIL_REST_CLEARANCE above it (see findCoilRest).
  updateCoilRest(generation) {
    this.coilRestDrop = 0
    this.lastElevatedEvacuatedTubeDeploymentAlpha = -1   // (reshape it: see animate)
    if (!this.fixedTerrainHeight || !this.animateElevatedEvacuatedTubeDeployment || !this.evacuatedTubeCurve) return Promise.resolve()
    return this.findCoilRest().then(drop => {
      if (generation !== this.terrainFitGeneration) return
      this.coilRestDrop = drop
      this.lastElevatedEvacuatedTubeDeploymentAlpha = -1
    })
  }

  // How much further down (negative: up) the fully coiled-up tube must be brought (coiledTubeShape's restDrop) for
  // the bottom of the tube, wherever there is ground under it or its lift fans, to be COIL_REST_CLEARANCE above it.
  async findCoilRest() {
    const tube = this.evacuatedTubeCurve
    const count = Math.min(60000, Math.max(4096, Math.ceil(tube.getLength() / 15)))   // (every 15 m or so)
    const { points, weights } = coiledTubeShape(tube, 0, { count })
    const radius = this.tubeModelObject.radius
    const halfWidth = 4.5 * radius   // to the rims of the lift fans' disks (see MassDriverTube.createLiftFans)
    const ellipsoid = this.planetSpec.ellipsoid
    const along = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3()
    let drop = Infinity
    for (let i = 0; i < count; i++) {
      // (Next to the tube's fixed start, bringing the coil down hardly moves it.)
      if (weights[i] < 0.05) continue
      along.subVectors(points[Math.min(count - 1, i + 1)], points[Math.max(0, i - 1)])
      side.crossVectors(along, points[i]).normalize()
      let ground = null
      for (const k of [-1, 0, 1]) {
        p.copy(points[i]).addScaledVector(side, k * halfWidth)
        const { lat, lon } = tram.ecefToGeodetic(p.x, p.y, p.z, ellipsoid)
        const height = await this.fixedTerrainHeight(lat, lon)
        if (height !== null) ground = Math.max(ground ?? -Infinity, height)
      }
      if (ground === null) continue
      const { alt } = tram.ecefToGeodetic(points[i].x, points[i].y, points[i].z, ellipsoid)
      drop = Math.min(drop, (alt - radius - ground - COIL_REST_CLEARANCE) / weights[i])
    }
    return Number.isFinite(drop) ? drop : 0
  }

  // Path distance at which the object on `path` stops: where the motion along its last sub-curve ends.
  stopDistance(path) {
    const curves = path.superCurves
    const last = curves[curves.length - 1]
    const before = curves.slice(0, -1).reduce((sum, curve) => sum + curve.getLength(), 0)
    return before + Math.max(0, Math.min(last.getLength(), last.tTod(last.getDuration())))
  }

  // Path distance of the start (the bottom) of the ramp on `path`.
  rampStartDistance(path) {
    let distance = 0
    for (const curve of path.superCurves) {
      if (curve.name.startsWith('launchRampCurve')) return distance
      distance += curve.getLength()
    }
    return distance
  }

  fallBackFor(path) {
    const length = path.getLength()
    const layout = launchSledLayout(this.recoveryParams)
    const centreOffset = (layout.aft + layout.length / 2) * this.recoveryParams.launchSystemForwardScaleFactor.value
    const params=this.recoveryParams,rampStart=this.rampStartDistance(path)
    const area=launchSledFrontalArea(params)
    const density=params.evacuatedTubeInteriorPressure.value/(287.05*params.evacuatedTubeInteriorTemperature.value)
    if(!(params.launchSledMass.value>0)||!Number.isFinite(density)||density<0)throw new Error('Sled return needs positive sled mass and temperature, and nonnegative tube pressure.')
    // Cd=1 is an adjustable blunt-body estimate pending sled aerodynamic data.
    const dragFactor=0.5*density*params.launchSledCoefficientOfDrag.value*area/params.launchSledMass.value
    const profile=poweredSledReturnProfile({startDistance:this.stopDistance(path),
      // Motion uses the vehicle reference point; storage uses the sled centre.
      // Start braking when the sled centre reaches the ramp top, so a short
      // braking run (e.g. Hawaii) cannot leave its receiving centre in the EET.
      rampStartDistance:rampStart-centreOffset,
      rampTopDistance:rampStart+this.launchRampCurve[1].getLength()-centreOffset,
      radiusAt:s=>path.getPointAt(Math.max(0,Math.min(1,(s+centreOffset)/length))).length(),mu:this.mu,
      brakeAcceleration:this.launchSledBrakingDeceleration,
      motorAcceleration:params.launchSledReturnMotorAcceleration.value,
      cutoffSpeed:params.launchSledReturnMotorCutoffSpeed.value,dragFactor})
    this.stashingRampDistance=profile.endDistance-rampStart+centreOffset
    if(this.stashingRampDistance>this.launchRampCurve[1].getLength())throw new Error('The sled storage receiving centre is beyond the ramp top.')
    const specs=this.recoverySpecs
    specs.stashingFacilityRampDistance={value:this.stashingRampDistance,units:'m'}
    specs.launchSledStashingStopDistance={value:profile.endDistance,units:'m'}
    specs.launchSledReturnFrontalArea={value:area,units:'m2'}
    specs.launchSledReturnAirDensity={value:density,units:'kg/m3'}
    specs.launchSledReturnDragAt100={value:dragFactor*10000,units:'m/s2'}
    specs.launchSledReturnBrakingDistance={value:profile.brakingDistance,units:'m'}
    specs.launchSledReturnBrakingAcceleration={value:profile.brakingDeceleration,units:'m/s2'}
    specs.launchSledReturnBrakingEntrySpeed={value:profile.brakingEntrySpeed,units:'m/s'}
    return profile
  }

  checkRecoveryClearance() {
    const params = this.recoveryParams, specs = this.recoverySpecs
    if (!params || !specs) return
    const outbound = this.polyCurveForrf3
    const layout = launchQueueLayout(params)
    const frontReach = layout.front - layout.aft
    const distanceAt = time => {
      let distance = 0
      for (const curve of outbound.superCurves) {
        if (time <= curve.getDuration()) return distance + curve.tTod(Math.max(0, time))
        distance += curve.getLength()
        time -= curve.getDuration()
      }
      return distance
    }
    let required = 0
    for (const path of [this.polyCurveForrf1, this.polyCurveForrf2]) {
      if (!path || this.stashingRampDistance === null) continue
      required = Math.max(required, recoveryHeadway({
        returnEndTime: path.getDuration() + (path.fallBack?.duration ?? 0) + STASH_WAIT + STASH_TRANSFER,
        returnEndDistance: path.fallBack ? path.fallBack.distanceAt(path.fallBack.duration) : this.stopDistance(path),
        frontReach, outboundDuration: outbound.getDuration(), distanceAt }))
    }
    this.launchSledCoastBackToRampTime = this.polyCurveForrf2?.fallBack?.duration ?? 0
    specs.launchSledCoastBackToRampTime = {value: this.launchSledCoastBackToRampTime, units: 's'}
    specs.launchReturnMinimumSpacing = { value: required, units: 's' }
    const spacing = this.cadence?.spacing ?? params.launchVehicleSpacingInSeconds.value
    this.launchReturnClearanceSafe = spacing > required
    specs.launchReturnClearanceSafe = { value: this.launchReturnClearanceSafe ? 1 : 0, units: '' }
    if (!this.launchReturnClearanceSafe) console.warn(`Launch return collision condition detected: launch spacing ${spacing} s must exceed the required ${required.toFixed(1)} s needed for the sled and adaptive nut to stop, wait, and transfer into storage.`)
  }

  // The first path distance below where the object on `path` stops at which the path is out of sight under
  // the ground (or the sea), searching down the ramp; null if it never is.
  async groundEntryDistance(path) {
    const rampStart = this.rampStartDistance(path)
    const ramp = path.superCurves.find(curve => curve.name.startsWith('launchRampCurve'))
    if (!ramp) return null
    const length = path.getLength()
    const ellipsoid = this.planetSpec.ellipsoid
    const hasOcean = this.planetSpec.hasOcean === true
    const hidden = async (s) => {
      const p = path.getPointAt(s / length)
      const { lat, lon, alt } = tram.ecefToGeodetic(p.x, p.y, p.z, ellipsoid)
      const ground = await this.fixedTerrainHeight(lat, lon)
      return (ground !== null && alt < ground) || (hasOcean && alt < 0)
    }
    const step = 50 // m
    let open = Math.min(this.stopDistance(path), rampStart + ramp.getLength())
    if (await hidden(open)) return open
    for (let s = open - step; s > rampStart - step; s -= step) {
      let under = Math.max(rampStart, s)
      if (await hidden(under)) {
        // Narrow down where it goes under (to within a few metres).
        while (open - under > 2) {
          const mid = (open + under) / 2
          if (await hidden(mid)) under = mid
          else open = mid
        }
        return under
      }
      open = under
    }
    return null
  }

  setEngineeringTerrainSampler(sampler) {
    this.engineeringTerrainSampler=sampler
    this.updateTerrainFits()
  }

  async updateEngineeringTerrain(generation) {
    if(!this.engineeringTerrainSampler||!this.engineeringTerrainParams||!this.launchRampCurve?.[1])return
    const key=[...this.launchRampCurve,this.evacuatedTubeCurve,this.inlineNutStorage?.capacity,
      ...Object.values(this.tubeWallMassPerMeter??{}),
      ...[this.feederRailCurve,this.massDriver1Curve,this.massDriver2Curve],
      ...['launcherTrussWidthHeightRatio','launcherTrussSteelYieldStrength','launcherTrussSteelElasticModulus','launcherTrussEngineeringFactor','launcherTrussMemberWallFraction','launcherTrussMinimumMemberDiameter','launcherTubeSupportSpacing','launcherTerrainSampleSpacing','launcherMassDriverTubeInnerRadius','launcherMassDriverTubeWallThickness',
      'launcherMassDriverTubeLinerThickness','elevatedEvacuatedTubeInnerRadius','elevatedEvacuatedTubeThickness',
      'launcherSubmergedTubeMassRatio','launcherSubmergedTubeSteelVolumeFraction','densityOfConcrete','costOfConcrete','launcherMooringSpanPerCableLength','launcherMassDriverMooringSpacing','launcherMassDriverMooringForkLevels','launcherMassDriverMooringSpread']
      .map(k=>this.engineeringTerrainParams[k].value)]
    if(!this.engineeringTerrainKey?.every((v,i)=>v===key[i])) {
      this.engineeringTerrainKey=key;this.terrainProfiles=null
      this.engineeringTerrainPromise=launcherTerrainProfiles(this,this.engineeringTerrainParams,this.planetSpec,this.engineeringTerrainSampler)
    }
    const profiles=await this.engineeringTerrainPromise
    if(generation===this.terrainFitGeneration){
      this.terrainProfiles=profiles
      if(this.nutRecovery&&this.planetSpec.hasOcean&&this.nutRecoverySiteOverride?.key!==this.nutRecoverySiteKey) {
        const site=await marineRecoverySite(this,profiles)
        if(generation!==this.terrainFitGeneration)return
        this.nutRecoverySiteOverride={key:this.nutRecoverySiteKey,...(site??{marineStartDistance:null})}
        if(site) {
          const args=[...this.referenceFrameArgs];args[1]=this.timeSinceStart??args[1]
          // Rebuild through the normal update entry point so recovery meshes,
          // suspension, reference frames and timing all use the fitted path.
          this.previousTrajectoryCurvesParameters.clear()
          this.update(...args)
          return
        }
      }
      this.submergedRampLoadCheck=submergedRampLoadCheck(profiles.routes.find(r=>r.name==='vehicle'),this.launchRampCurve[1].profile,this.engineeringTerrainParams,this.adaptiveNutDetachDistance)
      const loadCheck=this.submergedRampLoadCheck
      if(!loadCheck.safe)console.warn(`Submerged ramp requires compression trestles for upward train acceleration: ${loadCheck.maxAcceleration.toFixed(3)} m/s² at ${(loadCheck.criticalDistance/1000).toFixed(3)} km from the ramp entrance.`)
      await updateAboveGradeSupports(this,this.engineeringTerrainParams,this.scene)
      await updateUnderwaterTunnelPortals(this,this.engineeringTerrainParams,this.scene)
    }
  }

  // fixedTerrainHeight(latDeg, lonDeg) -> Promise<metres | null>: the ground's height from fixed data (the same
  // wherever the camera has been: Planet.fixedGroundHeight), to fit the launcher to (updateTerrainFits).
  setFixedTerrainHeight(fixedTerrainHeight) {
    this.fixedTerrainHeight = fixedTerrainHeight
    this.updateTerrainFits()
  }

  // sampleTerrainHeight(latDeg, lonDeg) -> { heightMeters } | null (null while its data loads): where the
  // tube's mooring cables find the sea floor; version(): goes up as more of that data arrives. Tube segments
  // built before it is set (or before their sea floor has loaded) place their anchors later (see MooringCables).
  setTerrainSampler(sampleTerrainHeight, version = () => 0) {
    if (this.tubeModelObject) this.tubeModelObject.sampleTerrainHeight = sampleTerrainHeight
    MooringCables.terrainVersion = version
  }

  // The weather date changed (seaPlacement.setWeatherDate): the lift fans lean into the new wind.
  resetWeather() {
    this.tubeModelObject?.resetLiftFans(this.scene)
  }

  // Where the launcher begins: the start of its tube (planet coordinates), or null before it is built.
  startPoint() {
    const curve = virtualMassDriverTube.refFrames?.[0]?.curve?.superCurves?.[0]
    return curve ? curve.getPointAt(0, new THREE.Vector3()) : null
  }

  // The breech: the start of the tube and its direction there ({ point, tangent }, planet coordinates), or
  // null before it is built.
  startFrame() {
    const curve = virtualMassDriverTube.refFrames?.[0]?.curve?.superCurves?.[0]
    return curve ? { point: curve.getPointAt(0, new THREE.Vector3()), tangent: curve.getTangentAt(0, new THREE.Vector3()).normalize() } : null
  }

  // The terminal's launcher connection sits just ahead of the rear train, enclosing it in the building.
  terminalFrame() {
    return this.queueInfrastructure?.terminalFrame ?? this.startFrame()
  }

  // Points along the launcher's tube from its start, every `step` metres (planet coordinates); empty
  // before it is built.
  pathPoints(step = 1000) {
    const points = []
    for (const curve of virtualMassDriverTube.refFrames?.[0]?.curve?.superCurves ?? []) {
      const n = Math.max(1, Math.ceil(curve.getLength() / step))
      for (let i = points.length ? 1 : 0; i <= n; i++) points.push(curve.getPointAt(i / n, new THREE.Vector3()))
    }
    return points
  }

  // The evacuated tube near `localPoint` (planet coordinates), within maxDistance of its axis: { point,
  // tangent (its axis's nearest point and direction there, planet coordinates), radius (inside) }, or null.
  // (Inside it there is vacuum rather than water: used for the underwater view.)
  tubeNear(localPoint, maxDistance) {
    const refFrame = virtualMassDriverTube.refFrames?.[0]
    if (!refFrame || !virtualMassDriverTube.isVisible || !this.tubeInnerRadius) return null
    let best = null, bestCurve = null
    for (const curve of refFrame.curve.superCurves) {
      const nearest = nearestOnCurve(curve, localPoint, maxDistance)
      if (nearest && (!best || nearest.distance < best.distance)) { best = nearest; bestCurve = curve }
    }
    if (!best || best.distance > maxDistance) return null
    return { point: bestCurve.getPointAt(best.u, new THREE.Vector3()), tangent: bestCurve.getTangentAt(best.u, new THREE.Vector3()).normalize(), radius: this.tubeInnerRadius }
  }

  // Animation state beyond (parameters, timeSinceStart): the time at which the animation is frozen while
  // all animate* flags are off. Plain JSON, for recordings replayed elsewhere.
  getAnimationState() {
    return { frozenTimeSinceStart: this.frozenTimeSinceStart }
  }

  setAnimationState(state) {
    if (state && Number.isFinite(state.frozenTimeSinceStart)) this.frozenTimeSinceStart = state.frozenTimeSinceStart
  }

  // ---- Moving objects at any simulated time (camera anchors in shots) ----------------------------
  // Every launch is a pure function of time (the k-th launch leaves at k * spacing), so where a given
  // launch's vehicle, sled or nut is at any moment can be worked out without it being on screen.

  movingObjectClass(className) {
    return this.objectClasses?.find(c => c.className === className && c.refFrames?.[0]) ?? null
  }

  // The time the animation shows at simulated time `simTime` (it is frozen while every animate* flag is off).
  animationTimeAt(simTime) {
    return (this.animateLaunchVehicles || this.animateLaunchSleds || this.animateAdaptiveNuts) ? simTime : this.frozenTimeSinceStart
  }

  // { position (the object's centre), forward, upward, rightward } in planet coordinates, for launch
  // `launchIndex` at `simTime` (before the launch: in the terminal, or at the start of its path without
  // one; after: at the end), or null.
  movingObjectFrameAt(className, launchIndex, simTime) {
    const objectClass = this.movingObjectClass(className)
    if (!objectClass) return null
    const refFrame = objectClass.refFrames[0]
    const adj = objectClass.adjustedTime(this.animationTimeAt(simTime))
    if(className==='virtualAdaptiveNuts'&&this.inlineNutStorage) {
      const limit=MovingVirtualObject.stagedLaunches>0?MovingVirtualObject.stagedLaunches-1:Infinity
      const parked=this.inlineNutStorage.displayedFrameAt(launchIndex,adj,limit)
      if(parked)return {...parked,curve:this.inlineNutStorage.curve}
    }
    const deltaT = Math.max(-objectClass.queueLead(), Math.min(pathDuration(refFrame.curve), adj - launchIndex * objectClass.tInc))
    const object = Object.create(objectClass.prototype)
    object.launchIndex = launchIndex
    object.timeLaunched = launchIndex * objectClass.tInc
    const frame = object.frameAt(refFrame, deltaT)
    const position = objectClass.visualScale
      ? visuallyScaleLauncherPoint(frame.centre, launchTrainVisualPivot(frame, objectClass.vehicleCentreOffset), frame.orientation, objectClass.visualScale)
      : frame.centre
    return { position, forward: frame.forward, upward: frame.upward, rightward: frame.rightward,curve:frame.f.curve }
  }

  // Launch indices of `className` objects in flight at simTime (only every launchStride-th launch is shown).
  activeLaunchIndicesAt(className, simTime) {
    const objectClass = this.movingObjectClass(className)
    if (!objectClass || !(objectClass.numObjects > 0)) return []
    const time=objectClass.adjustedTime(this.animationTimeAt(simTime))
    const indices=objectClass.activeLaunchIndices(time,pathDuration(objectClass.refFrames[0].curve))
    if(className==='virtualAdaptiveNuts'&&this.inlineNutStorage) {
      const first=MovingVirtualObject.prepopulatedLaunches>0?1-MovingVirtualObject.prepopulatedLaunches:0
      const stride=MovingVirtualObject.stagedLaunches>0||MovingVirtualObject.prepopulatedLaunches>0?1:Math.max(1,objectClass.launchStride)
      for(let slot=0;slot<this.inlineNutStorage.capacity;slot++) {
        const k=first+slot*stride
        if(this.inlineNutStorage.frameAt(k,time)&&!indices.includes(k))indices.push(k)
      }
    }
    return indices
  }

  // Simulated time at which launch `launchIndex` has been on its path for `deltaT` seconds.
  launchSimTime(className, launchIndex, deltaT = 0) {
    const objectClass = this.movingObjectClass(className)
    if (!objectClass || !(objectClass.slowDownPassageOfTime > 0)) return null
    return objectClass.launcherStartDelayInSeconds + (launchIndex * objectClass.tInc + deltaT) / objectClass.slowDownPassageOfTime
  }

  // The shown launch (a multiple of the launch stride) that starts first at or after simTime.
  nextLaunchIndex(className, simTime) {
    const objectClass = this.movingObjectClass(className)
    if (!objectClass || !(objectClass.tInc > 0) || !(objectClass.numObjects > 0)) return null
    const step = Math.max(1, objectClass.launchStride | 0)
    const adj = (simTime - objectClass.launcherStartDelayInSeconds) * objectClass.slowDownPassageOfTime
    return Math.max(0, Math.ceil(adj / (step * objectClass.tInc) - 1e-9)) * step
  }

  // Named stages of a launch's path: [{ name, deltaT }], from the sub-curves of the object's path (and
  // its egress from the terminal, before it, at negative deltaT).
  launchStages(className) {
    const objectClass = this.movingObjectClass(className)
    if (!objectClass) return []
    const path = objectClass.refFrames[0].curve
    const stages = []
    if (objectClass.egressDuration > 0) stages.push({ name: 'egress', deltaT: -objectClass.egressDuration })
    let t = 0
    for (const curve of path.superCurves) {
      stages.push({ name: curve.name, deltaT: t })
      t += curve.getDuration()
    }
    if (path.fallBack?.duration > 0) {
      stages.push({ name: 'fallBack', deltaT: t })
      t += path.fallBack.duration
    }
    if (className === 'virtualLaunchVehicles' && this.spaceportMission) {
      const rendezvous = this.spaceportReleaseTime + this.spaceportMission.apogeeTime
      stages.push({name: 'spaceportSledAccelerationStart', deltaT: this.spaceportReleaseTime + this.spaceportMission.sledAccelerationStartTime},
        {name: 'spaceportRendezvous', deltaT: rendezvous},
        {name: 'spaceportCaptureComplete', deltaT: rendezvous + this.spaceportMission.captureDuration})
    }
    stages.push({ name: 'end', deltaT: t })
    stages.sort((a, b) => a.deltaT - b.deltaT)
    return stages
  }

  update(dParamWithUnits, timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile) {
    this.engineeringTerrainParams=dParamWithUnits

    this.bracketInfrastructure?.dispose();this.bracketInfrastructure=null
    this.tubeSuspension?.dispose()
    this.tubeSuspension = null
    this.tubeStabilization?.dispose()
    this.tubeStabilization = null
    this.stashingFacility?.dispose()
    this.stashingFacility = null
    this.nutStashingFacility?.dispose()
    this.nutStashingFacility = null
    this.inlineNutStorage?.dispose()
    this.inlineNutStorage = null
    this.versionNumber++

    // Re-read the camera ranges (ParameterStore.derive scales them with the visual exaggeration), both
    // for reference frames rebuilt below and, further down, for the existing ones.
    this.cameraRange[0] = dParamWithUnits['massDriverCameraRange'].value
    this.cameraRange[1] = dParamWithUnits['launchSledCameraRange'].value
    this.cameraRange[2] = dParamWithUnits['vehicleInTubeCameraRange'].value
    this.cameraRange[3] = dParamWithUnits['lauchVehicleCameraRange'].value

    // radiusAtLatitude takes geodetic latitude in degrees
    this.planetRadius = tram.radiusAtLatitude(dParamWithUnits['launcherRampEndLatitude'].value, planetSpec.ellipsoid)

    const massDriverMode = (dParamWithUnits['launchTrajectorySelector'].value !== 1)
    if (massDriverMode) {
      this.tubeModelObject.update(dParamWithUnits)
      this.railModelObject.update(dParamWithUnits)
    }

    this.animateLaunchVehicles = dParamWithUnits['animateLaunchVehicles'].value ? 1 : 0
    this.animateLaunchSleds = dParamWithUnits['animateLaunchSleds'].value ? 1 : 0
    this.animateAdaptiveNuts = dParamWithUnits['animateAdaptiveNuts'].value ? 1 : 0
    this.animateElevatedEvacuatedTubeDeployment = dParamWithUnits['animateElevatedEvacuatedTubeDeployment'].value
    this.lastElevatedEvacuatedTubeDeploymentAlpha = -1
    this.slowDownPassageOfTime = dParamWithUnits['launcherSlowDownPassageOfTime'].value
    this.launcherStartDelayInSeconds = dParamWithUnits['launcherStartDelayInSeconds'].value
    this.showMarkers = dParamWithUnits['showMarkers'].value
    this.showStashingFacility = dParamWithUnits.showStashingFacility?.value ?? true
    this.massDriverTubeSegments = dParamWithUnits['numVirtualMassDriverTubes'].value
    this.massDriverRailSegments = dParamWithUnits['numVirtualMassDriverRails'].value
    this.frozenTimeSinceStart = timeSinceStart

    this.refFramesChanged = massDriverMode ? this.trajectoryCurvesParametersHaveChanged(dParamWithUnits, this.previousTrajectoryCurvesParameters) : true

    if (this.refFramesChanged || !this.refFrames) {
      this.trajectoryVersion = (this.trajectoryVersion || 0) + 1
      this.updateReferenceFrames(dParamWithUnits, timeSinceStart, planetCoordSys, planetSpec, tetheredRingRefCoordSys, mainRingCurve, crv, specs, genLauncherKMLFile, kmlFile)
    }
    else {
      // Shape-only or count changes: tear down just the affected classes
      const changed = new Set()
      this.objectClasses.forEach(objectClass => {
        if (objectClass.isTeardownRequired(dParamWithUnits, this.massDriverScrewSegments)) {
          objectClass.removeAllVirtualObjects()
          changed.add(objectClass)
        }
        objectClass.needsObjects = false
      })
      this.buildModelPools(dParamWithUnits)  // sets needsObjects on classes whose pools were rebuilt
      this.objectClasses.forEach(objectClass => { if (objectClass.needsObjects) changed.add(objectClass) })
      // Non-recyclable models (tubes, rails, humans) are built from factory parameters; rebuild visible ones.
      ;[virtualMassDriverTube, virtualMassDriverRail, virtualHumanFigure].forEach(objectClass => {
        if (this.objectClasses.includes(objectClass)) {
          objectClass.removeAllVirtualObjects()
          changed.add(objectClass)
        }
      })
      this.configureObjectClasses(dParamWithUnits, planetSpec)
      changed.forEach(objectClass => {
        if (objectClass.numObjects > 0) objectClass.addNewVirtualObjects(objectClass.refFrames)
      })
      this.refFrames.forEach(refFrame => { refFrame.forceVisibilityRefresh = true })
      this.configureStashingFacility(dParamWithUnits)
      this.configureBrackets(dParamWithUnits)
      this.tubeWallMassPerMeter=tubeWallInstalledMass(dParamWithUnits,this)
      this.tubeModelObject.wallInstalledMass=this.tubeWallMassPerMeter
      this.updateTerrainFits()
    }

    updateNutRecoveryInfrastructure(this, dParamWithUnits, planetCoordSys, createRecoveryEndPretension)

    // Propagate the (possibly exaggeration-scaled) camera ranges to reference frames that were not rebuilt.
    const cameraRangeIndex = { massDriver2RefFrame: 0, adaptiveNutRefFrame: 1, launchSledRefFrame: 1,
      stagedLaunchRailRefFrame: 1, launchVehicleInTubeRefFrame: 2,
      stagedLaunchTubeRefFrame: 2, launchVehicleRefFrame: 3, rocketLaunchRefFrame: 3 }
    this.refFrames?.forEach(refFrame => {
      const index = cameraRangeIndex[refFrame.name]
      if (index !== undefined) refFrame.cameraRange = this.cameraRange[index]
    })

    // Update launch trajectory markers
    this.tubeSuspensionEngineering=null
    if (massDriverMode && dParamWithUnits.launcherLocationMode.value === 0 && !this.animateElevatedEvacuatedTubeDeployment && this.evacuatedTubeCurve) {
      planetCoordSys.updateWorldMatrix(true, false)
      tetheredRingRefCoordSys.updateWorldMatrix(true, false)
      const ringToPlanet = planetCoordSys.matrixWorld.clone().invert().multiply(tetheredRingRefCoordSys.matrixWorld)
      const plan=planTubeSuspension({params:dParamWithUnits,tubeCurve:this.evacuatedTubeCurve,mainRingCurve,crv,ringToPlanet})
      this.tubeSuspensionEngineering={plan,tubeCurve:this.evacuatedTubeCurve,
        tubeRadius:dParamWithUnits.elevatedEvacuatedTubeInnerRadius.value,params:dParamWithUnits}
      if(dParamWithUnits.showSuspensionTethers.value&&dParamWithUnits.showMassDriverTube.value)
      this.tubeSuspension = new TubeSuspension({ plan,params: dParamWithUnits, tubeCurve: this.evacuatedTubeCurve,
        mainRingCurve, crv, ringToPlanet, parent: planetCoordSys, tubeRadius: dParamWithUnits.elevatedEvacuatedTubeInnerRadius.value * this.tubeModelObject.visualRadiusScale })
    }
    if (massDriverMode && dParamWithUnits.showStabilizationTethers.value && dParamWithUnits.showMassDriverTube.value &&
      dParamWithUnits.launcherLocationMode.value === 0 && !this.animateElevatedEvacuatedTubeDeployment && this.evacuatedTubeCurve) {
      this.tubeStabilization = new TubeStabilization({ params: dParamWithUnits, tubeCurve: this.evacuatedTubeCurve,
        parent: planetCoordSys, tubeRadius: dParamWithUnits.elevatedEvacuatedTubeInnerRadius.value * this.tubeModelObject.visualRadiusScale,
        ellipsoid: planetSpec.ellipsoid, getSampler: () => this.tubeModelObject.sampleTerrainHeight })
    }

    const showMarkers = dParamWithUnits['showLaunchTrajectory'].value && dParamWithUnits['showMarkers'].value
    ;[this.launchTrajectoryWhiteMarker, this.launchTrajectoryRedMarker, this.launchTrajectoryGreenMarker, this.launchTrajectoryBlueMarker,
      this.launchTrajectoryOrangeMarker, this.launchTrajectoryMarker5, this.launchTrajectoryMarker6].forEach(marker => { marker.visible = showMarkers })

    this.glow.configure(this.effectiveParams(dParamWithUnits), planetSpec)

    // Re-sample on range or engineering changes, only when grappler curves are selected.
    this.xyChart.setProvider('grapplers', GRAPPLER_CURVES, (start, end) => {
      const data = massDriverMode ? grapplerTelemetry(virtualAdaptiveNut, start, end, this.timeWithinFeederRail) : GRAPPLER_CURVES.map(() => [])
      GRAPPLER_CURVES.forEach((name, i) => this.xyChart.addCurve(name, ['%', 'degrees', 'm', 'm'][i], data[i]))
    })
    this.chartTime = time => virtualAdaptiveNut.adjustedTime(time)
    this.xyChart.configure(dParamWithUnits)
    this.xyChart.visible = dParamWithUnits['showXYChart'].value

  }

  // Kept for compatibility: releases the models of one class of virtual objects.
  removeOldVirtualObjects(scene, refFrames, objectName) {
    const objectClass = this.objectClasses.find(c => c.className === objectName)
    if (objectClass) objectClass.removeAllVirtualObjects()
  }

  // Draws the trajectory as one LineSegments, relative to its start. It reaches orbit, thousands of kilometres
  // from there, where float32 vertex positions would only be good to ~0.1 m, so it is drawn relative to the
  // eye (see relativeToEye.js): exact to well under a millimetre near the camera, wherever it is along it.
  drawLaunchTrajectoryLine(dParamWithUnits, planetCoordSys) {

    if (this.launchTrajectoryMesh) {
      planetCoordSys.remove(this.launchTrajectoryMesh)
      disposeModels([this.launchTrajectoryMesh], { geometries: true, materials: true })
      this.launchTrajectoryMesh = null
    }

    const color = new THREE.Color()
    const mission = this.spaceportMission
    const returnTime = mission?.ballisticReturnTime(this.planetRadius)
    const totalDuration = returnTime != null
      ? this.spaceportReleaseTime + returnTime : this.launchTrajectoryLine.getDuration()
    const tStep = 1 // second

    const pointAt = (deltaT) => {
      // Display the missed-capture descent without changing the actual spacecraft's motion.
      if (returnTime != null && deltaT >= this.spaceportReleaseTime + mission.apogeeTime) {
        return mission.ballisticStateAt(deltaT - this.spaceportReleaseTime).position
      }
      const res = this.launchTrajectoryLine.findRelevantCurve(deltaT)
      const relevantCurve = res.relevantCurve
      const length = res.relevantCurveLength
      const d = (length > 0) ? Math.max(0, Math.min(1, relevantCurve.tTod(Math.max(0, deltaT - res.relevantCurveStartTime)) / length)) : 0
      return relevantCurve.getPointAt(d)
    }

    const group = new THREE.Group()
    group.name = 'launchTrajectory'
    group.visible = dParamWithUnits['showLaunchTrajectory'].value
    group.renderOrder = 1

    const origin = pointAt(0)
    const offsets = []   // (float64, relative to origin)
    const colors = []
    let prev = origin
    if (Number.isFinite(totalDuration)) {
      for (let deltaT = tStep; deltaT < totalDuration + tStep; deltaT += tStep) {
        const curr = pointAt(Math.min(deltaT, totalDuration))
        offsets.push(prev.x - origin.x, prev.y - origin.y, prev.z - origin.z)
        offsets.push(curr.x - origin.x, curr.y - origin.y, curr.z - origin.z)
        // Major hash marks every 60 seconds and minor ones every 10 seconds
        const floorT = Math.floor(deltaT)
        if ((floorT%10==9) || (floorT%60==58)) color.setHSL(0.0, 0.8, 0.7)
        else color.setHSL(0.35, 0.8, 0.3)
        colors.push(color.r, color.g, color.b, color.r, color.g, color.b)
        prev = curr
      }
    }
    if (offsets.length > 0) {
      const { high, low } = splitPositions(offsets)
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(high, 3))
      geometry.setAttribute('positionLow', new THREE.BufferAttribute(low, 3))
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
      const material = withRelativeToEye(new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: dParamWithUnits['launchTrajectoryVisibility'].value
      }))
      const line = new THREE.LineSegments(geometry, material)
      line.name = 'launchTrajectoryLine'
      line.position.copy(origin)
      line.renderOrder = 1
      line.onBeforeRender = (renderer, scene, camera) => material.userData.setCamera(line, camera)
      group.add(line)
    }

    this.launchTrajectoryMesh = group
    planetCoordSys.add(group)
  }

  unusedCalculations() {
      // TBD these parameters should come from "the universe"
      console.error('Executing unused code!')

      this.MPayload = 60000;
      this.Alt_LEO = 400000;
      this.Alt_Perigee = 48000;
      this.WholesaleElectricityCost = 0.05;
      this.LiquidHydrogenCostPerGallon = 0.98;
      this.LiquidOxygenCostPerGallon = 0.67;
      this.MassOfOneGallonOfLiquidHydrogen = 0.2679; // kg / Gallon
      this.MassOfOneGallonOfLiquidOxygen = 4.322; // kg / Gallon
      this.MassOfHydrogen = 384071 * this.MassOfOneGallonOfLiquidHydrogen;
      this.MassOfOxygen = 141750 * this.MassOfOneGallonOfLiquidOxygen;
      this.FuelCostPerkg = (this.MassOfHydrogen / this.MassOfOneGallonOfLiquidHydrogen * this.LiquidHydrogenCostPerGallon + this.MassOfOxygen / this.MassOfOneGallonOfLiquidOxygen * this.LiquidOxygenCostPerGallon) / (this.MassOfHydrogen + this.MassOfOxygen);
      this.EstimatedCostToFuelSLSToLEO = ((979452 - 85270) + (30710 - 3490)) * this.FuelCostPerkg / 95000;
      this.RocketsSpecificImpulse = 452; // RS-25
      this.RocketEnginesMass = 3527; // RS-25
      this.LauncherEfficiency = 0.75;
      this.MaxGees = 3;
      this.LauncherAltitude = 32000;
      this.Alt_EvacuatedTube = 32000;
      this.VehicleRadius = 2.4/2; // Assuming a cylindrically shaped vehicle the diameter of an RS-25 Rocket Engine

      this.R_LEO = this.planetRadius + this.Alt_LEO;

      this.PotentialEnergy_Joules = -this.mu * this.MPayload / this.planetRadius;
      this.PotentialEnergy_kWh = this.PotentialEnergy_Joules / 3600000;
      this.CostOfPotentialEnergyToEscape = -this.PotentialEnergy_kWh * this.WholesaleElectricityCost;
      this.CostPerkgToEscape = this.CostOfPotentialEnergyToEscape / this.MPayload;
      this.LEOOrbitVelocity = Math.sqrt(this.mu / (this.planetRadius + this.Alt_LEO));
      this.Alt_Apogee = this.Alt_LEO;
      this.EllipseMajorAxisLength = this.Alt_Perigee + this.planetRadius * 2 + this.Alt_Apogee;
      this.EllipseSemiMajorAxisLength = this.EllipseMajorAxisLength / 2;
      this.Eccentricity = 1.0 - (this.planetRadius + this.Alt_Perigee) / this.EllipseSemiMajorAxisLength;
      this.EllipseSemiMinorAxisLength = this.EllipseSemiMajorAxisLength * Math.sqrt(1 - this.Eccentricity**2);

      this.EllipticalOrbitPerigeeVelocity = Math.sqrt(this.mu*(2 / (this.planetRadius + this.Alt_Perigee) - 2 / this.EllipseMajorAxisLength));
      this.EllipticalOrbitApogeeVelocity = Math.sqrt(this.mu*(2 / (this.planetRadius + this.Alt_Apogee) - 2 / this.EllipseMajorAxisLength));
      this.EllipticalOrbitVelocityAtLauncherExit = Math.sqrt(this.mu * (2 / (this.planetRadius + this.Alt_EvacuatedTube) - (1 / this.EllipseSemiMajorAxisLength)));
      this.EllipticalOrbitPeriod = 2 * Math.PI * Math.sqrt(Math.pow(this.EllipseSemiMajorAxisLength, 3) / (this.mu));
      this.EarthsRimSpeed = 2 * Math.PI*(this.planetRadius + this.Alt_Perigee) / 24 / 3600;  // ToDo: This needs to be a function of where edge of ring is
      this.DeltaVeeToCircularizeOrbit = this.LEOOrbitVelocity - this.EllipticalOrbitApogeeVelocity;
      this.DeltaVeeToDeCircularizeOrbit = this.DeltaVeeToCircularizeOrbit; // Need this much DeltaV to return to Earth
      this.TotalDeltaV = this.DeltaVeeToCircularizeOrbit + this.DeltaVeeToDeCircularizeOrbit;
      this.M0OverMf = Math.exp(this.TotalDeltaV / (this.RocketsSpecificImpulse*this.const_g));
      this.FueledVehicleMassAtApogee = (this.MPayload + this.RocketEnginesMass)*this.M0OverMf;
      this.FueledVehiclesKineticEnergyAtPerigee_Joules = 0.5*this.FueledVehicleMassAtApogee*(this.EllipticalOrbitPerigeeVelocity - this.EarthsRimSpeed)**2;
      this.FueledVehiclesKineticEnergyAtPerigee_kWh = this.FueledVehiclesKineticEnergyAtPerigee_Joules / 3600000;
      this.CostToLaunchFueledVehicle = this.FueledVehiclesKineticEnergyAtPerigee_kWh * this.LauncherEfficiency * this.WholesaleElectricityCost;
      this.CostPerkgOfPayload = this.CostToLaunchFueledVehicle / this.MPayload;

      // Next, we will work out the length of the launcher's track and the launch time...
      this.LauncherTrackLength = 0.5*(this.EllipticalOrbitPerigeeVelocity - this.EarthsRimSpeed)**2 / (this.MaxGees*this.const_g);
      this.AccelerationTime = Math.sqrt(2 * this.LauncherTrackLength / (this.MaxGees*this.const_g));
      // A rough approximation here - assuming that the S curve is close to flat so we can just subtract or add one Gee to account for Earth's Gravity 
      this.AllowableUpwardTurningRadius = this.EllipticalOrbitPerigeeVelocity**2 / ((this.MaxGees - 1)*this.const_g);
      this.AllowableDownwardTurningRadius = this.EllipticalOrbitPerigeeVelocity**2 / ((this.MaxGees + 1)*this.const_g);
      if (this.Alt_Perigee > this.LauncherAltitude) {
          // In this case we know that the optimal release point is at the orbit's perigee.
          const TriangleSideA = this.planetRadius + this.Alt_Perigee - this.AllowableDownwardTurningRadius;
          const TriangleSideB = this.planetRadius + this.LauncherAltitude + this.AllowableUpwardTurningRadius;
          const TriangleSideC = this.AllowableUpwardTurningRadius + this.AllowableDownwardTurningRadius;
          const AngleA = Math.acos((TriangleSideA**2 - TriangleSideB**2 - TriangleSideC**2) / (-2 * TriangleSideB*TriangleSideC));
          const AngleB = Math.acos((TriangleSideB**2 - TriangleSideA**2 - TriangleSideC**2) / (-2 * TriangleSideA*TriangleSideC));
          const AngleD = Math.PI - AngleB;
          this.CurveUpDistance = AngleA * this.AllowableUpwardTurningRadius;
          this.CurveDownDistance = AngleD * this.AllowableDownwardTurningRadius;
      }
      else {
          // In this case the optimal release point is not the eliptical orbit's perigee, but rather the point where the eliptical orbit 
          // intercects with Alt_EvacuatedTubeHeight, or the highest altitude at which it is feasible to use the launch system to alter
          // the tragectory of the vehicle. We need to figure out the location of this point and the velocity vector at that point.

          this.CurveUpDistance = 0;
          this.CurveDownDistance = 0;
      }
      this.TotalSCurveDistance = this.CurveUpDistance + this.CurveDownDistance;
      this.launchVehicleTimeWithinRamp = this.CurveUpDistance / this.EllipticalOrbitPerigeeVelocity;
      this.CurveDownTime = this.CurveDownDistance / this.EllipticalOrbitPerigeeVelocity;
      this.TotalTimeInLaunchSystem = this.AccelerationTime + this.launchVehicleTimeWithinRamp + this.CurveDownTime;
      this.VehicleCrossSectionalAreaForDrag = Math.PI * this.VehicleRadius ** 2
  }

  getOrbitalElementsFromStateVectorWrapper() {
    return (...args) => this.orbitalElementsFromStateVector(...args)
  }
  getRV_from_R0V0AandtWrapper() {
    return (...args) => this.RV_from_R0V0Aandt(...args)
  }
  
}

launcher.prototype.animate = LauncherAnimate.defineAnimate()
launcher.prototype.updateCoiledEvacuatedTube = LauncherAnimate.defineUpdateCoiledEvacuatedTube()
launcher.prototype.updateMassDriverTubes = LauncherAnimate.defineUpdateMassDriverTubes()
launcher.prototype.updateStaticModels = LauncherAnimate.defineUpdateStaticModels()
launcher.prototype.trajectoryCurvesParametersHaveChanged = LaunchTrajectoryUtils.defineTrajectoryCurvesParametersHaveChanged()
launcher.prototype.updateTrajectoryCurves = LaunchTrajectoryUtils.defineUpdateTrajectoryCurves()
launcher.prototype.updateTrajectoryCurvesRocket = LaunchTrajectoryRocket.defineUpdateTrajectoryCurvesRocket()

// Methods from OrbitMath.js
launcher.prototype.stumpC = OrbitMath.define_stumpC()
launcher.prototype.stumpS = OrbitMath.define_stumpS()
launcher.prototype.f_and_g = OrbitMath.define_f_and_g()
launcher.prototype.fDot_and_gDot = OrbitMath.define_fDot_and_gDot()
launcher.prototype.kepler_U = OrbitMath.define_kepler_U()
launcher.prototype.RV_from_R0V0Aandt = OrbitMath.define_RV_from_R0V0Aandt()
launcher.prototype.orbitalElementsFromStateVector = OrbitMath.define_orbitalElementsFromStateVector()

//launcher.prototype.calculateTimeToApogeeFromOrbitalElements = OrbitMath.define_calculateTimeToApogeeFromOrbitalElements()
//launcher.prototype.getAltitudeDistanceAndVelocity = OrbitMath.define_getAltitudeDistanceAndVelocity()
launcher.prototype.getAirDensity = OrbitMath.define_getAirDensity()
launcher.prototype.saveGeometryAsSTL = SaveGeometryAsSTL.define_SaveGeometryAsSTL()
launcher.prototype.genLauncherSpecs = EngineeringDetails.define_genLauncherSpecs()
