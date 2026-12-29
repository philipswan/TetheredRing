import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
  const report=await page.evaluate(async()=>{
    const {app}=window.tetheredRing
    app.shots.pause()
    const read=()=>{
      const l=app.launchSystem,s={}
      const rampProfile=l.rampProfile
      try { l.rampProfile=null;l.genLauncherSpecs(app.store.derived,s,app.planetSpec) }
      finally { l.rampProfile=rampProfile } // This test checks tube/support accounting, not grappler strength.
      return Object.fromEntries(['launcherElevatedEvacuatedTubeRingSupportedFraction','launcherLiftFanMass',
        'launcherSuspensionCableMass','launcherSuspensionCableCost','launcherSuspensionCableLength',
        'launcherAeronauticLiftTotalCapitalCost','powerDrawOfLiftNacels','launcherElevatedEvacuatedTubeTubeMass',
        'launcherElevatedEvacuatedTubeTotalCost','launcherElevatedEvacuatedTubeTubeCost','elevatedEvacuatedTubeTotalMass','launcherElevatedTubeRailMass','launcherElevatedTubeRailCost','launcherElevatedTubeBracketMass','launcherElevatedTubeBracketCost'].map(key=>[key,s[key].value]))
    }
    const initial=read()
    for(const [key,value] of Object.entries({showSuspensionTethers:false,showLiftFans:false,showMassDriverTube:false,visualExaggerationX:100}))app.store.set(key,value)
    app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
    const hidden=read()
    app.store.set('tetherFiberCostCarbonFiber',44);app.store.derive()
    const repriced=read()
    app.store.set('launcherLocationMode',1);app.store.derive();app.applyAllParameters();await app.launchSystem.terrainReady
    const unsupported=read()
    return {initial,hidden,repriced,unsupported,electricityPrice:app.store.derived.wholesaleCostOfElectricity.value}
  })
  console.log('Tube support engineering:',JSON.stringify(report))
  const {initial:a,hidden:b,repriced:c,unsupported:u}=report
  assert.ok(a.launcherElevatedEvacuatedTubeRingSupportedFraction>0)
  assert.ok(a.launcherSuspensionCableMass>0&&a.launcherSuspensionCableCost>0)
  assert.ok(Math.abs(a.launcherSuspensionCableCost/a.launcherSuspensionCableMass-22)<1e-8)
  for(const key of Object.keys(a))assert.ok(Math.abs(a[key]-b[key])<=1e-6*Math.max(1,Math.abs(a[key])),key+' changed with display settings')
  assert.equal(c.launcherSuspensionCableCost,2*a.launcherSuspensionCableCost)
  assert.equal(u.launcherSuspensionCableCost,0);assert.equal(u.launcherElevatedEvacuatedTubeRingSupportedFraction,0)
  assert.ok(Math.abs(a.launcherElevatedEvacuatedTubeTotalCost-a.launcherElevatedEvacuatedTubeTubeCost-
    a.launcherAeronauticLiftTotalCapitalCost-a.launcherSuspensionCableCost-a.launcherElevatedTubeRailCost-a.launcherElevatedTubeBracketCost)<.01)
  const f=a.launcherElevatedEvacuatedTubeRingSupportedFraction
  assert.ok(Math.abs(a.launcherLiftFanMass/((a.launcherElevatedEvacuatedTubeTubeMass+a.launcherElevatedTubeRailMass+a.launcherElevatedTubeBracketMass)*20/24)-(1-.75*f))<1e-10)
  const baselinePower=(a.launcherElevatedEvacuatedTubeTubeMass+a.launcherElevatedTubeRailMass+a.launcherElevatedTubeBracketMass)*9.81*7e-7/report.electricityPrice
  assert.ok(Math.abs(a.powerDrawOfLiftNacels/baselinePower-(1-.9*f))<1e-10)
}
