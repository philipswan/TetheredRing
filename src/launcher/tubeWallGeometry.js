import {BufferGeometry,Float32BufferAttribute} from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {createForkTubeGeometry,capsuleContour} from './forkTubeGeometry.js'

// Two distinct surfaces joined by annular faces: preserve the bore and grow outwards.
export function createTubeWallGeometry(stations,options) {
  const inner=createForkTubeGeometry(stations,options)
  const outer=createForkTubeGeometry(stations.map(s=>({...s,radius:s.outerRadius??s.radius})),options)
  const index=inner.index.array
  for(let i=0;i<index.length;i+=3){const a=index[i];index[i]=index[i+1];index[i+1]=a}
  inner.computeVertexNormals()
  const positions=[],uv=[],indices=[],ringSize=capsuleContour(1,0).length
  const rings=[0,stations.length-1]
  for(let i=1;i<stations.length;i++)if(stations[i].breakBefore)rings.push(i-1,i)
  for(const ring of rings) {
    const offset=positions.length/3
    for(let j=0;j<ringSize;j++)for(const g of [inner,outer]) {
      const i=ring*ringSize+j,p=g.attributes.position
      positions.push(p.getX(i),p.getY(i),p.getZ(i));uv.push(stations[ring].along,j/(ringSize-1))
    }
    for(let j=0;j<ringSize-1;j++) {const a=offset+2*j;indices.push(a,a+1,a+2,a+1,a+3,a+2)}
  }
  const rims=new BufferGeometry();rims.setAttribute('position',new Float32BufferAttribute(positions,3));rims.setAttribute('uv',new Float32BufferAttribute(uv,2));rims.setIndex(indices);rims.computeVertexNormals()
  const result=mergeGeometries([inner,outer,rims],true);inner.dispose();outer.dispose();rims.dispose()
  result.userData.hollowWall=true
  return result
}
