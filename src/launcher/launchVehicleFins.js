// Shared fin dimensions for the existing vehicle geometry and bore-clearance
// calculation. Vehicle mesh construction remains in LaunchVehicle.js.
export const FIN_TIP_RADIUS_FACTOR=1.5
export const FIN_THICKNESS_FACTOR=1/6
export function launchVehicleFinAngles(_params) {
  return [1,2,3].map(i=>i*2*Math.PI/3)
}
export function launchVehicleFinCrossSection(params) {
  const radius=params.launchVehicleRadius.value,half=radius*FIN_THICKNESS_FACTOR/2,points=[]
  for(const angle of launchVehicleFinAngles(params))for(const [x,z] of [[0,radius],[half,radius],[-half,radius],[0,radius*FIN_TIP_RADIUS_FACTOR]]) {
    points.push([x*Math.cos(angle)+z*Math.sin(angle),-x*Math.sin(angle)+z*Math.cos(angle)])
  }
  return points
}
