import {capsuleContour} from './forkTubeGeometry.js'

export function submergedCircleArea(radius,altitude) {
  if(altitude<=-radius)return Math.PI*radius**2
  if(altitude>=radius)return 0
  const u=altitude/radius
  return radius**2*(Math.acos(u)-u*Math.sqrt(1-u*u))
}

export function submergedTubeArea(radius,altitude,separation=0,pinch=0) {
  if(separation<1e-8)return submergedCircleArea(radius,altitude)
  const input=capsuleContour(radius,separation,12,pinch),points=[]
  for(let i=0;i<input.length;i++) {
    const a=input[i],b=input[(i+1)%input.length],insideA=a[1]<=-altitude,insideB=b[1]<=-altitude
    if(insideA)points.push(a)
    if(insideA!==insideB){const t=(-altitude-a[1])/(b[1]-a[1]);points.push([a[0]+t*(b[0]-a[0]),-altitude])}
  }
  return Math.abs(points.reduce((sum,a,i)=>{const b=points[(i+1)%points.length];return sum+a[0]*b[1]-b[0]*a[1]},0))/2
}
