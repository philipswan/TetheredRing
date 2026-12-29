import {BufferGeometry, Float32BufferAttribute, Vector3} from 'three'

export function rampOutletRadius(distance,length,nominalRadius,eetRadius,baseRadius=nominalRadius) {
  const u=Math.max(0,Math.min(1,(distance-(length-10*nominalRadius))/(10*nominalRadius)))
  return baseRadius+(eetRadius-baseRadius)*u*u*(3-2*u)
}

export function capsuleSection(radius, separation) {
  return {area:Math.PI*radius**2+2*radius*separation, perimeter:2*Math.PI*radius+2*separation,
    width:2*radius, height:2*radius+separation}
}

// Upper semicircle, straight left side, lower semicircle, straight right side.
// Duplicate equator stations keep each semicircle exactly circular even when
// the joining walls grow; zero separation reduces to the original round tube.
export function capsuleContour(radius, separation, arcSegments=12, pinch=0) {
  const points=[]
  for(let i=0;i<=arcSegments;i++) {
    const a=Math.PI*i/arcSegments
    points.push([radius*Math.cos(a),separation/2+radius*Math.sin(a)])
  }
  for(let i=1;i<=arcSegments;i++) {
    const z=separation/2-separation*i/arcSegments
    const nearest=Math.min(Math.abs(z-separation/2),Math.abs(z+separation/2))
    const x=radius*(1-pinch)+pinch*Math.sqrt(Math.max(0,radius**2-nearest**2))
    points.push([-x,z])
  }
  for(let i=1;i<=arcSegments;i++) {
    const a=Math.PI+Math.PI*i/arcSegments
    points.push([radius*Math.cos(a),-separation/2+radius*Math.sin(a)])
  }
  for(let i=1;i<=arcSegments;i++) {
    const z=-separation/2+separation*i/arcSegments
    const nearest=Math.min(Math.abs(z-separation/2),Math.abs(z+separation/2))
    const x=radius*(1-pinch)+pinch*Math.sqrt(Math.max(0,radius**2-nearest**2))
    points.push([x,z])
  }
  return points
}

export function forkPinch(radius,separation) {
  const u=Math.max(0,Math.min(1,(separation/(2*radius)-0.6)/0.4))
  return u*u*(3-2*u)
}

export function createForkTubeGeometry(stations, {origin, orientation, scale=1}) {
  const positions=[],uvs=[],indices=[]
  const ringSize=capsuleContour(1,0).length
  for(let i=0;i<stations.length;i++) {
    const station=stations[i], previous=stations[Math.max(0,i-1)], next=stations[Math.min(stations.length-1,i+1)]
    const forward=station.forward?.clone().normalize()??next.centre.clone().sub(previous.centre).normalize()
    const up=(station.split?.lengthSq()>1e-20 ? station.split : station.up).clone()
    up.addScaledVector(forward,-up.dot(forward)).normalize()
    const right=new Vector3().crossVectors(forward,up).normalize()
    for(const [x,z] of capsuleContour(station.radius*scale,station.separation??0,12,station.pinch??0)) {
      const centre=station.centre.clone()
      if(Number.isFinite(station.centreOffset))centre.addScaledVector(up,(station.centreOffset-(station.anchorOffset??0))*(scale-1))
      const world=centre.addScaledVector(right,x).addScaledVector(up,z)
      world.sub(origin).applyQuaternion(orientation)
      positions.push(world.x,world.y,world.z)
      uvs.push(station.along,(uvs.length/2%ringSize)/(ringSize-1))
    }
  }
  for(let i=0;i<stations.length-1;i++) for(let j=0;j<ringSize-1;j++) {
    if(stations[i+1].breakBefore) continue
    const a=i*ringSize+j,b=a+1,c=b+ringSize,d=a+ringSize
    indices.push(a,d,b,b,d,c)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices);geometry.computeVertexNormals()
  return geometry
}
