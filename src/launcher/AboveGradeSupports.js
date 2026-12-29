import {MooringCables} from './MooringCables.js'
import * as THREE from 'three'
import {terrainConstructionEstimate} from './terrainConstructionCosts.js'

// A batched cylinder for every member in the exact cost inventory. Rebase each
// trestle locally for floating-point precision; no display dimensions enter cost.
export async function updateAboveGradeSupports(launcher,params,parent) {
  launcher.aboveGradeSupports?.removeFromParent()
  launcher.aboveGradeSupports?.traverse(o=>{o.geometry?.dispose();if(o.material)o.material.dispose()})
  const group=new THREE.Group();group.name='aboveGradeTrussSupports';group.userData.highlight='massDriver'
  group.visible=params.showMassDriverTube.value
  parent.add(group);launcher.aboveGradeSupports=group
  launcher.tubeModelObject.compressionSupportSpans=[]
  const plans={},profiles=launcher.terrainProfiles
  if(!profiles){launcher.aboveGradeSupports=group;parent.add(group);return}
  for(const [region,route,from,to] of [
    ['massDriver',profiles.accelerationRoute,0,profiles.accelerationRoute?.lengthMeters],
    ['ramp',profiles.routes.find(r=>r.name==='vehicle'),0,launcher.launcherRampLength],
    ['recovery',profiles.routes.find(r=>r.name==='adaptive-nut'),launcher.tubeFork?.end??0,Infinity]]) {
    if(!route)continue
    let plan
    for(let pass=0;pass<3;pass++){
      const missing=new Map()
      const sampler=(lat,lon)=>{const value=launcher.tubeModelObject.sampleTerrainHeight?.(lat,lon);if(!value)missing.set(lat+','+lon,[lat,lon]);return value??null}
      plan=terrainConstructionEstimate(route,{from,to,massPerMeter:launcher.tubeWallMassPerMeter?.[region]??0,
        rampMotion:launcher.launchRampCurve[1].profile,radius:params.launcherMassDriverTubeInnerRadius.value,tunnelRate:0,params,hasOcean:launcher.planetSpec.hasOcean,sectionName:region,
        ellipsoid:launcher.planetSpec.ellipsoid,terrainSampler:sampler})
      if(!missing.size||!launcher.fixedTerrainHeight)break
      await Promise.all([...missing.values()].map(([lat,lon])=>launcher.fixedTerrainHeight(lat,lon)))
      if(launcher.aboveGradeSupports!==group)return
    }
    plans[region]=plan
    for(const truss of plan.trusses) {
      if(!truss.position)continue
      const site=truss.site
      if(!site)continue
      const origin=site.origin.clone(),up=site.up,forward=site.forward,right=site.right
      const scale=params.launcherVisualRadiusScale?.value??1
      const displayLift=(truss.tubeOuterRadius+truss.diameter/2)*(scale-1)/Math.max(.1,site.normal.dot(up))
      const geometry=new THREE.CylinderGeometry(truss.diameter*scale/2,truss.diameter*scale/2,1,6)
      const material=new THREE.MeshPhongMaterial({color:0x788b9a})
      const mesh=new THREE.InstancedMesh(geometry,material,truss.members.length),matrix=new THREE.Matrix4(),quaternion=new THREE.Quaternion(),axis=new THREE.Vector3(0,1,0)
      // Keep the feet on the seabed/ground; grow toward the displayed tube bottom.
      const local=(p,isDeck)=>{
        const weight=isDeck?1:Math.max(0,p[1]/(truss.height+Math.sign(p[2])*truss.topWidth/2*truss.deckSlope))
        return right.clone().multiplyScalar(p[0]*scale).addScaledVector(up,p[1]-displayLift*weight).addScaledVector(forward,p[2])
      }
      truss.members.forEach((member,i)=>{
        const a=local(member.from,i>=truss.towerMemberCount),b=local(member.to,i>=truss.towerMemberCount),delta=b.clone().sub(a)
        quaternion.setFromUnitVectors(axis,delta.clone().normalize())
        matrix.compose(a.add(b).multiplyScalar(.5),quaternion,new THREE.Vector3(1,delta.length(),1));mesh.setMatrixAt(i,matrix)
      })
      mesh.position.copy(origin);mesh.name=region+(truss.submerged?'SubmergedTruss':'AboveGradeTruss');mesh.userData.memberCount=truss.members.length;mesh.userData.distance=truss.distance;mesh.userData.deckSlope=truss.deckSlope;mesh.userData.topWidth=truss.topWidth
      mesh.computeBoundingSphere();group.add(mesh)
      const foundationGeometry=new THREE.CylinderGeometry(1,1,1,6).translate(0,.5,0)
      const foundationMaterial=new THREE.MeshStandardMaterial({color:0x989b96,roughness:.95})
      const foundations=new THREE.InstancedMesh(foundationGeometry,foundationMaterial,4)
      foundations.position.copy(origin);foundations.name=region+'TrussFoundations'
      foundations.userData={distance:truss.distance,foundationCount:4,costEstimated:false,terrainKnown:site.terrainKnown}
      site.foundations.forEach((foot,i)=>{
        const lateral=foot.top.clone().sub(origin).dot(right)*(scale-1)
        const bottom=foot.bottom.clone().sub(origin).addScaledVector(right,lateral),top=foot.top.clone().sub(origin).addScaledVector(right,lateral)
        const delta=top.clone().sub(bottom),radius=Math.max(foot.radius,truss.diameter)*scale
        quaternion.setFromUnitVectors(axis,delta.clone().normalize())
        matrix.compose(bottom,quaternion,new THREE.Vector3(radius,delta.length(),radius));foundations.setMatrixAt(i,matrix)
      })
      foundations.computeBoundingSphere();group.add(foundations)
    }
  }
  parent.add(group);launcher.aboveGradeSupports=group;launcher.aboveGradeConstruction=plans
  launcher.tubeModelObject.compressionSupportSpans=(plans.ramp?.trusses??[]).filter(t=>t.submerged)
  // Existing lazy moorings may have been built before the terrain load plan.
  for(const cables of MooringCables.sets)if(cables.isSupportedAt){cables.signature=null;cables.complete=false;cables.refreshedAt=undefined;cables.refresh()}
}
