import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
  const reports=[]
  for(const architecture of [0,1]) {
    const r=await page.evaluate(async architecture=>{
      const {app}=window.tetheredRing
      app.shots.pause()
      app.store.set('launcherArchitecture',architecture);app.store.derive();app.applyAllParameters()
      await app.launchSystem.terrainReady
      const l=app.launchSystem,s={},p=app.store.derived
      const rampProfile=l.rampProfile
      try { l.rampProfile=null;l.genLauncherSpecs(p,s,app.planetSpec) }
      finally { l.rampProfile=rampProfile } // Exclude unrelated grappler load sampling from rail-cost checks.
      const v=key=>s[key]?.value??0
      const core=l.launcherMassDriver1Length+l.launcherMassDriver2Length
      const entrance=(l.queueInfrastructure?.physicalTubeLength??0)+p.launcherFeederRailLength.value
      return {architecture,core,entrance,horizontalLength:v('launcherHorizontalRailLength'),
        massPerMeter:v('massDriverRailCrosssectionalArea')*p.launcherMassDriverRailMaterialDensity.value,
        driverMass:v('launcherMassDriverRailTotalMass'),totalRailMass:v('launcherTotalRailMass'),
        totalRailCost:v('launcherTotalRailCost'),lowerMass:v('launcherAdditionalTrackMass'),
        recoveryRailCost:v('launcherRecoveryTrackCost'),lowerCost:v('launcherAdditionalTrackCost'),
        eetRailMass:v('launcherElevatedTubeRailMass'),eetRailCost:v('launcherElevatedTubeRailCost'),
        eetBracketMass:v('launcherElevatedTubeBracketMass'),eetBracketCount:l.bracketInfrastructure.layout.regions.eet.count,
        fanCost:v('launcherAeronauticLiftTotalCapitalCost'),guidewayPrice:p.costOfAluminum.value,
        capital:v('launcherTotalCapitalCost'),capitalSum:v('launcherMassDriverTotalCost')+v('launcherRampTotalCost')+
          v('launcherElevatedEvacuatedTubeTotalCost')+v('launcherRecoveryInfrastructureCost'),
        price:p.launcherMassDriverRailMaterialCost.value}
    },architecture)
    reports.push(r)
    console.log('Rail inventory engineering:',JSON.stringify(r))
    const count=architecture===1?2:1
    assert.ok(Math.abs(r.horizontalLength-count*r.core)<1e-6)
    assert.ok(Math.abs(r.driverMass-count*(r.core+r.entrance)*r.massPerMeter)<1e-5)
    assert.ok(r.eetRailMass>0&&r.eetRailCost>0)
    assert.equal(r.eetBracketMass,0);assert.equal(r.eetBracketCount,0)
    assert.ok(Math.abs(r.eetRailCost-r.eetRailMass*r.guidewayPrice)<.01)
    assert.ok(Math.abs(r.totalRailCost-((r.totalRailMass-r.eetRailMass)*r.price+r.eetRailCost))<.01)
    assert.ok(Math.abs(r.capital-r.capitalSum)<.01)
    if(architecture===1)assert.ok(r.recoveryRailCost<r.lowerCost,'recovery costs must exclude lower rail already allocated to acceleration/ramp')
  }
  assert.ok(Math.abs(reports[1].totalRailMass-reports[0].totalRailMass-reports[1].lowerMass)<.01)
}
