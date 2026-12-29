import {suspensionBranches} from './suspensionTethers.js'

// Use the full physical fork tree, not a display LOD or exaggerated cable radius.
export function suspensionCableEstimate({plan,tubeCurve,tubeRadius,params}) {
  const area=Math.PI*params.launcherSuspensionTetherRadius.value**2
  let volume=0,length=0,supportedLength=0
  for(const {station,ringPosition} of plan.supported) {
    supportedLength+=(station.end-station.start)/2 // two overlapping support fans
    const {branches}=suspensionBranches({tubeCurve,ringCurves:plan.ringCurves,
      ringLength:plan.ringLength,ringPosition,station,tubeRadius,mergeLevels:0,
      whenToForkVertically:params.whenToForkVertically.value})
    for(const branch of branches)for(let i=1;i<branch.points.length;i++) {
      const segment=branch.points[i].distanceTo(branch.points[i-1])
      length+=segment*branch.strands
      volume+=segment*area*branch.fraction*branch.strands
    }
  }
  const mass=volume*params.tetherFiberDensityCarbonFiber.value
  return {length,volume,mass,cost:mass*params.tetherFiberCostCarbonFiber.value,
    supportedFraction:Math.max(0,Math.min(1,supportedLength/plan.tubeLength))}
}

export function tubeSupportCosts({tubeMass,baselineFanMass,baselineFanCapitalCost,cables}) {
  const fraction=cables?.supportedFraction??0
  const fanMassFactor=1-0.75*fraction,powerFactor=1-0.9*fraction
  const fanMass=baselineFanMass*fanMassFactor
  return {fanMass,fanCapitalCost:baselineFanCapitalCost*fanMassFactor,powerFactor,
    totalMass:tubeMass+fanMass+(cables?.mass??0),cableCost:cables?.cost??0}
}
