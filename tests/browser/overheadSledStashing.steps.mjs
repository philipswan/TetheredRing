import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  for(const x of [1,50,100]) {
    const result=await page.evaluate(async x=>{
      const {app}=window.tetheredRing
      const {Box3,Vector3}=await import('/node_modules/three/build/three.module.js')
      app.shots.pause();app.shots.setViewMode('free');app.camera.stopTracking()
      app.store.set('visualExaggerationX',x);app.store.set('showEarthsSurface',false);app.store.set('showOcean',false)
      app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
      const l=app.launchSystem,C=l.movingObjectClass('virtualLaunchSleds'),f=l.stashingFacility
      const component=f.components.sled,stop=component.stopTime,frame=new C(0).frameAt(C.refFrames[0],stop)
      const target=app.planetCoordSys.localToWorld(frame.centre.clone())
      const up=target.clone().normalize(),right=new Vector3().crossVectors(frame.forward,up).normalize()
      app.camera.controls.target.copy(target)
      app.camera3d.position.copy(target).addScaledVector(right,150*x).addScaledVector(up,30*x)
      app.camera3d.up.copy(up);app.camera3d.fov=45;app.camera3d.updateProjectionMatrix();app.camera.controls.update()
      const seek=t=>{app.shots.jumpToSimTime(C.launcherStartDelayInSeconds+t/C.slowDownPassageOfTime);app.step(0);app.planetCoordSys.updateMatrixWorld(true)}
      seek(stop-0.001)
      const moving=C.activeObjects.get(0)?.model
      if(!moving)throw new Error('Returning sled was not rendered')
      const before=new Box3().setFromObject(moving).getCenter(new Vector3())
      seek(stop+0.001)
      const stored=f.entries.get('sled:0').model
      const after=new Box3().setFromObject(stored).getCenter(new Vector3())
      const jump=before.distanceTo(after)
      const centresDiffer=component.displayStartCentre.distanceTo(component.startCentre)
      seek(stop+8)
      f.root.updateMatrixWorld(true)
      const inverse=f.root.matrixWorld.clone().invert(),bounds=new Box3(),vertex=new Vector3()
      stored.traverse(mesh=>{
        if(!mesh.geometry)return
        const attr=mesh.geometry.attributes.position
        for(let i=0;i<attr.count;i++)bounds.expandByPoint(vertex.fromBufferAttribute(attr,i).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse))
      })
      const clearsUpperRail=bounds.min.z>=f.visualLayoutInput.railTop+0.49
      app.render()
      return {x,jump,centresDiffer,clearsUpperRail,railTop:f.layoutInput.railTop,displayRailTop:f.visualLayoutInput.railTop,
        sledOnly:Object.keys(f.components).join(',')==='sled'}
    },x)
    console.log('Overhead sled stashing:',JSON.stringify(result))
    assert.ok(result.jump<0.01,'sled jumps when handed from upper rail to storage')
    assert.ok(result.clearsUpperRail&&result.sledOnly)
    assert.ok(result.railTop>0)
    if(x>1)assert.ok(result.centresDiffer>1)
    await screenshot(`overhead-stashing-${x}x`)
  }
}
