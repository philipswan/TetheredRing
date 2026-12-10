import {
	BufferGeometry,
	Vector3,
	BufferAttribute
} from 'three'
//} from 'https://cdn.skypack.dev/three@0.133.1/build/three.module.js'

import * as tram from '../utils/tram.js'
import * as kmlutils from '../export/kmlutils.js'
import { curveForkTree, forkedTether, ringEndForkLevel } from '../tethers/forkedTether.js'

// Roots (TetherGeometry's rootProfiles) are sampled at most this far apart along the catenary.
const ROOT_PROFILE_STEP = 100 // m

// The tetherPointBxAvePercent (keeping tetherPointBxDeltaPercent, the stagger between the two tether
// types) at which the two types, between them, pull on the ring inwards with radialTension (N per
// metre of ring, in the ring's cylindrical frame: negative is towards the axis) while carrying
// axialTension along the axis: the forces at the ring then cancel where gravity and the moving ring's
// centrifugal load there need that pull. The same design equations as TetherGeometry (Eqs 10-12, 20).
export function balancedPointBxAvePercent(planetSpec, crv, dParamWithUnits, axialTension, radialTension) {
  const radiusOfPlanet = planetSpec.ellipsoid.a
  const g = planetSpec.gravitationalParameter / ((radiusOfPlanet + dParamWithUnits['ringFinalAltitude'].value / 2)**2)
  const c = dParamWithUnits['tetherFiberTensileStrength'].value*1000000 / dParamWithUnits['tetherEngineeringFactor'].value / dParamWithUnits['tetherFiberDensity'].value / g
  const height = crv.currentMainRingAltitude
  const tempPointPx = c * Math.acos(Math.exp(-height/c))      // Eq 11
  const ω_P = -(Math.PI/2 - crv.currentEquivalentLatitude)
  const delta = dParamWithUnits['tetherPointBxDeltaPercent'].value
  const radial = (ave) => {
    let sum = 0
    for (const sign of [-1, 1]) {
      const Bx = tempPointPx * (ave + sign * delta/2)/100
      const By = c * Math.log(1/Math.cos(Bx/c))               // Eq 10
      const Px = c * Math.acos(Math.exp(-(By + height)/c))    // Eq 11
      sum += axialTension / Math.tan(Px/c + ω_P)              // Eqs 12, 20
    }
    return sum / 2 - radialTension
  }
  let lo = delta/2 + 0.01, hi = 100 - delta/2 - 0.01
  if (radial(lo) * radial(hi) > 0) return dParamWithUnits['tetherPointBxAvePercent'].value
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (radial(lo) * radial(mid) <= 0) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

// Removes the strips at `indices` from {strips, thicknesses, areas, strands}.
function removeStrips(out, indices) {
  for (const k of [...indices].sort((a, b) => b - a)) {
    for (const key of ['strips', 'thicknesses', 'areas', 'strands']) out[key].splice(k, 1)
  }
}

// Indexed line segments from strips of points ({strips, thicknesses, strands}: per strip, its points,
// per-point diameters (m) and its strand count).
function stripsToGeometry({strips, thicknesses, strands}) {
  const positions = []
  const pointThicknesses = []
  const pointStrands = []
  const indices = []
  let n = 0
  strips.forEach((strip, k) => {
    strip.forEach((point, i) => {
      positions.push(point.x, point.y, point.z)
      pointThicknesses.push(thicknesses[k][i])
      pointStrands.push(strands[k])
      if (i > 0) indices.push(n - 1, n)
      n++
    })
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('diameter', new BufferAttribute(new Float32Array(pointThicknesses), 1))
  geometry.setAttribute('strands', new BufferAttribute(new Float32Array(pointStrands), 1))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

class TetherGeometry extends BufferGeometry {

	// separateRoots (fast mode): leave each tether's root (the trunk below its first fork) out of the
	// geometry, and describe it in rootProfiles instead, so that each copy's root can be run down to the
	// ground under it (see src/ring/TetherRoots.js). seaWaterDensity (kg/m^3, 0 for none): below sea
	// level the roots hang in water, buoyed up (see rootProfiles).
	// pointBxAvePercent, axialTension (N per metre of ring): the design for one place on the ring, where
	// the forces on it differ from the nominal ones (see balancedPointBxAvePercent).
	constructor(planetSpec, crv, ctv, dParamWithUnits, specs, fastTetherRender, genKMLFile, kmlFile, genSpecs, planetCoordSys, tetheredRingRefCoordSys, {separateRoots = false, seaWaterDensity = 0, pointBxAvePercent, axialTension} = {}) {
		super();

    const tetherPoints = []
    const tetherThicknesses = []
    const tetherIndices = []  // These indices index points in tetherPoints, reusing them to save memory
    const tetherStrips = []   // This array will store other arrays that will each define a "strip" of points
    const tetherStripThicknesses = []   // This array will store other arrays that will each define a "strip" of points
    const tetherStripCrossSectionalAreas = []   // This array will store other arrays that will each define a "strip" of points
    const finalCatenaryTypes = [[], []]         // Shape of the catenary after the ring is raised to full height - used to "design" the thethers.
    const currentCatenaryTypes = [[], []]       // Shape of the catenery for the portion of the tethers that are off the ground when the ring is less than fully elevated   
    const verbose = false
    const radiusOfPlanet = planetSpec.ellipsoid.a

    // Tethered Ring Math
    // Inputs:
    // planetSpec.gravitationalParameter, 
    // dParamWithUnits['ringFinalAltitude'].value, dParamWithUnits['ringAmountRaisedFactor'].value, dParamWithUnits['massPerMeterOfRing'].value, dParamWithUnits['equivalentLatitude'].value, dParamWithUnits['tetherEngineeringFactor'].value, dParamWithUnits['numForkLevels'].value, dParamWithUnits['tetherPointBxAvePercent'].value, dParamWithUnits['tetherPointBxDeltaPercent'].value
    // tetherFiberDensity, tetherStress

    const final_r = radiusOfPlanet + dParamWithUnits['ringFinalAltitude'].value

    const totalMassPerMeterOfRings = dParamWithUnits['totalMassPerMeterOfRings'].value
    // Note: The following formula is an approximation that assumes a non-rotating and perfectly spherical planet. It will need to be improved later.
    const forceExertedByGravityOnRing = planetSpec.gravitationalParameter * totalMassPerMeterOfRings / (final_r**2)
    if (genSpecs) {
      specs['forceExertedByGravityOnRing'] = {value: forceExertedByGravityOnRing, units: "N/m"}
    }
    // The following three vectors are for a unit length section of the ring and are specified in a ring-centered cylindrical coordinates
    const fG = new tram.forceVector() // Vector representing the force of gravity
    const fT = new tram.forceVector() // Vector representing the tensile  force
    const fI = new tram.forceVector() // Vector representing the inertial force

    fG.ρ = -forceExertedByGravityOnRing * Math.cos(dParamWithUnits['equivalentLatitude'].value)
    fG.φ = 0
    fG.z = -forceExertedByGravityOnRing * Math.sin(dParamWithUnits['equivalentLatitude'].value)
    fT.z = axialTension ?? -fG.z     // Eq 6
    const bxAvePercent = pointBxAvePercent ?? dParamWithUnits['tetherPointBxAvePercent'].value

    // const factor = dParamWithUnits['tetherFiberTensileStrength'].prefixfactor
    const tetherStress = dParamWithUnits['tetherFiberTensileStrength'].value*1000000 / dParamWithUnits['tetherEngineeringFactor'].value
    const accelerationOfGravityAtSeaLevel = planetSpec.gravitationalParameter / ((radiusOfPlanet + dParamWithUnits['ringFinalAltitude'].value)**2)  // Accelleration of gravity at altitude halfway up to the ring is used as an engineering approximation (Eq 17)
    const accelerationOfGravityAtRing = planetSpec.gravitationalParameter / ((radiusOfPlanet + dParamWithUnits['ringFinalAltitude'].value)**2)  // Accelleration of gravity at altitude halfway up to the ring is used as an engineering approximation (Eq 17)
    const accelerationOfGravityApproximation = planetSpec.gravitationalParameter / ((radiusOfPlanet + dParamWithUnits['ringFinalAltitude'].value / 2)**2)  // Accelleration of gravity at altitude halfway up to the ring is used as an engineering approximation (Eq 17)
    const howMuchLessThingsWeighAtRing = accelerationOfGravityAtRing / accelerationOfGravityAtSeaLevel
    if (genSpecs) {
      //specs['accelerationOfGravityApproximation'] = {value: accelerationOfGravityApproximation, units: "m/s2"}
      specs['accelerationOfGravityAtRing'] = {value: accelerationOfGravityAtRing, units: "m/s2"}
      specs['howMuchLessThingsWeighAtRing'] = {value: howMuchLessThingsWeighAtRing, units: ""}
    }
    const c = tetherStress / dParamWithUnits['tetherFiberDensity'].value / accelerationOfGravityApproximation
    
    // Initially we will assume that PointB is at x=0 on the catenary. This is done just so that we can calculate a temporary "PointP.x", 
    // and then set PointB.x as a percentage of this temporarty PointP.x. 
    const tempPointP = new tram.cateneryVector()
    tempPointP.y = dParamWithUnits['ringFinalAltitude'].value
    tempPointP.x = c * Math.acos(Math.exp(-tempPointP.y/c))      // Eq 11
    tempPointP.s = c * Math.acosh(Math.exp(tempPointP.y/c))      // Eq 13b
    
    const tetherTypes = [[], []]
    const finalTetherLength = []
    const currentTetherLength = []
    const numTetherSegments = (2 ** (dParamWithUnits['numForkLevels'].value+1)) - 1       // Starting from anchor, after each fork the distance to the next fork (or attacment point) is halved
    const numTetherPoints = numTetherSegments + 1                // Because, for example, it takes 5 points to speify 4 segments
    const Nappt = [[], []]
    const F = [[], []]
    const Acs = [[], []]
    const L = []
    const V = []
    const M = []
    const I = []
    const tetherSpacing = 2 * crv.mainRingRadius * Math.PI / dParamWithUnits['numTethers'].value
    if (genSpecs) {
      specs['tetherSpacing'] = {value: tetherSpacing, units: "m"}
    }

    finalCatenaryTypes.forEach((catenaryType, j) => {
      const pointB = new tram.cateneryVector()
      const pointP = new tram.cateneryVector()
      const pointA = new tram.cateneryVector()
      const minusplus = [-1, 1]
      pointB.x = tempPointP.x * (bxAvePercent + minusplus[j] * dParamWithUnits['tetherPointBxDeltaPercent'].value/2)/100
      pointB.θ = pointB.x / c                              // Eq 12
      pointB.y = c * Math.log(1.0/Math.cos(pointB.x/c))    // Eq 10
      pointB.s = c * Math.acosh(Math.exp(pointB.y/c))      // Eq 13b
      pointP.y = pointB.y + dParamWithUnits['ringFinalAltitude'].value
      pointP.x = c * Math.acos(Math.exp(-pointP.y/c))      // Eq 11
      pointP.s = c * Math.acosh(Math.exp(pointP.y/c))      // Eq 13b
      pointP.θ = pointP.x / c                              // Eq 12
      const ω_P = -(Math.PI/2 - (dParamWithUnits['equivalentLatitude'].value))
      fT.ρ = fT.z / (Math.tan(pointP.θ+ω_P))               // Eq 20
      fI.ρ = -fG.ρ - fT.ρ                                  // Eq 21
      pointP.T = Math.sqrt(fT.ρ**2 + fT.z**2)
      pointA.T = pointP.T * Math.cos(pointP.θ)             // Eq 17, Note: pointA.T is also referred to as 'T0'
      pointB.T = pointA.T / Math.cos(pointB.θ)             // Eq 17, Note: pointA.T is also referred to as 'T0'
      finalTetherLength[j] = pointP.s - pointB.s

      if (genSpecs) {
        const CatenaryEndpoints = [pointB, pointP]
        const label = ['B', 'P']
        CatenaryEndpoints.forEach((point, k) => {
          // These are simplifed rough calculations. They will help to reveal errors in more precice calculations performed later.
          // There's a cosine effect that will increase stress on the tethers in proportion to their ω angle

          // Calcualte the number of attachment points for the tether
          Nappt[j][k] = 2**(k*dParamWithUnits['numForkLevels'].value)
          specs['numAttachmentPointsPerTether_'+label[k]+j] = {value: Nappt[j][k], units: ""}
          specs['tetherAngleAtAttachmentPoint_'+label[k]+j] = {value: point.θ, units: "radians"}
          specs['tetherTensileForcePerMeterOfRingAtAttachmentPoint_'+label[k]+j] = {value: point.T, units: "N"}
          F[j][k] = point.T * tetherSpacing / Nappt[j][k]
          specs['tetherTensileForceAtAttachmentPoint_'+label[k]+j] = {value: F[j][k], units: "N"}
          Acs[j][k] = F[j][k] / tetherStress
          specs['tetherCrossSectionalAreaAtAttachmentPoint_'+label[k]+j] = {value: Acs[j][k], units: "m2"}
          specs['tetherDiameter_'+label[k]+j] = {value: 2 * Math.sqrt(Acs[j][k] / 2 / Math.PI), units: "m"}  // because: d = 2*r = 2*sqrt(a/2/pi)
          specs['tetherForce_'+label[k]+j] = {value: Acs[j][k] * tetherStress, units: "N"}
        })
        specs['NASAsCrawlerTransporterMass'] = {value: 2721000, units: "kg"}
        L[j] = pointP.s - pointB.s       // Note: Does not account for length increase due to forks - assumes closely-spaced tethers
        specs['tetherLength'+j] = {value: L[j], units: "m"}
        I[j] = fI.ρ
      }
    })

    // At this point the final length of the tethers (measured along the catenary) is known, but the tethers current shape is still
    // a function of its state of deployment.
    // The next steps involve calculating the catenary for the current state of deployment, and then mapping the tether design onto that catenary. 

    const r = Math.sqrt(crv.yc**2 + crv.mainRingRadius**2)

    tempPointP.y = r - radiusOfPlanet
    tempPointP.x = c * Math.acos(Math.exp(-tempPointP.y/c))      // Eq 11
    tempPointP.s = c * Math.acosh(Math.exp(tempPointP.y/c))      // Eq 13b
    
    const pointB_s = []
    const catenaryAt = []   // per type: s -> CatenaryPolarVec3 (any s >= 0, also below the anchor)
    const underwaterAt = [] // per type: slope angle -> CatenaryPolarVec3, below sea level (seaWaterDensity > 0)
    const seaLevelPoints = []   // per type: pointB, which is at sea level
    const ω_P = -(Math.PI/2 - crv.currentEquivalentLatitude)   // negative rotation angle because the angle increases in clockwise direction
    
    currentCatenaryTypes.forEach((catenaryType, j) => {
      const pointB = new tram.cateneryVector()
      const pointP = new tram.cateneryVector()
      const minusplus = [-1, 1]
      pointB.x = tempPointP.x * (bxAvePercent + minusplus[j] * dParamWithUnits['tetherPointBxDeltaPercent'].value/2)/100
      pointB.y = c * Math.log(1.0/Math.cos(pointB.x/c))    // Eq 10
      pointB.s = c * Math.acosh(Math.exp(pointB.y/c))      // Eq 13b
      pointB_s[j] = pointB.s  // We'll need to use this later
      seaLevelPoints[j] = pointB
      pointP.y = pointB.y + crv.currentMainRingAltitude
      pointP.x = c * Math.acos(Math.exp(-pointP.y/c))      // Eq 11
      pointP.s = c * Math.acosh(Math.exp(pointP.y/c))      // Eq 13b
      pointP.θ = pointP.x / c                                  // Eq 12
      // These are the forces at the ring, that is, at PointP.
      fT.ρ = fT.z / (Math.tan(pointP.θ+ω_P))         // Eq 20
      fI.ρ = -fG.ρ - fT.ρ                           // Eq 21
      fI.z = 0
      fI.φ = 0
      fT.φ = 0
      fG.φ = 0

      currentTetherLength[j] = pointP.s - pointB.s
      
      ctv.gravityForceAtRing[j] = structuredClone(fG)
      ctv.tensileForceAtRing[j] = structuredClone(fT)
      ctv.inertialForceAtRing[j] = structuredClone(fI)
      // console.log(ctv.gravityForceAtRing[j])
      // console.log("ctv.tensileForceAtRing", j, ctv.tensileForceAtRing[j], fT)
      // console.log(ctv.inertialForceAtRing[j])

      const fTz = fT.z
      catenaryAt[j] = (s) => {
        // Compute a distance from the center of the planet and a angle from the ring's axis of symmetry
        const x = 2 * c * Math.atan(Math.exp(s/c)) - (c * Math.PI / 2)   // Eq 15
        const y = c * Math.log(Math.cosh(s/c))                           // Eq 16
        const r = radiusOfPlanet + (y - pointB.y)
        const ω_anchor = ω_P + (pointP.x-pointB.x) / radiusOfPlanet     // Left this unreduced to make it a bit easier to understand the logic
        const ω = ω_anchor - (x-pointB.x) / radiusOfPlanet
        const θ = x / c
        const tensileForcePerMeterRhoComponentAtX = fTz / Math.tan(θ + ω_P)
        const tensileForcePerMeterAtX = Math.sqrt(fTz**2 + tensileForcePerMeterRhoComponentAtX**2)
        const crossSectionalArea = tensileForcePerMeterAtX * tetherSpacing / tetherStress
        return new tram.CatenaryPolarVec3(r, ω, s, crossSectionalArea)
      }
      // Below sea level the tether is buoyed up by the water: its weight per volume is (density - sea
      // water density) g, so it hangs as a flatter catenary of constant stress (c is larger). The slope
      // is continuous at the surface, and the horizontal tension is the same (the water only pushes up),
      // so the area (tension / stress) goes as 1 / cos(slope).
      if (seaWaterDensity > 0) {
        const cWater = tetherStress / (dParamWithUnits['tetherFiberDensity'].value - seaWaterDensity) / (planetSpec.gravitationalParameter / radiusOfPlanet**2)
        const surface = catenaryAt[j](pointB.s)
        const θSurface = pointB.x / c
        const ω_anchor = ω_P + (pointP.x-pointB.x) / radiusOfPlanet
        underwaterAt[j] = (θ) => {
          const x = pointB.x - cWater * (θSurface - θ)
          const y = pointB.y - cWater * (Math.log(1/Math.cos(θSurface)) - Math.log(1/Math.cos(θ)))
          const r = radiusOfPlanet + (y - pointB.y)
          const ω = ω_anchor - (x-pointB.x) / radiusOfPlanet
          return new tram.CatenaryPolarVec3(r, ω, NaN, surface.crossSectionalArea * Math.cos(θSurface) / Math.cos(θ))
        }
        underwaterAt[j].θSurface = θSurface
        underwaterAt[j].c = cWater
      }
      for (let i = 0; i<=numTetherPoints-1; i++) {
        const sFraction = i / (numTetherPoints-1)
        const s = pointB.s + currentTetherLength[j] - finalTetherLength[j] * (1 - sFraction)
        catenaryType.push(catenaryAt[j](s))
      }
    })

    const numMainRings = dParamWithUnits['numMainRings'].value
    const mainRingSpacing = dParamWithUnits['mainRingSpacing'].value
    const whenToForkVertically = dParamWithUnits['whenToForkVertically'].value
    const numForkLevels = dParamWithUnits['numForkLevels'].value
    const numTethers = dParamWithUnits['numTethers'].value
    const tetherSpanOverlapFactor = dParamWithUnits['tetherSpanOverlapFactor'].value
    const tetherFiberDensity = dParamWithUnits['tetherFiberDensity'].value
    let tetherBranchesLength = [1]  // Using a one element array because we want the function to return a value
    let tetherVolume = [1]
    const tetherStripStrands = []
    const fullDetailStrips = {strips: tetherStrips, thicknesses: tetherStripThicknesses, areas: tetherStripCrossSectionalAreas, strands: tetherStripStrands, trunks: []}

    const stripGroupStarts = []   // Non-fast mode: first strip index of each tether (for precision-safe chunks)
    if (fastTetherRender) {
      // The 'j' index is used to stagger the tethers 
      // We are assuming here that the ring has a constant altitude, so we can create just two types of tethers and reuse them over and over again, all the way around the ring. 
      // This improves model performance, but it is not accurate for at least two reasons. 1) The earth is a obique spheroid. 2) Economics will no doubt favor a design that is
      // not perfectly circular nor at a constant atitude.
      const referencePoint = new Vector3().setFromSphericalCoords(radiusOfPlanet + crv.currentMainRingAltitude, -(Math.PI/2 - crv.currentEquivalentLatitude), 0)
      tetherTypes.forEach((tetherType, j) => {
        const jModNumTypes = j % currentCatenaryTypes.length
        const catenaryPoints = currentCatenaryTypes[jModNumTypes]
        const selectedPointB_s = pointB_s[jModNumTypes]
        const θ = j / dParamWithUnits['numTethers'].value * 2.0 * Math.PI
        makeTetherStrips(θ, referencePoint, catenaryPoints, selectedPointB_s, numTetherPoints, numMainRings, mainRingSpacing, whenToForkVertically, numForkLevels, numTethers, tetherSpanOverlapFactor, tetherFiberDensity, genSpecs, specs, tetherBranchesLength, tetherVolume, fullDetailStrips)
        if (genSpecs) {
          V[j] = tetherVolume[0]
          M[j] = tetherVolume[0] * tetherFiberDensity
  
          specs['tetherBranchesLength'+j] = {value: tetherBranchesLength[0], units: "m"}
          specs['tetherVolume_'+j] = {value: tetherVolume[0], units: "m^3"}
          specs['tetherMass_'+j] = {value: M[j], units: "kg"}
        }
      })
      if (separateRoots) removeStrips(fullDetailStrips, fullDetailStrips.trunks)
    }
    else {
      for (let j = 0; j<dParamWithUnits['numTethers'].value; j++) {
      //for (let j = dParamWithUnits['numTethers'].value*28/32; j<dParamWithUnits['numTethers'].value*29/32; j++) {
        const jModNumTypes = j % currentCatenaryTypes.length
        const catenaryPoints = currentCatenaryTypes[jModNumTypes]
        const selectedPointB_s = pointB_s[jModNumTypes]
        const θ = j / dParamWithUnits['numTethers'].value * 2.0 * Math.PI
        const referencePoint = new Vector3(0, 0, 0)
        stripGroupStarts.push({firstStrip: tetherStrips.length, θ})
        makeTetherStrips(θ, referencePoint, catenaryPoints, selectedPointB_s, numTetherPoints, numMainRings, mainRingSpacing, whenToForkVertically, numForkLevels, numTethers, tetherSpanOverlapFactor, tetherFiberDensity, genSpecs, specs, tetherBranchesLength, tetherVolume, fullDetailStrips)
        if (genSpecs && (j < tetherTypes.length)) {
          V[j] = tetherVolume[0]
          M[j] = tetherVolume[0] * tetherFiberDensity
  
          specs['tetherBranchesLength'+j] = {value: tetherBranchesLength[0], units: "m"}
          specs['tetherVolume_'+j] = {value: tetherVolume[0], units: "m^3"}
          specs['tetherMass_'+j] = {value: M[j], units: "kg"}
        }
      }
    }

    // out: {strips, thicknesses, areas, strands} arrays the strips are appended to.
    // mergeForks: the last mergeForks fork levels (counting back from the ring) are not split; the
    // branch continues along the average path of the branches it replaces, and records how many
    // strands it stands for. Used for distant views, where those branches are less than a pixel apart.
    // mergeVertical: the vertical fork to the numMainRings rings only forks sideways, heading for the
    // middle of the rings.
    function makeTetherStrips(θ, referencePoint, catenaryPoints, pointB_s, numTetherPoints, numMainRings, mainRingSpacing, whenToForkVertically, numForkLevels, numTethers, tetherSpanOverlapFactor, tetherFiberDensity, genSpecs, specs, tetherBranchesLength, tetherVolume, out, mergeForks = 0, mergeVertical = false) {
      const span = 2 * Math.PI / numTethers * tetherSpanOverlapFactor
      const last = numTetherPoints - 1
      const sample = t => {
        const x = Math.max(0, Math.min(last, t * last)), i = Math.min(last - 1, Math.floor(x)), f = x - i
        const a = catenaryPoints[i], b = catenaryPoints[i + 1]
        return { r: tram.lerp(a.r, b.r, f), omega: tram.lerp(a.ω, b.ω, f),
          s: tram.lerp(a.s, b.s, f), area: tram.lerp(a.crossSectionalArea, b.crossSectionalArea, f) }
      }
      const hasVertical = whenToForkVertically >= 1 && whenToForkVertically <= numForkLevels
      const ringCount = hasVertical ? numMainRings : 1
      const verticalRadius = catenaryPoints[numTetherPoints - 2 ** whenToForkVertically]?.r ?? catenaryPoints[last].r
      // Curves in spherical design coordinates. RingAssembly moves the complete catenary design
      // onto the ellipsoid along with the ring; keep that physical design and its stress law here.
      const curves = Array.from({ length: ringCount }, (_, k) => ({ getPointAt: u => {
        const offset = (k - (ringCount - 1) / 2) * mainRingSpacing
        const top = sample(1)
        return new Vector3(top.r + offset * Math.sin(crv.constructionEquivalentLatitude),
          top.omega + offset * Math.cos(crv.constructionEquivalentLatitude) / verticalRadius,
          θ + (u - 0.5) * span)
      } }))
      const tree = curveForkTree({ curves, levels: numForkLevels,
        curveLevel: ringEndForkLevel(numForkLevels, whenToForkVertically), mergeLevels: mergeForks, mergeCurves: mergeVertical })
      const branches = forkedTether({
        path: t => { const p = sample(t); return new Vector3(p.r, p.omega, θ) },
        end: { tree, forkAt: depth => (numTetherPoints - 2 ** (numForkLevels - depth)) / last },
        segments: last, includeCoordinates: true,
        project: p => new Vector3().setFromSphericalCoords(p.x, p.y, p.z).sub(referencePoint),
      })
      let spoolArea = catenaryPoints[0].crossSectionalArea
      for (let i = 1; i < catenaryPoints.length; i++) {
        const a = catenaryPoints[i - 1], b = catenaryPoints[i]
        if (a.s < pointB_s && pointB_s < b.s) spoolArea = tram.lerp(spoolArea, b.crossSectionalArea, (pointB_s - a.s) / (b.s - a.s))
      }
      tetherBranchesLength[0] = 0
      tetherVolume[0] = 0
      for (const branch of branches) {
        const points = [], areas = [], thicknesses = []
        const { parameters } = branch
        for (let i = 1; i < parameters.length; i++) {
          const a = sample(parameters[i - 1]), b = sample(parameters[i])
          if (b.s <= pointB_s) continue
          const f = a.s < pointB_s ? (pointB_s - a.s) / (b.s - a.s) : 0
          const coordinate = branch.coordinates[i - 1].clone().lerp(branch.coordinates[i], f)
          const p0 = new Vector3().setFromSphericalCoords(coordinate.x, coordinate.y, coordinate.z).sub(referencePoint), p1 = branch.points[i]
          const length = p0.distanceTo(p1), ds = b.s - Math.max(pointB_s, a.s)
          const cosine = length / ds
          // Preserve the existing constant-stress design's segment sizing and spool clipping.
          const area0 = spoolArea * branch.fraction * cosine, area1 = b.area * branch.fraction * cosine
          if (!points.length) { points.push(p0); areas.push(area0); thicknesses.push(2 * Math.sqrt(area0 / Math.PI)) }
          points.push(p1); areas.push(area1); thicknesses.push(2 * Math.sqrt(area1 / Math.PI))
          if (genSpecs) {
            tetherBranchesLength[0] += length
            tetherVolume[0] += (areas[areas.length - 2] + area1) / 2 * length
          }
        }
        if (!points.length) continue
        if (branch.isTrunk) out.trunks?.push(out.strips.length)
        out.strips.push(points); out.areas.push(areas); out.thicknesses.push(thicknesses); out.strands.push(branch.strands)
      }
    }

    // Lower-detail variants for distant views, in order of increasing simplification. First (when
    // there is a vertical fork) the fan to the individual main rings is merged, then the last 1, 2, ...
    // fork levels as well. forkFanWidths[v] is the width (m) of the fan of branches that variant v
    // merges away (forkFanWidths[0] = 0 is the full geometry), so a variant can be used once that
    // width is well under a pixel. Each merged strand carries a 'strands' count so the shader can give
    // it the combined opacity of the strands it replaces (which, that far away, would have been drawn
    // over the same pixels anyway).
    this.mergedForkGeometries = []
    this.forkFanWidths = [0]
    if (fastTetherRender && !genKMLFile) {
      const referencePoint = new Vector3().setFromSphericalCoords(radiusOfPlanet + crv.currentMainRingAltitude, -(Math.PI/2 - crv.currentEquivalentLatitude), 0)
      const tetherSpan = 2 * Math.PI / numTethers * tetherSpanOverlapFactor
      const hasVerticalFork = numMainRings > 1 && whenToForkVertically >= 1 && whenToForkVertically <= numForkLevels
      const verticalFan = hasVerticalFork ? (numMainRings - 1) * mainRingSpacing : 0
      const addVariant = (fanWidth, mergeForks) => {
        this.forkFanWidths.push(fanWidth)
        const out = {strips: [], thicknesses: [], areas: [], strands: [], trunks: []}
        tetherTypes.forEach((tetherType, j) => {
          const jModNumTypes = j % currentCatenaryTypes.length
          const θ = j / numTethers * 2.0 * Math.PI
          makeTetherStrips(θ, referencePoint, currentCatenaryTypes[jModNumTypes], pointB_s[jModNumTypes], numTetherPoints, numMainRings, mainRingSpacing, whenToForkVertically, numForkLevels, numTethers, tetherSpanOverlapFactor, tetherFiberDensity, false, specs, [0], [0], out, mergeForks, hasVerticalFork)
        })
        if (separateRoots) removeStrips(out, out.trunks)
        this.mergedForkGeometries.push(stripsToGeometry(out))
      }
      if (hasVerticalFork) addVariant(verticalFan, 0)
      let lateralFan = 0
      for (let k = 1; k <= numForkLevels; k++) {
        lateralFan += 2 * crv.mainRingRadius * tetherSpan / 2**(numForkLevels + 2 - k)
        addVariant(Math.hypot(lateralFan, verticalFan), k)
      }
    }

    // Roots (separateRoots): for each tether type, its trunk's catenary sampled from the first fork
    // down to the catenary's lowest point, below which a tether under tension cannot hang (in water,
    // when seaWaterDensity > 0, the buoyant catenary below sea level). points are relative to the
    // reference point, as the geometry's are; heights are above the equatorial-radius sphere (on which
    // sea level is r = a); areas are the trunk's cross-sections (m^2). null if the first fork is still
    // on the spool (the ring is being raised).
    this.rootProfiles = []
    if (separateRoots && fastTetherRender) {
      const referencePoint = new Vector3().setFromSphericalCoords(radiusOfPlanet + crv.currentMainRingAltitude, -(Math.PI/2 - crv.currentEquivalentLatitude), 0)
      tetherTypes.forEach((tetherType, j) => {
        const jModNumTypes = j % currentCatenaryTypes.length
        const θ = j / numTethers * 2.0 * Math.PI
        const forkS = currentCatenaryTypes[jModNumTypes][numTetherPoints / 2].s
        if (!(forkS > pointB_s[jModNumTypes])) {
          this.rootProfiles.push(null)
          return
        }
        const points = [], areas = [], heights = []
        const add = (p) => {
          points.push(new Vector3().setFromSphericalCoords(p.r, p.ω, θ).sub(referencePoint))
          areas.push(p.crossSectionalArea)
          heights.push(p.r - radiusOfPlanet)
        }
        // In air down to sea level (or, with no sea, to the lowest point).
        const underwater = underwaterAt[jModNumTypes]
        const lowestS = underwater ? seaLevelPoints[jModNumTypes].s : 0
        const count = Math.max(2, Math.ceil((forkS - lowestS) / ROOT_PROFILE_STEP) + 1)
        for (let k = 0; k < count; k++) add(catenaryAt[jModNumTypes](forkS - (forkS - lowestS) * k / (count - 1)))
        if (underwater) {
          // In water, by arc length s' = c ln(sec θ + tan θ) (θ = gd(s'/c)), down to the lowest point.
          const sSurface = underwater.c * Math.log(1/Math.cos(underwater.θSurface) + Math.tan(underwater.θSurface))
          const wetCount = Math.max(2, Math.ceil(sSurface / ROOT_PROFILE_STEP) + 1)
          for (let k = 1; k < wetCount; k++) {
            const s = sSurface * (1 - k / (wetCount - 1))
            add(underwater(2 * Math.atan(Math.exp(s / underwater.c)) - Math.PI / 2))
          }
        }
        this.rootProfiles.push({points, areas, heights})
      })
    }

    // Convert all of the tetherStrips into indexed lines
    let numIndices = 0
      
    const tetherPointStrands = []
    tetherStrips.forEach((strip, stripIndex) => {
      const tetherStripThickness = tetherStripThicknesses[stripIndex]

      strip.forEach((point, i) => {
        tetherPoints.push(point)
        tetherThicknesses.push(tetherStripThickness[i])
        tetherPointStrands.push(tetherStripStrands[stripIndex])
        if (i>0) {
          tetherIndices.push(numIndices-1)
          tetherIndices.push(numIndices)
        }
        numIndices++
      })
    })
    
    // Non-fast mode stores absolute (~6.4e6 m) coordinates, which jitter in float32. Also provide the
    // same tethers split into chunks whose vertices are relative to a nearby origin. Render them with
    //   tetherGeometry.localChunks.forEach(({origin, geometry}) => { const m = new LineSegments(geometry, material); m.position.copy(origin); parent.add(m) })
    // instead of one LineSegments using this (absolute) geometry.
    this.localChunks = []
    if (!fastTetherRender && stripGroupStarts.length > 0) {
      const numChunks = Math.min(stripGroupStarts.length, 256)
      const tethersPerChunk = Math.ceil(stripGroupStarts.length / numChunks)
      for (let c = 0; c * tethersPerChunk < stripGroupStarts.length; c++) {
        const firstGroup = c * tethersPerChunk
        const lastGroup = Math.min(stripGroupStarts.length, firstGroup + tethersPerChunk) - 1
        const firstStrip = stripGroupStarts[firstGroup].firstStrip
        const endStrip = (lastGroup + 1 < stripGroupStarts.length) ? stripGroupStarts[lastGroup + 1].firstStrip : tetherStrips.length
        const θMid = (stripGroupStarts[firstGroup].θ + stripGroupStarts[lastGroup].θ) / 2
        const origin = new Vector3().setFromSphericalCoords(radiusOfPlanet + crv.currentMainRingAltitude, -(Math.PI/2 - crv.currentEquivalentLatitude), θMid)
        const chunk = {strips: [], thicknesses: [], strands: []}
        for (let k = firstStrip; k < endStrip; k++) {
          chunk.strips.push(tetherStrips[k].map(point => point.clone().sub(origin)))
          chunk.thicknesses.push(tetherStripThicknesses[k])
          chunk.strands.push(tetherStripStrands[k])
        }
        if (chunk.strips.length === 0) continue
        this.localChunks.push({origin, geometry: stripsToGeometry(chunk)})
      }
    }

    // Add tether points to KML file
    let overflow = 0
    if (genKMLFile) {
      planetCoordSys.updateWorldMatrix(true)
      tetheredRingRefCoordSys.updateMatrixWorld(true)

      this.kmlFile  = ''
      tetherStrips.forEach(strip => {
        if (this.kmlFile.length<1000000) {   // Don't let the file get too big
          this.kmlFile += kmlutils.kmlTetherPlacemarkHeader
          strip.forEach((point) => {
            const xyzWorld = tetheredRingRefCoordSys.localToWorld(point.clone())
            const xyzPlanet = planetCoordSys.worldToLocal(xyzWorld.clone())
            const lla = tram.ecefToGeodetic(xyzPlanet.x, xyzPlanet.y, xyzPlanet.z, planetSpec.ellipsoid)
            //const coordString = '          ' + lla.lon + ',' + lla.lat + ',' + lla.alt + '\n'
            const coordString = '          ' + Math.round(lla.lon*10000000)/10000000 + ',' + Math.round(lla.lat*10000000)/10000000 + ',' + Math.round(Math.abs(lla.alt)*1000)/1000 + '\n'
            this.kmlFile += coordString
          })
          this.kmlFile += kmlutils.kmlPlacemarkFooter
        }
        else {
          overflow++
        }
      })
      if (overflow > 0) console.log('KML file too big by ' + overflow + ' strips')
    }
  
    this.userData['catenaryTypes'] = currentCatenaryTypes
    this.setFromPoints(tetherPoints)
    const numThicknessComponents = 1
    const thicknessAttribute = new BufferAttribute(new Float32Array(tetherThicknesses), numThicknessComponents)
    this.setAttribute('diameter', thicknessAttribute)   // m
    this.setAttribute('strands', new BufferAttribute(new Float32Array(tetherPointStrands), 1))
    this.setIndex(tetherIndices)
    // this.setAttribute( 'position', new THREE.Float32BufferAttribute( tetherPoints, 3 ) );
    // this.setAttribute( 'color', new THREE.Float32BufferAttribute( tetherColors, 3 ) );
    this.computeBoundingSphere()
    tetherPoints.splice(0, tetherPoints.length)   // Frees the memory used for these points
    tetherIndices.splice(0, tetherIndices.length)   // Frees the memory used for these points
    tetherStrips.splice(0, tetherStrips.length)   // Frees the memory used for these points
    tetherThicknesses.splice(0, tetherThicknesses.length)   // Frees the memory used for these points
    tetherStripThicknesses.splice(0, tetherStripThicknesses.length)   // Frees the memory used for these points
    tetherStripCrossSectionalAreas.splice(0, tetherStripCrossSectionalAreas.length)   // Frees the memory used for these points

    if (genSpecs) {
      let stationaryRingBillOfMaterials = []
      let movingRingBillOfMaterials = []

      specs['mainRingRadius'] = {value: crv.mainRingRadius, units: "m"}
      const mainRingCircumference = 2 * Math.PI * crv.mainRingRadius
      specs['mainRingCircumference'] = {value: mainRingCircumference, units: "m"}
      // A lot of these calculation are really more about the moving ring than the tethers. Probably should move them elsewhere
      const tetherFiberTotalMass = (M[0] + M[1]) / 2 * dParamWithUnits['numTethers'].value
      specs['tetherFiberTotalMass'] = {value: tetherFiberTotalMass, units: "kg"}
      const tetherFiberMassPerMeterOfRing = tetherFiberTotalMass / mainRingCircumference
      specs['tetherFiberMassPerMeterOfRing'] = {value: tetherFiberMassPerMeterOfRing, units: "kg"}
      const tetherEqCO2TotalMass = tetherFiberTotalMass * 44/12
      specs['tetherEqCO2TotalMass'] = {value: tetherEqCO2TotalMass, units: "kg"}
      const oneBillion = 1000000000
      const tetherFiberTotalCost = tetherFiberTotalMass * dParamWithUnits['tetherFiberCost'].value / oneBillion
      //console.log(tetherFiberTotalMass, tetherFiberTotalCost, tetherFiberTotalCost/tetherFiberTotalMass)
      specs['tetherFiberTotalCost'] = {value: tetherFiberTotalCost, units: "Billion USD"}
      //specs['tenileAverageForceDirection'] = {value: (Theta[0][1] + Theta[1][1])/2, units: "radians"}
      // Calculate the required inertial force
      const inertialForcePerMeter =  (I[0] + I[1]) / 2
      specs['inertialForcePerMeter'] = {value: inertialForcePerMeter, units: "N"}
      // F = mv2/r

      const movingRingsMassPortion = dParamWithUnits['movingRingsMassPortion'].value
      const movingRingsMassPerMeter = movingRingsMassPortion * totalMassPerMeterOfRings // Note this mass is shared by the number of rings 
      specs['movingRingsMassPerMeter'] = {value: movingRingsMassPerMeter, units: "kg"}
      const movingRingsAverageDensity = dParamWithUnits['movingRingsAverageDensity'].value
      const movingRingsVolumePerMeter = movingRingsMassPerMeter / movingRingsAverageDensity // Note this volume is shared by the number of rings 
      specs['movingRingsVolumePerMeter'] = {value: movingRingsVolumePerMeter, units: "m3"}
      const oneMeter = 1
      const numMainRings = dParamWithUnits['numMainRings'].value
      const movingRingsRadius = Math.sqrt(movingRingsVolumePerMeter / numMainRings / oneMeter / Math.PI)
      specs['movingRingsRadius'] = {value: movingRingsRadius, units: "m"}
      // We probably should have separate parameters for ringMaglevAirGap and the d value for air friction's' evacuated volume calculations
      const evacuatedVolumePerMeter = 2 * Math.PI * movingRingsRadius * dParamWithUnits['ringMaglevAirGap'].value
      specs['evacuatedVolumePerMeter'] = {value: evacuatedVolumePerMeter, units: "m3"}

      const movingRingsSpeed = Math.sqrt(inertialForcePerMeter * crv.mainRingRadius / movingRingsMassPerMeter)
      specs['movingRingsSpeed'] = {value: movingRingsSpeed, units: "m/s"}
      const movingRingsRotationalPeriod = mainRingCircumference / movingRingsSpeed
      specs['movingRingsRotationalPeriod'] = {value: movingRingsRotationalPeriod, units: "s"}
      const movingRingMinutesPerRotation = movingRingsRotationalPeriod / 60
      specs['movingRingMinutesPerRotation'] = {value: movingRingMinutesPerRotation, units: "minutes"}
      const movingRingsMassFlowRate = movingRingsMassPerMeter * movingRingsSpeed
      specs['movingRingsMassFlowRate'] = {value: movingRingsMassFlowRate, units: "kg/s"}
      const movingRingsTotalMass = movingRingsMassPerMeter * mainRingCircumference
      specs['movingRingsTotalMass'] = {value: movingRingsTotalMass, units: "kg"}
      const movingRingMaterialDensity = 3500 // kg/m3
      const movingRingsDiameterIfMadeIntoSphere = Math.pow(movingRingsTotalMass/movingRingMaterialDensity*3/4/Math.PI, 1/3) * 2
      specs['movingRingsDiameterIfMadeIntoSphere'] = {value: movingRingsDiameterIfMadeIntoSphere, units: "m"}
      const movingRingsTotalKineticEnergy = 0.5 * movingRingsTotalMass * movingRingsSpeed**2
      specs['movingRingsTotalKineticEnergy'] = {value: movingRingsTotalKineticEnergy, units: "J"}
      const movingRingsTotalKineticEnergyTWh = movingRingsTotalKineticEnergy / 3.6e+15
      //console.log(movingRingsTotalKineticEnergy, movingRingsTotalKineticEnergyTWh)
      specs['movingRingsTotalKineticEnergyTWh'] = {value: movingRingsTotalKineticEnergyTWh, units: "TWh"}
      const movingRingsTotalKineticEnergyEquivalentAntimatter = movingRingsTotalKineticEnergy / (180 * 1000000 * 1e9) // 180 MJ/microgram converted to J/kg
      specs['movingRingsTotalKineticEnergyEquivalentAntimatter'] = {value: movingRingsTotalKineticEnergyEquivalentAntimatter, units: "kg"}
      const movingRingsTotalKineticEnergyEquivalentHuricaneHours = movingRingsTotalKineticEnergy / (5.2E19 / 24) // https://science.howstuffworks.com/environmental/energy/energy-hurricane-volcano-earthquake1.htm#:~:text=If%20we%20crunch%20the%20numbers,generating%20capacity%20on%20the%20planet!
      specs['movingRingsTotalKineticEnergyEquivalentHuricaneHours'] = {value: movingRingsTotalKineticEnergyEquivalentHuricaneHours, units: "HuricaneHours"}
      const movingRingsKineticEnergyPerMeterOfRing = movingRingsTotalKineticEnergy / mainRingCircumference
      specs['movingRingsKineticEnergyPerMeterOfRing'] = {value: movingRingsKineticEnergyPerMeterOfRing, units: "J"}
      const wholesaleCostOfElectricity = dParamWithUnits['wholesaleCostOfElectricity'].value
      const movingRingsTotalKineticEnergyCost = movingRingsTotalKineticEnergy * wholesaleCostOfElectricity / oneBillion
      specs['movingRingsTotalKineticEnergyCost'] = {value: movingRingsTotalKineticEnergyCost, units: "Billion USD"}
      const movingRingsKineticEnergyCostPerMeterOfRing = movingRingsTotalKineticEnergyCost * oneBillion / mainRingCircumference
      specs['movingRingsKineticEnergyCostPerMeterOfRing'] = {value: movingRingsKineticEnergyCostPerMeterOfRing, units: "USD"}

      // Consider the case of an emergency shutdown of one ring where that ring's energy is transferred to the other rings. 
      const energyTransferEfficiency = 0.9
      const energyLostDuringTransfer = movingRingsTotalKineticEnergy/numMainRings*(1-energyTransferEfficiency)
      const energyRemainingAfterTransfer = movingRingsTotalKineticEnergy - energyLostDuringTransfer
      const speedOfOtherRingsAfterOneRingToOthersEnergyTransfer = Math.sqrt(energyRemainingAfterTransfer/0.5/(movingRingsTotalMass*(numMainRings-1)/numMainRings))
      specs['speedOfOtherRingsAfterOneRingToOthersEnergyTransfer'] = {value: speedOfOtherRingsAfterOneRingToOthersEnergyTransfer, units: "m/s"}
      const powerTransferTime = 24*3600 // seconds (one day)
      const powerDissipatedDuringOneRingToOthersEnergyTransferPerMeterOfRing = energyLostDuringTransfer / powerTransferTime / mainRingCircumference
      specs['powerDissipatedDuringOneRingToOthersEnergyTransferPerMeterOfRing'] = {value: powerDissipatedDuringOneRingToOthersEnergyTransferPerMeterOfRing, units: "W"}

      // Power to accellerate the moving ring
      const movingRingLinearMotorEfficiency = dParamWithUnits['movingRingLinearMotorEfficiency'].value
      const solarPanelReferenceTemperature = dParamWithUnits['solarPanelReferenceTemperature'].value
      const solarPanelAverageTemperature = dParamWithUnits['solarPanelAverageTemperature'].value  // ToDo: We need to compute this based on the ring's Altitude
      const solarPanelTemperatureEfficiencyFactor = dParamWithUnits['solarPanelTemperatureEfficiencyFactor'].value
      const solarPanelEfficiencyAtReferenceTemperature = dParamWithUnits['solarPanelEfficiencyAtReferenceTemperature'].value
      const solarPanelEfficiency = solarPanelEfficiencyAtReferenceTemperature * (1 - solarPanelTemperatureEfficiencyFactor * (solarPanelAverageTemperature - solarPanelReferenceTemperature))
      //console.log('solarPanelEfficiency', solarPanelEfficiency)
      const solarPanelMassPerMeterSquared = dParamWithUnits['solarPanelMassPerMeterSquared'].value
      const solarPanelCostPerWatt = dParamWithUnits['solarPanelCostPerWatt'].value
      const solarPanelMountMassPerMeterSquared = dParamWithUnits['solarPanelMountMassPerMeterSquared'].value
      const solarPanelPeakSolarPowerPerMeterSquared = dParamWithUnits['solarPanelPeakSolarPowerPerMeterSquared'].value
      const solarPowerAvailibilityFactor = dParamWithUnits['solarPowerAvailibilityFactor'].value
      const solarPanelWidth = dParamWithUnits['solarPanelWidth'].value
      const solarPanelsTotalSurfaceArea = solarPanelWidth * mainRingCircumference
      const solarPanelsTotalMass = solarPanelsTotalSurfaceArea * (solarPanelMassPerMeterSquared * solarPanelMountMassPerMeterSquared)
      specs['solarPanelTotalMass'] = {value: solarPanelsTotalMass, units: "kg"}
      const solarPanelsTotalPowerOutput = solarPanelsTotalSurfaceArea * solarPanelPeakSolarPowerPerMeterSquared * solarPanelEfficiency * solarPowerAvailibilityFactor
      specs['solarPanelsTotalPowerOutput'] = {value: solarPanelsTotalPowerOutput, units: "W"}
      const solarPanelsTotalPowerOutputPerMeterOfRing = solarPanelsTotalPowerOutput / mainRingCircumference
      specs['solarPanelsTotalPowerOutputPerMeterOfRing'] = {value: solarPanelsTotalPowerOutputPerMeterOfRing, units: "W"}
      const solarPanelPowerTransmissionLossFactor = 0.99 // 1% loss
      const windTurbinesTotalPowerOutput = 0  // ToDo
      const windTurbinePowerTransmissionLossFactor = 0.9 // ToDo: This represents the portion of wind turbine genrated power received at the ring after transmission line and transformer losses are acconted for
      const totalPowerToLinearMotors = solarPanelsTotalPowerOutput * solarPanelPowerTransmissionLossFactor + windTurbinesTotalPowerOutput * windTurbinePowerTransmissionLossFactor
      specs['totalPowerToLinearMotors'] = {value: totalPowerToLinearMotors, units: "W"}
      const timeToAccellerateMovingRings = movingRingsTotalKineticEnergy / (totalPowerToLinearMotors * movingRingLinearMotorEfficiency)
      specs['timeToAccellerateMovingRings'] = {value: timeToAccellerateMovingRings, units: "s"}
      const timeToAccellerateMovingRingsDays = timeToAccellerateMovingRings / (3600*24)
      // This is misleading because the ring will be sped up using terrestrial power soures while it's under the surface of the ocean, and then allowed to float upwards.
      // We only need to add power to increase it's altitude and speed while it's above the surface of the ocean, and to overcome losses.
      specs['timeToAccellerateMovingRingsDays'] = {value: timeToAccellerateMovingRingsDays, units: "days"}
      //console.log('timeToAccellerateMovingRingsDays', timeToAccellerateMovingRingsDays)
      const timeToAccellerateMovingRingsYears = timeToAccellerateMovingRingsDays / 365
      specs['timeToAccellerateMovingRingsYears'] = {value: timeToAccellerateMovingRingsYears, units: "years"}
      //console.log('timeToAccellerateMovingRingsYears', timeToAccellerateMovingRingsYears)

      const solarPanelMassPerMeterOfRing = solarPanelsTotalMass / mainRingCircumference
      specs['solarPanelMassPerMeterOfRing'] = {value: solarPanelMassPerMeterOfRing, units: "kg/m"}
      const ratedWattsPerKilogram = solarPanelEfficiencyAtReferenceTemperature * solarPanelPeakSolarPowerPerMeterSquared * solarPanelMassPerMeterSquared
      specs['ratedWattsPerKilogram'] = {value: ratedWattsPerKilogram, units: "W/kg"}
      const solarPanelsCostPerKg = solarPanelCostPerWatt / ratedWattsPerKilogram
      specs['solarPanelsCostPerKg'] = {value: solarPanelsCostPerKg, units: "USD/kg"}

      // Calculate the force of gravity acting on the moving ring...
      const fM = new tram.forceVector() // Vector representing the steady state magnetic levitation force aplied to the moving ring
      fM.z = fG.z * movingRingsMassPortion  // Note: fI.z is zero
      fM.ρ = fG.ρ * movingRingsMassPortion + fI.ρ
      fM.φ = 0   // No poloidal accellerations during steady state operation
      specs['magneticForceZComponent'] = {value: fM.z, units: "N"}
      specs['magneticForceRhoComponent'] = {value: fM.ρ, units: "N"}

      const magneticForcePerMeter = Math.sqrt(fM.z**2 + fM.ρ**2)
      specs['magneticForcePerMeter'] = {value: magneticForcePerMeter, units: "N"}

      // Check...
      // const fM2 = new tram.forceVector() // Vector representing the steady state magnetic levitation force aplied to the moving ring
      // fM2.z = fG.z * (1-movingRingsMassPortion) + fT.z
      // fM2.ρ = fG.ρ * (1-movingRingsMassPortion) + fT.ρ
      // const magneticForcePerMeter2 = Math.sqrt(fM2.z**2 + fM2.ρ**2)
      // if (verbose) console.log(magneticForcePerMeter)
      // if (verbose) console.log(magneticForcePerMeter2)

      // Calculate the current needed to generate the required magnetic forces, assuming here that we do not use permenant magnets for this
      const u_0 = dParamWithUnits['permeabilityOfFreeSpace'].value
      const u_r = dParamWithUnits['relativePermeabilityOfCore'].value
      const l_Fe = dParamWithUnits['ringMaglevFieldLoopLength'].value   // This is the length of the part of the portion of the magnetic field that travels through the core material in meters
      const s = dParamWithUnits['ringMaglevAirGap'].value
      const coreLength = dParamWithUnits['ringMaglevCoreCrossSectionLength'].value
      const coreWidth = dParamWithUnits['ringMaglevCoreCrossSectionWidth'].value
      const A = coreLength * coreWidth
      const n = dParamWithUnits['ringMaglevCoilsNumLoops'].value
      const magneticForcePerCore = magneticForcePerMeter * coreLength
      const alpha = 0
      // magneticForcePerCore = u_0 * (n*i / (l_Fe/u_r + 2*s))**2 * A * cos(alpha)
      // Rearrange to calculate the current...
      const currentPerElectromagnet = (l_Fe/u_r + 2*s) / n * Math.sqrt(magneticForcePerCore / (u_0 * A * Math.cos(alpha)))
      const currentPerMeterOfRing = currentPerElectromagnet / coreLength
      specs['currentPerMeterOfRing'] = {value: currentPerMeterOfRing, units: "A"}

      // Field strength within the air gap
      const airgapAreaPerMeter = coreWidth * 2
      const magneticFieldStrengthInAirgap = Math.sqrt(magneticForcePerMeter * u_0 / airgapAreaPerMeter)
      //const magneticFieldStrengthInAirgap = u_0 * (n * currentPerElectromagnet / (l_Fe/u_r + 2*s)) // (Some code that co-pilot suggested)
      specs['magneticFieldStrengthInAirgap'] = {value: magneticFieldStrengthInAirgap, units: "T"}

      // Calculate the current needed to generate the magnetic field
      const wireRadius = dParamWithUnits['wireRadius'].value
      const wireLength = n * (2 * (coreLength+2*wireRadius) + 2 * (coreWidth+2*wireRadius))
      let resistivityOfCoilConductor = dParamWithUnits['coilConductorMaterialResistivity'].value
      let densityOfCoilConductor = dParamWithUnits['coilConductorMaterialDensity'].value
      let costOfConductor = dParamWithUnits['coilConductorMaterialCost'].value
      const wireCrossSectionalArea = Math.PI * wireRadius**2
      const coilResistance = resistivityOfCoilConductor * wireLength / wireCrossSectionalArea
      specs['coilResistance'] = {value: coilResistance, units: "Ohms"}
      const coilPower = currentPerElectromagnet**2 * coilResistance
      specs['coilPower'] = {value: coilPower, units: "Watts"}
      const coilPowerPerMeterOfRing = coilPower / coreLength
      specs['coilPowerPerMeterOfRing'] = {value: coilPowerPerMeterOfRing, units: "Watts"}
      const totalCoilPower = coilPowerPerMeterOfRing * 2 * Math.PI * crv.mainRingRadius
      specs['totalCoilPower'] = {value: totalCoilPower, units: "Watts"}
      const totalCoilPowerPerYear = totalCoilPower * 365 * 24 * 3600
      specs['totalCoilPowerPerYear'] = {value: totalCoilPowerPerYear, units: "Joules"}
      const totalCoilPowerCostPerYear = totalCoilPowerPerYear * wholesaleCostOfElectricity / oneBillion
      specs['totalCoilPowerCostPerYear'] = {value: totalCoilPowerCostPerYear, units: "Billion USD"}
      const coilVolume = wireLength * Math.PI * wireRadius**2
      const coilMass = coilVolume * densityOfCoilConductor
      const coilMassPerMeterOfRing = coilMass / coreLength
      specs['coilMassPerMeterOfRing'] = {value: coilMassPerMeterOfRing, units: "kg"}
      const totalCoilMaterialCost = coilMassPerMeterOfRing * 2 * Math.PI * crv.mainRingRadius * costOfConductor / oneBillion
      specs['totalCoilMaterialCost'] = {value: totalCoilMaterialCost, units: "Billion USD"}

      // Calculate the mass of the core
      const portionOfCoreOnStationaryRing = dParamWithUnits['portionOfCoreOnStationaryRing'].value
      const coreLoopAverageRadius = l_Fe / Math.PI / 2
      const coreLoopInnerRadius = coreLoopAverageRadius - coreWidth/2
      const coreLoopOuterRadius = coreLoopAverageRadius + coreWidth/2
      const coreVolumePerMeter = Math.PI * (coreLoopOuterRadius**2 - coreLoopInnerRadius**2)
      const coreMaterialDensityIron = dParamWithUnits['coreMaterialDensityIron'].value
      const ringMaglevCoreMassPerMeter = coreVolumePerMeter * coreMaterialDensityIron
      specs['ringMaglevCoreMassPerMeter'] = {value: ringMaglevCoreMassPerMeter, units: "kg"}
      const totalCoreMaterialCost = ringMaglevCoreMassPerMeter * 2 * Math.PI * crv.mainRingRadius * dParamWithUnits['coreMaterialCostIron'].value / oneBillion
      specs['totalCoreMaterialCost'] = {value: totalCoreMaterialCost, units: "Billion USD"}
      stationaryRingBillOfMaterials.push({name: 'primaryMagnetCores', massPerMeter: ringMaglevCoreMassPerMeter * portionOfCoreOnStationaryRing, units: 'kg', costPerkg: dParamWithUnits['coreMaterialCostIron'].value})
      stationaryRingBillOfMaterials.push({name: 'secondaryMagnetCores', massPerMeter: ringMaglevCoreMassPerMeter * portionOfCoreOnStationaryRing, units: 'kg', costPerkg: dParamWithUnits['coreMaterialCostIron'].value})
      stationaryRingBillOfMaterials.push({name: 'primaryMagnetCoils', massPerMeter: coilMassPerMeterOfRing, units: 'kg', costPerkg: costOfConductor})
      stationaryRingBillOfMaterials.push({name: 'secondaryMagnetCoils', massPerMeter: coilMassPerMeterOfRing, units: 'kg', costPerkg: costOfConductor})
      stationaryRingBillOfMaterials.push({name: 'tubeWalls', massPerMeter: 1, units: 'kg', costPerkg: .50})
      stationaryRingBillOfMaterials.push({name: 'tubeAirfoil', massPerMeter: 1, units: 'kg', costPerkg: .50})
      stationaryRingBillOfMaterials.push({name: 'electronics', massPerMeter: 1, units: 'kg', costPerkg: 10})
      stationaryRingBillOfMaterials.push({name: 'thermalManagement', massPerMeter: 1, units: 'kg', costPerkg: 1})
      stationaryRingBillOfMaterials.push({name: 'vacuumPumps', massPerMeter: 1, units: 'kg', costPerkg: 1})
      stationaryRingBillOfMaterials.push({name: 'mechanicalIsolation', massPerMeter: 1, units: 'kg', costPerkg: 1})
      stationaryRingBillOfMaterials.push({name: 'aeronaticStabilizers', massPerMeter: 1, units: 'kg', costPerkg: 10})
      stationaryRingBillOfMaterials.push({name: 'solarPanels', massPerMeter: solarPanelMassPerMeterOfRing, units: 'kg', costPerkg: solarPanelsCostPerKg})
      
      // Operating Costs - Air friction
      const massOfGasMolucule = 4.65e-26 // kg for N2 
      const boltzmannConstant = 1.38e-23 // J/˚K
      const absoluteTemperatureInsideStationaryRing = 273.3 // ˚K
      const wallToWallDistance = 0.001
      const rootMeanSquareSpeedOfGasMolecule = Math.sqrt(3 * boltzmannConstant * absoluteTemperatureInsideStationaryRing / massOfGasMolucule)
      const wallToWallSpeedOfGasMolecule = rootMeanSquareSpeedOfGasMolecule / 3
      specs['rootMeanSquareSpeedOfGasMolecule'] = {value: rootMeanSquareSpeedOfGasMolecule, units: "m/s"}

      const roundTripTimeOfGasMolecule = 2 * wallToWallDistance / wallToWallSpeedOfGasMolecule
      specs['roundTripTimeOfGasMolecule'] = {value: roundTripTimeOfGasMolecule, units: "s"}
      const kineticEnergyTransferredToGasMolecule = 1/2 * massOfGasMolucule * movingRingsSpeed**2
      specs['kineticEnergyTransferredToGasMolecule'] = {value: kineticEnergyTransferredToGasMolecule, units: "Joules"}
      const PowerLossPerMolecule = kineticEnergyTransferredToGasMolecule / roundTripTimeOfGasMolecule
      specs['PowerLossPerMolecule'] = {value: PowerLossPerMolecule, units: "Watts"}
      // Note: Confusing, but PerMeterOfRing" refers to all 'numMainRings' rings as opposed to an individual ring
      const volumeOfVacuumPerMeterOfRing = Math.PI * ((movingRingsRadius+wallToWallDistance)**2 - movingRingsRadius**2) * oneMeter * numMainRings
      specs['volumeOfVacuumPerMeterOfRing'] = {value: volumeOfVacuumPerMeterOfRing, units: "m^3/m"}
      const numMoleculesInVacuumPerUnitOfPressure = volumeOfVacuumPerMeterOfRing / boltzmannConstant / absoluteTemperatureInsideStationaryRing 
      specs['numMoleculesInVacuumPerUnitOfPressure'] = {value: numMoleculesInVacuumPerUnitOfPressure, units: "molecules/m/Pa"}
      const powerLossPerMeterOfRingPerUnitOfPressure = PowerLossPerMolecule * numMoleculesInVacuumPerUnitOfPressure
      specs['powerLossPerMeterOfRingPerUnitOfPressure'] = {value: powerLossPerMeterOfRingPerUnitOfPressure, units: "Watts/m/Pa"}
      const vaccumeLevelForLIGOInTorr = 1e-9 // same as 10**-9
      const vaccumeLevelForLIGOInPa = vaccumeLevelForLIGOInTorr * 133.322
      const powerLossPerMeterOfRingAtLIGOVacuumLevel = powerLossPerMeterOfRingPerUnitOfPressure * vaccumeLevelForLIGOInPa
      specs['powerLossPerMeterOfRingAtLIGOVacuumLevel'] = {value: powerLossPerMeterOfRingAtLIGOVacuumLevel, units: "Watts/m"}

      movingRingBillOfMaterials.push({name: 'primaryMagnetCores', massPerMeter: ringMaglevCoreMassPerMeter * (1 - portionOfCoreOnStationaryRing), units: 'kg', costPerkg: dParamWithUnits['coreMaterialCostIron'].value})
      // ToDo - Assuming here that secondary magnet cores total same mass as primary but need more accurate calculation...
      movingRingBillOfMaterials.push({name: 'secondaryMagnetCore', massPerMeter: ringMaglevCoreMassPerMeter * (1 - portionOfCoreOnStationaryRing), units: 'kg', costPerkg: dParamWithUnits['coreMaterialCostIron'].value})
      movingRingBillOfMaterials.push({name: 'primaryMagnetPermanentMagnets', massPerMeter: 1, units: 'kg', costPerkg: 10})  // TBD
      let movingRingComponentsMass = 0
      movingRingBillOfMaterials.forEach(material => {
        movingRingComponentsMass += material['massPerMeter']
      })
      let remainingMass = movingRingsMassPerMeter - movingRingComponentsMass
      const bulkMaterialCost = dParamWithUnits['bulkMaterialCost'].value
      movingRingBillOfMaterials.push({name: 'bulkMaterial', massPerMeter: remainingMass, units: 'kg', costPerkg: bulkMaterialCost})
      // ToDo - Should add a check here to make sure that the remaining mass is not too small, or less than zero

      let stationaryRingsMassPerMeter = 0
      let stationaryRingsCostPerMeter = 0
      stationaryRingBillOfMaterials.forEach(material => {
        stationaryRingsMassPerMeter += material['massPerMeter']
        material['costPerMeter'] = material['massPerMeter'] * material['costPerkg']
        stationaryRingsCostPerMeter += material['costPerMeter']
      })
      specs['stationaryRingsMassPerMeter'] = {value: stationaryRingsMassPerMeter, units: "kg"}
      specs['stationaryRingsCostPerMeter'] = {value: stationaryRingsCostPerMeter, units: "USD"}
      const stationaryRingsTotalMass = stationaryRingsMassPerMeter * mainRingCircumference
      specs['stationaryRingsTotalMass'] = {value: stationaryRingsTotalMass, units: "kg"}
      const stationaryRingsMassPortion = stationaryRingsMassPerMeter / totalMassPerMeterOfRings
      specs['stationaryRingsMassPortion'] = {value: stationaryRingsMassPortion, units: ""}

      let movingRingsMassPerMeter2 = 0
      let movingRingsCostPerMeter2 = 0
      movingRingBillOfMaterials.forEach(material => {
        movingRingsMassPerMeter2 += material['massPerMeter']
        material['costPerMeter'] = material['massPerMeter'] * material['costPerkg']
        movingRingsCostPerMeter2 += material['costPerMeter']
      })
      specs['movingRingsMassPerMeter2'] = {value: movingRingsMassPerMeter2, units: "kg"}
      specs['movingRingsCostPerMeter2'] = {value: movingRingsCostPerMeter2, units: "USD"}
      const movingRingsTotalMass2 = movingRingsMassPerMeter2 * mainRingCircumference
      specs['movingRingsTotalMass2'] = {value: movingRingsTotalMass2, units: "kg"}
      
      const tetheredRingMassPerMeterOfRingUnloaded = stationaryRingsMassPerMeter + movingRingsMassPerMeter2 + tetherFiberMassPerMeterOfRing
      specs['tetheredRingMassPerMeterOfRingUnloaded'] = {value: tetheredRingMassPerMeterOfRingUnloaded, units: 'kg'}
      if (verbose) console.log('stationaryRingsMassPerMeter', stationaryRingsMassPerMeter)
      if (verbose) console.log('movingRingsMassPerMeter2', movingRingsMassPerMeter2)
      if (verbose) console.log('tetherFiberMassPerMeterOfRing', tetherFiberMassPerMeterOfRing)
      if (verbose) console.log('tetheredRingMassPerMeterOfRingUnloaded', tetheredRingMassPerMeterOfRingUnloaded)
      const tetheredRingTotalMassUnloaded = tetheredRingMassPerMeterOfRingUnloaded * mainRingCircumference
      specs['tetheredRingTotalMassUnloaded'] = {value: tetheredRingTotalMassUnloaded, units: 'kg'}
      if (verbose) console.log('tetheredRingTotalMassUnloaded', tetheredRingTotalMassUnloaded)
      //if (verbose) console.log('currentPerMeterOfRing', currentPerMeterOfRing)

      const loadMassPerMeter = totalMassPerMeterOfRings - movingRingsMassPerMeter2 - stationaryRingsMassPerMeter
      specs['loadMassPerMeter'] = {value: loadMassPerMeter, units: "kg"}
      if (verbose) console.log('loadMassPerMeter', loadMassPerMeter)
      const totalLoadMass = loadMassPerMeter * mainRingCircumference
      specs['totalLoadMass'] = {value: totalLoadMass, units: "kg"}
      const loadMassPortion = loadMassPerMeter / totalMassPerMeterOfRings  // Not including the tethers
      specs['loadMassPortion'] = {value: loadMassPortion, units: ""}
      if (verbose) console.log('loadMassPortion', loadMassPortion)

      let sumOfAllCapitalCosts = 0
      sumOfAllCapitalCosts += tetherFiberTotalCost
      sumOfAllCapitalCosts += movingRingsTotalKineticEnergyCost
      sumOfAllCapitalCosts += totalCoilMaterialCost
      sumOfAllCapitalCosts += totalCoreMaterialCost
      // Need to estimate and add the cost of the tubes

      specs['sumOfAllCapitalCosts'] = {value: sumOfAllCapitalCosts, units: "Billion USD"}
      const capitalCostPerMeter = sumOfAllCapitalCosts / mainRingCircumference * oneBillion
      specs['capitalCostPerMeter'] = {value: capitalCostPerMeter, units: "USD"}
      const capitalCostPerKgSupported = capitalCostPerMeter / Math.max(0.00001, loadMassPerMeter)
      specs['capitalCostPerKgSupported'] = {value: capitalCostPerKgSupported, units: "USD/kg"}
      if (verbose) console.log('capitalCostPerKgSupported', capitalCostPerKgSupported)

      const energyStorageCost = sumOfAllCapitalCosts*1000000000 / movingRingsTotalKineticEnergy
      specs['energyStorageCost'] = {value: energyStorageCost, units: "USD/J"}
      const energyStorageCostPerKWh = energyStorageCost * 3600000
      specs['energyStorageCostPerKWh'] = {value: energyStorageCostPerKWh, units: "USD/KWh"}

      if (verbose) console.log('Stationary Ring BOM', stationaryRingBillOfMaterials)
      if (verbose) console.log('Moving Ring BOM', movingRingBillOfMaterials)

      // const transitSystemMassPerMeter = dParamWithUnits['transitSystemMassPerMeter'].value
      // const transitSystemCostPerMeter = transitSystemMassPerMeter * capitalCostPerKgSupported + dParamWithUnits['transitSystemMaterialsCostPerMeter'].value
      // specs['transitSystemCostPerMeter'] = {value: transitSystemCostPerMeter, units: "USD/m"}

      const maglevComponentMassOverForceRatio = (movingRingComponentsMass + stationaryRingsMassPerMeter) / magneticForcePerMeter
      specs['maglevComponentMassOverForceRatio'] = {value: maglevComponentMassOverForceRatio, units: "kg/N"}
      //console.log('maglevComponentMassOverForceRatio', maglevComponentMassOverForceRatio)

      // Solar Panel Station Keeping Costs
      const a = dParamWithUnits['ringFinalAltitude'].value
      const airDensityAtAltitude = tram.airDensityAtAltitude(a)
      specs['airDensityAtAltitude'] = {value: airDensityAtAltitude, units: "kg/m3"}
      //console.log('airDensityAtAltitude', airDensityAtAltitude)
      const Cd = 1.28 // Coefficient of drag for a flat plate.
      const windSpeed = 28 // m/s
      const area = 1 // m2
      const forceAppliedByWind = 0.5 * Cd * airDensityAtAltitude * windSpeed**2 * area 
      specs['forceAppliedByWind'] = {value: forceAppliedByWind, units: "N"}
      //console.log('forceAppliedByWind', forceAppliedByWind)
      const propulsivePowerRequired = 0.5 * Cd * airDensityAtAltitude * windSpeed**3 * area   // This is the power it takes to propel the plate through an airstream. 
      specs['propulsivePowerRequired'] = {value: propulsivePowerRequired, units: "W"}
      //console.log('propulsivePowerRequired', propulsivePowerRequired)
    }

  }
}

export {TetherGeometry}
