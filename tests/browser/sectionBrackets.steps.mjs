import assert from 'node:assert/strict'
/* global window */
export default async function({page,screenshot}) {
  const reports=[]
  for(const [architecture,x] of [[0,1],[1,1],[1,50]]) {
    const r=await page.evaluate(async({architecture,x})=>{
      const {app}=window.tetheredRing
      const {Vector3}=await import('/node_modules/three/build/three.module.js')
      const {createBracketProfile,extrudeBracketProfile}=await import('/src/launcher/bracketProfile.js')
      const {displayBracketDescriptor}=await import('/src/launcher/bracketLayout.js')
      app.shots.pause();app.camera.stopTracking();app.shots.setViewMode('free')
      for(const [key,value] of Object.entries({launcherArchitecture:architecture,visualExaggerationX:x,
        showMassDriverBrackets:true,showEarthsSurface:false,showOcean:false}))app.store.set(key,value)
      app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
      const l=app.launchSystem,b=l.bracketInfrastructure,layout=b.layout,p=app.store.derived,s={}
      const rampProfile=l.rampProfile
      try {l.rampProfile=null;l.genLauncherSpecs(p,s,app.planetSpec)}
      finally {l.rampProfile=rampProfile} // Skip unrelated grappler strength sampling.
      const value=key=>s[key]?.value??0
      const forkStations=layout.stations.filter(station=>station.phase==='fork')
      const sample=stations=>stations[Math.floor(stations.length/2)]
      const selected=sample(forkStations.length?forkStations:layout.stations.filter(station=>station.region==='ramp'))
      // Exaggerated forks have their own displayed centre separation. Use the
      // production render layout, just as LauncherBrackets does.
      const displayStations=b.renderLayout.stations.filter(station=>station.phase==='fork')
      const displayProfiles=(displayStations.length?[displayStations[0],sample(displayStations),displayStations.at(-1)]:[selected]).map(station=>{
        const descriptor=displayBracketDescriptor(b.renderLayout.profiles.get(station.key).descriptor,p)
        const profile=createBracketProfile(descriptor),geometry=extrudeBracketProfile(profile,layout.thickness)
        const finite=Array.from(geometry.attributes.position.array).every(Number.isFinite)
        geometry.dispose();return {finite,mounts:profile.mounts.length,area:profile.area}
      })
      const target=app.planetCoordSys.localToWorld(selected.point.clone()),up=target.clone().normalize()
      const forward=new Vector3(0,1,0).applyQuaternion(selected.orientation)
      const right=new Vector3().crossVectors(forward,up).normalize()
      const distance=architecture===1?60*x:50*x
      app.camera.controls.target.copy(target)
      app.camera3d.position.copy(target).addScaledVector(right,distance).addScaledVector(up,distance*.4)
      app.camera3d.up.copy(up);app.camera3d.fov=45;app.camera3d.updateProjectionMatrix();app.camera.controls.update()
      app.step(0);app.render()
      const regions=layout.regions
      const sharedModes=layout.stations.filter(station=>station.region==='massDriver')
        .every(station=>layout.profiles.get(station.key).descriptor.rails.length===(architecture?2:1))
      return {architecture,x,sharedModes,forkCount:forkStations.length,displayProfiles,
        regions:Object.fromEntries(Object.entries(regions).map(([key,v])=>[key,{count:v.count,mass:v.volume*p.launcherMassDriverScrewBracketDensity.value}])),
        bracketMass:value('launcherTotalBracketMass'),bracketCost:value('launcherTotalBracketCost'),
        regionMassSum:value('launcherMassDriverBracketsTotalMass')+value('launcherRampBracketMass')+
          value('launcherRecoveryBracketMass')+value('launcherElevatedTubeBracketMass'),
        regionCostSum:value('launcherMassDriverBracketsCostOfMaterials')+value('launcherRampBracketCost')+
          value('launcherRecoveryBracketCost')+value('launcherElevatedTubeBracketCost'),
        horizontalLength:value('launcherHorizontalRailLength'),core:l.launcherMassDriver1Length+l.launcherMassDriver2Length,
        capital:value('launcherTotalCapitalCost'),capitalSum:value('launcherMassDriverTotalCost')+
          value('launcherRampTotalCost')+value('launcherElevatedEvacuatedTubeTotalCost')+value('launcherRecoveryInfrastructureCost'),
        tubeRadius:p.elevatedEvacuatedTubeInnerRadius.value}
    },{architecture,x})
    reports.push(r);console.log('Section brackets:',JSON.stringify(r))
    assert.ok(r.sharedModes)
    assert.ok(r.displayProfiles.every(p=>p.finite&&p.mounts===(architecture?2:1)))
    assert.ok(Math.abs(r.bracketMass-r.regionMassSum)<.1)
    assert.ok(Math.abs(r.bracketCost-r.regionCostSum)<.1)
    assert.ok(Math.abs(r.capital-r.capitalSum)<.1)
    assert.ok(Math.abs(r.horizontalLength-r.core*(architecture?2:1))<1e-6)
    if(architecture)assert.ok(r.forkCount>1&&r.regions.recovery.count>0)
    else assert.equal(r.forkCount,0)
    await screenshot(`section-brackets-${architecture}-${x}x`)
  }
  assert.ok(Math.abs(reports[1].bracketMass-reports[2].bracketMass)<.01,'engineering mass changed with exaggeration')
  assert.equal(reports[0].tubeRadius,reports[1].tubeRadius)
}
