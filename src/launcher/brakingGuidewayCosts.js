// Lightweight aluminum EET guideway, sized from the current sled braking force.
// Engineering assumptions retained from EngineeringDetails; no example mission
// dimensions or launch conditions are imported from the Evidence Ledger.
export function brakingGuidewayCosts(params,launcher,length) {
  const speed=launcher.launcherRampExitSpeed??0
  const brakingDistance=launcher.launchSledBrakingDistance??length
  const deceleration=launcher.launchSledBrakingDeceleration??(brakingDistance>0?speed**2/(2*brakingDistance):0)
  const force=params.launchSledMass.value*deceleration
  const engineeringFactor=1.5,tensileStrength=500e6,density=2810
  const area=force*engineeringFactor/tensileStrength
  const massPerMeter=area*density,mass=massPerMeter*length
  const materialCost=mass*params.costOfAluminum.value
  // Actuator struts and shell reinforcement are covered by the fuselage proxy;
  // heavy steel launch-rail brackets are not extended into the EET.
  return {force,deceleration,area,density,massPerMeter,mass,materialCost,cost:materialCost}
}
