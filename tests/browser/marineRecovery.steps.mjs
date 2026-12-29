import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
  await page.waitForFunction(()=>!!window.tetheredRing?.app?.launchSystem,{timeout:180000})
  const result=await page.evaluate(async()=>{
    const {app}=window.tetheredRing,l=app.launchSystem
    let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
    const params=app.store.derived,n=l.nutRecovery,f=l.tubeFork
    l.genLauncherSpecs(params,{},app.planetSpec,{quiet:true,costOnly:true})
    const {ecefToGeodetic}=await import('/src/physics/geodesy.js')
    const curve=l.launchRampCurve[0],point=curve.getPointAt(n.brakingStartDistance/curve.getLength())
    const geo=ecefToGeodetic(point.x,point.y,point.z,app.planetSpec.ellipsoid),terrain=await app.planet.sampleEngineeringTerrain(geo.lat,geo.lon)
    const pitch=l.accelerationScrewLength/l.massDriverScrewSegments
    const forkCoordinate=(l.queueInfrastructure?.physicalTubeLength??0)+(l.feederRailCurve?.getLength()??0)+l.launcherMassDriver1Length+l.launcherMassDriver2Length+f.start
    const recoveryCoordinate=forkCoordinate-f.start
    const coastProfiles=l.bracketInfrastructure.layout.stations.filter(s=>s.region==='recovery'&&s.coordinate>recoveryCoordinate+f.end&&s.coordinate<recoveryCoordinate+n.brakingStartDistance-2*pitch).map(s=>l.bracketInfrastructure.layout.profiles.get(s.key))
    const nearFork=l.bracketInfrastructure.layout.stations.filter(s=>s.coordinate>=forkCoordinate-20&&s.coordinate<=forkCoordinate+20).map(s=>s.coordinate).sort((a,b)=>a-b)
    const {virtualMassDriverScrew:Screw}=await import('/src/launcher/MassDriverScrew.js')
    const keys=['numObjects','halfBracketThickness','startDistance','motion']
    const saved=keys.map(k=>Screw[k])
    let syntheticScrewIndices
    try {
      Screw.numObjects=10;Screw.halfBracketThickness=0;Screw.startDistance=0
      Screw.motion={brakingStartDistance:20,coastEndDistance:60}
      const frame={curve:{getLength:()=>100,getZoneIndexAt:()=>0},wedges:[{[Screw.className]:[]}]}
      Screw.addNewVirtualObjects([frame]);syntheticScrewIndices=frame.wedges[0][Screw.className].map(s=>s.index)
    } finally {keys.forEach((k,i)=>{Screw[k]=saved[i]})}
    const {OceanTerminal}=await import('/src/launcher/OceanTerminal.js')
    const {terminalModel}=await import('/src/launcher/TerminalModel.js')
    const {Vector3,Group,Mesh}=await import('/node_modules/three/build/three.module.js')
    const model=terminalModel(await (await window.fetch('/models/launcher_ocean_terminal.obj')).text())
    const shaftGeometry=model.geometries.Elevator_Shaft.clone(),root=new Group()
    const terminal={model,root,ellipsoid:app.planetSpec.ellipsoid,underwater:new Group(),shaft:new Mesh(shaftGeometry),
      shaftHeights:Float32Array.from({length:shaftGeometry.attributes.position.count},(_,i)=>shaftGeometry.attributes.position.getY(i)),
      sampleHeight:async()=>null,traffic:{setSite(){}}}
    root.add(terminal.underwater,terminal.shaft)
    const breech=l.terminalFrame()
    OceanTerminal.prototype.place.call(terminal,breech)
    const box=model.geometries.Underwater_Terminal.boundingBox
    const front=new Vector3((box.min.x+box.max.x)/2,(box.min.y+box.max.y)/2,box.min.z).add(terminal.underwater.position).applyMatrix4(root.matrix)
    const terminalAlignmentError=front.distanceTo(breech.point)
    terminal.cables?.dispose();shaftGeometry.dispose()
    for(const geometry of Object.values(model.geometries))geometry.dispose()
    return {submergedRampLoadCheck:l.submergedRampLoadCheck,syntheticScrewIndices,terminalAlignmentError,infrastructureBrakingStart:l.nutRecoveryInfrastructure.userData.brakingStartDistance,infrastructureLength:l.nutRecoveryInfrastructure.userData.recoveryLength,storageEnd:l.inlineNutStorage.curve.getLength(),preset:app.presetId,detach:l.adaptiveNutDetachDistance,marineStart:n.marineStartDistance,brakingStart:n.brakingStartDistance,couplingEnd:f.recoveryCouplingEnd,
      coastTime:n.braking.coastTime,zeroForce:n.braking.brakingAt(n.braking.coastTime*.9),force:n.recoveryForce,driveForce:n.driveForce,
      altitude:geo.alt,seafloor:terrain?.heightMeters,nominalRadius:f.radius,tunnelRadius:f.recoveryTunnelRadius,rampRadius:f.rampRadius,
      tubeLength:l.launchRampCurve[0].getLength(),narrowCoastProfiles:coastProfiles.length,noCoastScrewSupports:coastProfiles.every(p=>p.descriptor.bearings.length===0),pitch,nearFork}
  })
  console.log('Marine recovery:',JSON.stringify(result))
  const display=await page.evaluate(async()=>{
    const {app}=window.tetheredRing,l=app.launchSystem
    const physicalEnd=l.tubeFork.end
    app.store.set('visualExaggerationX',10);app.store.derive();app.applyAllParameters()
    let ready;do{ready=l.terrainReady;await ready}while(l.terrainReady!==ready)
    const {massDriverBracketModel}=await import('/src/launcher/MassDriverBracket.js')
    const {displayBracketDescriptor,launcherBracketLayout}=await import('/src/launcher/bracketLayout.js')
    const model=new massDriverBracketModel(app.store.derived)
    const layout=launcherBracketLayout(app.store.derived,Object.assign(Object.create(l),{tubeFork:l.visualTubeFork}))
    const profiles=[...layout.profiles.values()].filter(p=>p.descriptor.centres?.length===2)
    let finite=true
    for(const profile of [profiles[0],profiles[Math.floor(profiles.length/2)],profiles.at(-1)]){const desc=displayBracketDescriptor(profile.descriptor,app.store.derived),geometry=model.createGeometry(model.createShape(app.store.derived,16,desc),.1);finite&&=Array.from(geometry.attributes.position.array).every(Number.isFinite);geometry.dispose()}
    const {massDriverTubeModel}=await import('/src/launcher/MassDriverTube.js')
    const tube=new massDriverTubeModel(app.store.derived)
    return {physicalEnd:l.tubeFork.end,unchanged:physicalEnd===l.tubeFork.end,visualEnd:l.visualTubeFork.end,forkProfiles:profiles.length,finite,depthWrite:tube.massDriverTubeMaterial1.depthWrite}
  })
  console.log('Exaggerated fork:',JSON.stringify(display))
  assert.ok(display.unchanged&&display.visualEnd>display.physicalEnd)
  assert.ok(display.forkProfiles>0&&display.finite)
  assert.equal(display.depthWrite,false)

  assert.equal(result.submergedRampLoadCheck.safe,result.submergedRampLoadCheck.maximumDownwardTubeLoadPerMeter<=1e-6)
  assert.ok(Number.isFinite(result.submergedRampLoadCheck.maxAcceleration))
  assert.deepEqual(result.syntheticScrewIndices,[0,1,6,7,8,9])
  for(let i=1;i<result.nearFork.length;i++)assert.ok(result.nearFork[i]-result.nearFork[i-1]>result.pitch*.99)
  assert.ok(result.terminalAlignmentError<.2,`Staging terminal misses the tube by ${result.terminalAlignmentError} m`)
  assert.ok(result.brakingStart>=result.detach)
  // Braking may now occur underground; marine terrain no longer delays it.
  assert.equal(result.infrastructureBrakingStart,result.brakingStart)
  assert.equal(result.infrastructureLength,result.storageEnd)
  assert.equal(result.zeroForce,0);assert.equal(result.force,result.driveForce)
  assert.ok(result.tunnelRadius<=result.nominalRadius+1e-6)
  assert.ok(result.noCoastScrewSupports)
}
