import * as THREE from 'three'
import {PixelLOD} from '../scene/PixelLOD.js'
import {withSubPixelFade} from '../scene/SubPixelFade.js'
import {launcherBracketLayout,displayBracketDescriptor,bracketDisplayStations} from './bracketLayout.js'

// Identical sections are instanced in bounded chunks. Y-junction sections retain
// their individual profiles; all expensive geometry is created lazily by LOD.
export class LauncherBrackets {
  constructor({params,launcher,parent}) {
    this.layout=launcherBracketLayout(params,launcher)
    const renderLayout=launcher.visualTubeFork&&launcher.visualTubeFork!==launcher.tubeFork
      ?launcherBracketLayout(params,Object.assign(Object.create(launcher),{tubeFork:launcher.visualTubeFork})):this.layout
    this.renderLayout=renderLayout
    this.root=new THREE.Group();this.root.name='launcherSectionBrackets'
    this.root.userData.highlight='massDriver';this.root.visible=params.showMassDriverBrackets.value
    parent.add(this.root)
    const radial=params.launcherVisualRadiusScale?.value??1
    const width=Math.max(params.launcherMassDriverBracketRibWidth.value*2,
      params.launcherMassDriverRailWidth.value/2,params.launcherMassDriverBracketHeight.value)*radial
    this.material=withSubPixelFade(new THREE.MeshPhongMaterial({color:0x71797e}),
      {size:width,thickness:this.layout.thickness,exponent:1})
    // Inspection uses the same production meshes without subpixel dithering.
    this.inspectionMaterial=new THREE.MeshPhongMaterial({color:0x71797e})
    this.geometries=new Set();this.inspectionMeshes=new Set()
    const batches=new Map(),matrix=new THREE.Matrix4(),position=new THREE.Vector3(),unitScale=new THREE.Vector3(1,1,1)
    const profileIds=new Map([...renderLayout.profiles.keys()].map((key,i)=>[key,i]))
    for(const station of bracketDisplayStations(renderLayout.stations,radial)) {
      const key=profileIds.get(station.key)+'|'+Math.floor(station.coordinate/2000)
      if(!batches.has(key))batches.set(key,[])
      batches.get(key).push(station)
    }
    const geometryCache=new Map()
    const geometry=(key,detail)=>{
      const cacheKey=key+'|'+detail
      if(!geometryCache.has(cacheKey)) {
        const descriptor=displayBracketDescriptor(renderLayout.profiles.get(key).descriptor,params)
        const profile=launcher.bracketModelObject.createShape(params,detail,descriptor)
        const g=launcher.bracketModelObject.createGeometry(profile,this.layout.thickness)
        geometryCache.set(cacheKey,g);this.geometries.add(g)
      }
      return geometryCache.get(cacheKey)
    }
    const displayPoint=station=>{
      const frame=station.frame
      return frame.centreOffset===undefined?station.point:station.point.clone().addScaledVector(frame.up,(frame.centreOffset-frame.anchorOffset)*(radial-1))
    }
    for(const stations of batches.values()) {
      const origin=displayPoint(stations[Math.floor(stations.length/2)])
      const extent=Math.max(displayPoint(stations[0]).distanceTo(origin),displayPoint(stations.at(-1)).distanceTo(origin))*1.01
      const descriptor=renderLayout.profiles.get(stations[0].key).descriptor
      const radius=descriptor.radius*(params.launcherVisualRadiusScale?.value??1)+(descriptor.separation??0)/2
      const radial=params.launcherVisualRadiusScale?.value??1
      const visibleWidth=Math.max(descriptor.rib*2,descriptor.railWidth/2,descriptor.bearingWeb)*radial
      const lod=new PixelLOD(visibleWidth,{extent:extent+radius})
      lod.position.copy(origin);lod.userData.region=stations[0].region;lod.userData.phase=stations[0].phase
      lod.userData.bracketCount=stations.length;lod.userData.inspectionExtent=extent+radius
      const build=detail=>{
        const mesh=new THREE.InstancedMesh(geometry(stations[0].key,detail),this.material,stations.length)
        mesh.name='sectionBracketInstances';mesh.castShadow=true;mesh.layers.mask=this.root.layers.mask
        mesh.userData.updateInspection=()=>{
          mesh.material=this.inspectionRange?this.inspectionMaterial:this.material
          let count=0
          for(const station of stations){
            const point=displayPoint(station),range=this.inspectionRange
            if(range&&point.distanceTo(range.centre)>range.radius)continue
            position.copy(point).sub(origin);matrix.compose(position,station.orientation,unitScale);mesh.setMatrixAt(count++,matrix)
          }
          mesh.count=count;mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere()
        }
        this.inspectionMeshes.add(mesh);mesh.userData.updateInspection()
        return mesh
      }
      lod.addLevel(40,()=>build(descriptor.arcSegments??16),{cost:'expensive'})
      lod.addLevel(1,()=>build(4),{cost:'expensive'})
      this.root.add(lod)
    }
  }
  // Filter the production instances for an inspection camera. No replacement
  // bracket meshes, profiles or engineering inventory are created.
  setInspectionRange(centre,radius=500) {
    this.inspectionRange=centre?{centre:centre.clone(),radius}:null
    for(const lod of this.root.children){
      // Retain production geometry and lazy construction, but always select
      // full detail for the bounded engineering inspection.
      lod.pixelLevels[0].minPixels=centre?0:40
      lod.visible=!centre||lod.position.distanceTo(centre)<=radius+lod.userData.inspectionExtent
    }
    for(const mesh of this.inspectionMeshes)mesh.userData.updateInspection()
  }
  dispose() {
    this.root.removeFromParent();this.geometries.forEach(g=>g.dispose());this.material.dispose();this.inspectionMaterial.dispose()
    this.root.traverse(o=>{if(o.isInstancedMesh)o.dispose()})
  }
}
