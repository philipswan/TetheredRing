// Preliminary material-only seabed anchor estimate. Angles are radians above
// the horizontal; tension is the unfactored service load at the anchor.
// Soil resistance inputs are effective bearing/pullout pressures, not material
// strengths. Installation rates are explicit inputs, with no invented allowance.
export function anchorCost({type,depth,angle,tension,engineeringFactor,
  concreteDensity,concretePrice,waterDensity=1025,gravity=9.81,
  frictionCoefficient,pulloutResistance,lateralBearingResistance,
  steelDensity,steelPrice,steelYieldStrength,seplaSoilStrength=10000,seplaCapacityFactor=12,seplaInstallationFactor=.73,seplaShapeFactor=1.1,
  seplaCorrosionAllowance=0,
  length=40,buriedFraction=.8,installationCost=0,installationCostPerDepth=0}) {
  for(const [name,value] of Object.entries({depth,tension,concretePrice,installationCost,installationCostPerDepth}))
    if(!Number.isFinite(value)||value<0)throw new Error(`Invalid anchor ${name}`)
  if(!Number.isFinite(angle)||angle<0||angle>Math.PI/2)throw new Error('Anchor angle must be radians above horizontal')
  if(!(engineeringFactor>=1&&Number.isFinite(engineeringFactor)&&concreteDensity>waterDensity&&gravity>0))throw new Error('Invalid anchor engineering factor or density')
  if(!['gravity anchor','concrete screw','SEPLA'].includes(type))throw new Error(`Unknown anchor type: ${type}`)
  if(type==='SEPLA') {
    for(const [name,value] of Object.entries({steelDensity,steelYieldStrength,seplaSoilStrength,seplaCapacityFactor,seplaInstallationFactor,seplaShapeFactor}))
      if(!(Number.isFinite(value)&&value>0))throw new Error(`SEPLA requires positive ${name}`)
    if(!(Number.isFinite(steelPrice)&&steelPrice>=0&&Number.isFinite(seplaCorrosionAllowance)&&seplaCorrosionAllowance>=0))throw new Error('Invalid SEPLA price or corrosion allowance')
    const designLoad=tension*engineeringFactor
    // DNV plate-anchor screening equation: Nc * sc * eta * su * area.
    // Keyed plate faces the resultant load; no extra angle multiplier or
    // cyclic/consolidation strength increase is assumed.
    const bearingPressure=seplaCapacityFactor*seplaShapeFactor*seplaInstallationFactor*seplaSoilStrength
    const area=designLoad/bearingPressure,width=Math.sqrt(area)
    // Square plate with a central full-width load-transfer web: each half is
    // a uniformly loaded cantilever (M/b = q B^2/8, stress = 6 M/(b t^2)).
    // Factored load is used once; steelYieldStrength is the limiting stress.
    const structuralThickness=width*Math.sqrt(3*bearingPressure/(4*steelYieldStrength))
    const thickness=designLoad>0?structuralThickness+seplaCorrosionAllowance:0
    const plateVolume=area*thickness
    // A full-width web, idealised as a direct tension load path of length B.
    // This is explicit material inventory, not a manufacturing multiplier.
    const connectionVolume=designLoad/steelYieldStrength*width
    const volume=plateVolume+connectionVolume,mass=volume*steelDensity
    const materialCost=mass*steelPrice,installation=tension>0?installationCost+depth*installationCostPerDepth:0
    return {type,depth,angle,tension,engineeringFactor,designLoad,area,width,thickness,structuralThickness,
      bearingPressure,requiredEmbedment:4.5*width,plateVolume,connectionVolume,volume,mass,
      materialCost,installationCost:installation,cost:materialCost+installation}
  }
  const verticalLoad=tension*Math.sin(angle)*engineeringFactor
  const horizontalLoad=tension*Math.cos(angle)*engineeringFactor
  const submergedWeightPerVolume=(concreteDensity-waterDensity)*gravity
  let volume,diameter=null
  if(type==='gravity anchor') {
    if(!(frictionCoefficient>0&&Number.isFinite(frictionCoefficient)))throw new Error('Gravity anchor requires a seabed friction coefficient')
    // Residual normal force after uplift must provide the sliding resistance.
    volume=(verticalLoad+horizontalLoad/frictionCoefficient)/submergedWeightPerVolume
  } else {
    if(!(pulloutResistance>0&&lateralBearingResistance>0&&Number.isFinite(pulloutResistance)&&Number.isFinite(lateralBearingResistance)))
      throw new Error('Concrete screw requires seabed pullout and lateral bearing resistance')
    if(!(length>0&&buriedFraction>0&&buriedFraction<=1))throw new Error('Invalid concrete screw embedment')
    // Solid-cylinder screening envelope: pullout capacity acts on its plan
    // area, lateral capacity on its buried projected area. No unverified helix
    // capacity, suction or passive soil-weight credit is added.
    const usage=d=>{
      const area=Math.PI*d*d/4
      // Shallow helix breakout factor Fc=min(1.2 H/D,9); the input pressure
      // denotes the deep value 9 su. Linear interaction screens combined load.
      const pullout=pulloutResistance*Math.min(1,1.2*length*buriedFraction/(9*d))
      return verticalLoad/(area*(pullout+submergedWeightPerVolume*length))+
        horizontalLoad/(lateralBearingResistance*d*length*buriedFraction)
    }
    let lo=0,hi=1
    while(usage(hi)>1)hi*=2
    for(let i=0;i<64;i++){const mid=(lo+hi)/2;if(usage(mid)>1)lo=mid;else hi=mid}
    diameter=tension>0?hi:0
    volume=Math.PI*diameter**2/4*length
  }
  const mass=volume*concreteDensity,materialCost=mass*concretePrice
  const installation=tension>0?installationCost+depth*installationCostPerDepth:0
  return {type,depth,angle,tension,engineeringFactor,verticalLoad,horizontalLoad,volume,mass,diameter,
    materialCost,installationCost:installation,cost:materialCost+installation}
}
