import {Vector3} from 'three'

// Resolve on selection: terrain fitting and parameter changes can move facilities.
export function launcherLandmarks(app) {
  const l=app.launchSystem
  if(!l?.launchRampCurve)return []
  const landmarks=[]
  const radius=(app.d.launcherMassDriverTubeInnerRadius?.value??5)*(app.d.launcherVisualRadiusScale?.value??1)
  const world=point=>app.planetCoordSys.localToWorld(point.clone())
  const add=(id,label,point,extent=radius*8,forward=null)=>{
    if(point&&point.toArray().every(Number.isFinite))landmarks.push({id,label,point:world(point),extent:Math.max(50,extent),forward:forward?.clone().transformDirection(app.planetCoordSys.matrixWorld)})
  }
  const onCurve=(id,label,curve,u)=>{if(curve)add(id,label,curve.getPointAt(u),radius*8,curve.getTangentAt?.(u))}
  const facility=(id,label,storage)=>{
    if(!storage?.root)return
    storage.root.updateWorldMatrix(true,false)
    const point=storage.root.getWorldPosition(new Vector3())
    landmarks.push({id,label,point,extent:Math.max(100,radius*12),forward:new Vector3(0,1,0).transformDirection(storage.root.matrixWorld)})
  }
  onCurve('queue','Launch train staging facility',l.queueInfrastructure?.curve,.5)
  onCurve('entrance','Launcher entrance',l.feederRailCurve??l.massDriver1Curve,0)
  onCurve('screws-start','Acceleration screws start',l.massDriver2Curve,0)
  const ramp=l.launchRampCurve[1]
  onCurve('ramp-start','Ramp entrance',ramp,0)
  if(l.tubeFork) {
    const fork=l.visualTubeFork??l.tubeFork
    for(const [id,label,s] of [['fork-start','Y-fork entrance',fork.start],['fork','Y-fork',(fork.start+fork.end)/2],['fork-end','Y-fork separation',fork.end]])add(id,label,fork.at(s).centre,radius*8,ramp.getTangentAt(s/ramp.getLength()))
  }
  onCurve('ramp-middle','Ramp midpoint',ramp,.5)
  onCurve('ramp-top','Ramp top / elevated tube entrance',ramp,1)
  facility('sled-storage','Sled stashing facility',l.stashingFacility)
  if(l.inlineNutStorage)onCurve('nut-storage','Nut stashing facility',l.inlineNutStorage.curve,1)
  else facility('nut-storage','Nut stashing facility',l.nutStashingFacility)
  if(l.nutRecovery)onCurve('recovery-screws-start','Recovery deceleration screws start',l.launchRampCurve[0],(l.adaptiveNutScrewBrakingStartDistance??l.nutRecovery.brakingStartDistance??l.adaptiveNutDetachDistance??0)/l.launchRampCurve[0].getLength())
  if(l.tubeFork)onCurve('recovery-middle','Nut recovery section midpoint',l.launchRampCurve[0],.5)
  if(l.tubeFork)onCurve('recovery-end','Recovery tube end',l.inlineNutStorage?.curve??l.launchRampCurve[0],1)
  onCurve('eet-middle','Elevated evacuated tube midpoint',l.evacuatedTubeCurve,.5)
  onCurve('airlock','Exit airlock',l.launchSledBrakingCurve,1)
  onCurve('tube-exit','Launch tube exit',l.evacuatedTubeCurve,1)
  return landmarks
}
