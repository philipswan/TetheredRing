import {FIN_TIP_RADIUS_FACTOR} from './launchVehicleFins.js'
import {launchVehicleFinCrossSection} from './launchVehicleFins.js'
import {launchSledLayout,createRailWrappingSledGeometry} from './LaunchSledGeometry.js'
import {createAdaptiveNutBodyGeometry} from './AdaptiveNutGeometry.js'
import {inlineNutStorageLayout} from './inlineNutStorageLayout.js'
import { forkPinch, rampOutletRadius } from './forkTubeGeometry.js'
import { Vector3 } from 'three'
import { interpolateSamples } from './rampMotion.js'

export const separateNutRecovery = params => params.launcherArchitecture?.value === 1
export function recoveryTrackExtension(params,capacity=0,displayed=false) {
  const layout=inlineNutStorageLayout(params,capacity)
  return displayed?layout.displayLength:layout.length
}
export function upperRailOffset(params) {
  if (Number.isFinite(params.launchSledUpperRailOffset?.value)) return params.launchSledUpperRailOffset.value
  const p=k=>params[k].value,clearance=Math.min(.025,p('launchSledHeight')/8)
  const finRoof=p('launchVehicleUpwardsOffset')+p('launchVehicleRadius')*p('launchVehicleScaleFactor')*FIN_TIP_RADIUS_FACTOR
  // The fin slot permits a compact overhead rail; do not retain the old
  // lower-rail mirror offset as a minimum.
  return finRoof+2*clearance+p('launchSledHeight')+p('launcherMassDriverRailHeight')/2
}

// Equal peak grappler force: unloaded deceleration scales by loaded/unloaded mass.
export function recoveryForce(params) {
  const p = key => params[key].value
  const mass = p('launcherAdaptiveNutMass')
  const loadedMass = mass + p('launchSledMass') + p('launchVehicleEmptyMass') + p('launchVehiclePayloadMass') + p('launchVehiclePropellantMass')
  const driveAcceleration = p('launchVehicleMassDriverForwardAcceleration')
  const driveForce = loadedMass * driveAcceleration
  if (!(mass > 0)) throw new Error('Equal-force nut recovery requires a positive adaptive nut mass.')
  const deceleration = driveForce / mass
  return { deceleration, driveForce, recoveryForce: mass * deceleration }
}

// A tangent-continuous crest followed by a level, planet-following tunnel. Pitch
// eases through zero to a shallow descent and back to horizontal, making the bump.
export function recoveryGeometry(ramp, length, turnLength, drop) {
  const start = ramp.atDistance(ramp.detach.s)
  let radius = start.r ?? Math.hypot(start.px, start.py, start.pz)
  let angle = 0
  const radial = new Vector3(start.px, start.py, start.pz).normalize()
  const tangent = new Vector3(start.vx, start.vy, start.vz).normalize()
  const vertical = tangent.dot(radial)
  const horizontal = tangent.clone().addScaledVector(radial, -vertical).normalize()
  const pitch0 = Math.asin(Math.max(-1, Math.min(1, vertical)))
  const pitchAt = distance => {
    const u = Math.min(1, distance / turnLength)
    const smooth = u * u * (3 - 2 * u)
    return pitch0 * (1 - smooth) - (drop / turnLength + pitch0 / 2) * 30 * u * u * (1 - u) ** 2
  }
  const samples = []
  const bendEnd=Math.min(length,turnLength)
  const distances=[...Array.from({length:1601},(_,i)=>bendEnd*i/1600),
    ...Array.from({length:800},(_,i)=>bendEnd+(length-bendEnd)*(i+1)/800)]
  for (let i = 0; i < distances.length; i++) {
    const distance=distances[i], ds=i?distance-distances[i-1]:0
    if (i) {
      const pitch = pitchAt(distance - ds / 2)
      const dr = Math.sin(pitch) * ds
      angle += Math.cos(pitch) * ds / (radius + dr / 2)
      radius += dr
    }
    const pitch = pitchAt(distance), c = Math.cos(angle), s = Math.sin(angle)
    const up = radial.clone().multiplyScalar(c).addScaledVector(horizontal, s)
    const forward = horizontal.clone().multiplyScalar(c).addScaledVector(radial, -s)
    const point = up.clone().multiplyScalar(radius)
    const direction = up.multiplyScalar(Math.sin(pitch)).addScaledVector(forward, Math.cos(pitch))
    samples.push({ s: ramp.detach.s + distance, r: radius, px: point.x, py: point.y, pz: point.z,
      vx: direction.x, vy: direction.y, vz: direction.z })
  }
  const atDistance=s=>{
    if(s<=ramp.detach.s)return ramp.atDistance(s)
    const last=samples.at(-1)
    if(s<=last.s)return interpolateSamples(samples,'s',s)
    const p=new Vector3(last.px,last.py,last.pz),v=new Vector3(last.vx,last.vy,last.vz).normalize()
    const axis=new Vector3().crossVectors(p,v).normalize(),angle=(s-last.s)/last.r
    p.applyAxisAngle(axis,angle);v.applyAxisAngle(axis,angle)
    return {...last,s,px:p.x,py:p.y,pz:p.z,vx:v.x,vy:v.y,vz:v.z}
  }
  return {samples,atDistance}
}

// Solve duration at a fixed force rating. Gravity and centrifugal work are
// included; the normal Coriolis reaction does no work. Ease both ends with the
// same jerk limit used by the shared-rail architecture.
export function forceLimitedRecoveryBraking({ speed, deceleration, jerk, mu, rotation, stateAt, coastTime = 0 }) {
  const peak = deceleration
  const rampTime = 2 * peak / jerk
  const ease = x => x < 0.5 ? 2*x*x : 1-2*(1-x)**2
  const brake = (t, duration) => peak * ease(Math.max(0, Math.min(1, (t-coastTime) / rampTime, (duration-t) / rampTime)))
  const gravity = s => {
    const a = stateAt(s), r = Math.hypot(a.px, a.py, a.pz), n = Math.hypot(a.vx, a.vy, a.vz)
    const x = a.vx/n, y = a.vy/n, z = a.vz/n, w = rotation
    const crossP = [w[1]*a.pz-w[2]*a.py, w[2]*a.px-w[0]*a.pz, w[0]*a.py-w[1]*a.px]
    const crossT = [w[1]*z-w[2]*y, w[2]*x-w[0]*z, w[0]*y-w[1]*x]
    return mu * (a.px*x+a.py*y+a.pz*z) / r**3 - crossP.reduce((sum,v,i)=>sum+v*crossT[i],0)
  }
  const integrate = (duration, keep = false) => {
    let s = 0, v = speed, t = 0
    const samples = [{t, s, v, a: -gravity(0)}]
    const boundaries = [...new Set([coastTime, coastTime+rampTime/2, coastTime+rampTime, duration-rampTime, duration-rampTime/2, duration])].filter(t=>t>0).sort((a,b)=>a-b)
    for (const end of boundaries) {
      const steps = Math.max(1, Math.ceil((end-t) / (duration/(keep ? 2400 : 800)))), dt = (end-t)/steps
      for (let i = 0; i < steps; i++) {
        const acceleration = (time, distance) => -brake(time, duration)-gravity(distance)
        const a1=acceleration(t,s), v2=v+a1*dt/2, a2=acceleration(t+dt/2,s+v*dt/2)
        const v3=v+a2*dt/2, a3=acceleration(t+dt/2,s+v2*dt/2), v4=v+a3*dt, a4=acceleration(t+dt,s+v3*dt)
        s += dt*(v+2*v2+2*v3+v4)/6
        v += dt*(a1+2*a2+2*a3+a4)/6; t += dt
        if (keep) samples.push({t,s,v:Math.max(0,v),a:acceleration(t,s)})
      }
    }
    return {s,v,samples}
  }
  let lo = coastTime+2*rampTime, hi = Math.max(lo*2, coastTime+speed/peak*2+2*rampTime)
  if (integrate(lo).v < 0) throw new Error('Equal-force nut braking cannot reach its required peak with the configured jerk. Increase adaptiveNutDecelerationJerk.')
  while (integrate(hi).v > 0) hi *= 2
  for (let i = 0; i < 42; i++) {
    const mid = (lo+hi)/2
    if (integrate(mid).v > 0) lo=mid; else hi=mid
  }
  const duration=(lo+hi)/2, result=integrate(duration,true), samples=result.samples
  samples.at(-1).v=0; samples.at(-1).t=duration
  const at = t => interpolateSamples(samples,'t',Math.max(0,Math.min(duration,t)))
  return {deceleration:peak,jerk,rampTime:coastTime+rampTime,coastTime,holdTime:duration-coastTime-2*rampTime,duration,stopDistance:result.s,samples,
    brakingAt:t=>brake(t,duration),tTod:t=>at(t).s,tTos:t=>at(t).v}
}

export function designNutRecovery(params, ramp, mu, rotation, {marineStartDistance=null}={}) {
  const force = recoveryForce(params), speed = ramp.detach.v
  const jerk = params.adaptiveNutDecelerationJerk.value
  const base = speed ** 2 / (2 * force.deceleration) + speed * force.deceleration / jerk
  // Gentle enough that the recovery curve's normal acceleration stays below the
  // launch ramp rating. If equal-force braking would stop inside the bend,
  // coast first so recovery still finishes on the horizontal run.
  const start = ramp.atDistance(ramp.detach.s)
  const pitch = Math.atan2(start.px * start.vx + start.py * start.vy, start.px * start.vy - start.py * start.vx)
  const normalLimit = params.launchVehicleRampUpwardAcceleration.value
  const turnLength = Math.max(100, 6 * speed ** 2 * Math.abs(pitch) / Math.max(1, normalLimit))
  const drop = Math.max(2 * params.launcherMassDriverTubeInnerRadius.value, Math.min(100, turnLength * 0.002))
  const geometry = recoveryGeometry(ramp, Math.max(base * 4, turnLength * 3), turnLength, drop)
  const fullBraking = forceLimitedRecoveryBraking({ speed, deceleration: force.deceleration, jerk, mu, rotation,
    stateAt: s => geometry.atDistance(ramp.detach.s + s),
    coastTime: Math.max(0,(turnLength*1.1-base)/speed) })
  const endSpeed=params.adaptiveNutStowingSpeed?.value??2
  let lo=0,hi=fullBraking.duration
  for(let i=0;i<60;i++){const mid=(lo+hi)/2;if(fullBraking.tTos(mid)>endSpeed)lo=mid;else hi=mid}
  const duration=(lo+hi)/2,stopDistance=fullBraking.tTod(duration)
  const samples=fullBraking.samples.filter(a=>a.t<duration)
  samples.push({t:duration,s:stopDistance,v:endSpeed,a:-fullBraking.brakingAt(duration)})
  const braking={...fullBraking,duration,stopDistance,samples,endSpeed,
    tTod:t=>fullBraking.tTod(Math.min(duration,Math.max(0,t))),
    tTos:t=>fullBraking.tTos(Math.min(duration,Math.max(0,t)))}
  const result = { geometry, braking }
  const length = ramp.detach.s + result.braking.stopDistance
  const profile = { ...ramp, ...result.geometry, length,
    samples: [...ramp.samples.filter(a => a.s < ramp.detach.s), ...result.geometry.samples],
    atTime: t => ramp.atTime(Math.min(t, ramp.detach.t)) }
  return { ...force, recoveryForce: braking.deceleration * params.launcherAdaptiveNutMass.value, ...result, profile, length, drop, turnLength,marineStartDistance,brakingStartDistance:ramp.detach.s+fullBraking.tTod(fullBraking.coastTime) }
}

// Find the fork when a fixed-width capsule reaches twice nominal height.
// Its two semicircles retain the nominal radius throughout. Both centres are
// Fit a circular section vertically around existing geometry, with the rail
// paths fixed. This avoids making the bore larger just because its old centre
// was chosen for a loaded launch train rather than the remaining components.
function circularEnvelope(points,clearance,ribFraction=0) {
  let lo=Math.min(...points.map(p=>p[1])),hi=Math.max(...points.map(p=>p[1]))
  const radius=centre=>Math.sqrt(points.reduce((r,[x,z])=>Math.max(r,x*x+(z-centre)**2),0))
  for(let i=0;i<48;i++) {
    const a=lo+(hi-lo)/3,b=hi-(hi-lo)/3
    if(radius(a)<radius(b))hi=b;else lo=a
  }
  const centre=(lo+hi)/2
  return {radius:(radius(centre)+clearance)/(1-ribFraction),centre,centredRadius:radius(0)}
}

export function recoveryTunnelEnvelope(params) {
  const p=k=>params[k].value,clearance=params.launcherTunnelClearance?.value??.5,points=[]
  const geometry=createAdaptiveNutBodyGeometry(params),position=geometry.attributes.position
  const sx=p('launchSystemRightwardScaleFactor'),sz=p('launchSystemUpwardScaleFactor')
  const unique=new Set()
  const add=(x,z)=>{const key=x+','+z;if(!unique.has(key)){unique.add(key);points.push([x,z])}}
  for(let i=0;i<position.count;i++)add((position.getX(i)+p('adaptiveNutSidewaysOffset'))*sx,(position.getZ(i)+p('adaptiveNutUpwardsOffset'))*sz)
  geometry.dispose()
  const reach=p('launcherMassDriverScrewThreadRadius')+p('adaptiveNutGrapplerMagnetThickness')+p('adaptiveNutGrapplerPadLiftAwayDistance')
  for(const side of [-1,1])for(const dx of [-reach,reach])for(const dz of [-reach,reach])add(side*p('launcherMassDriverScrewSidewaysOffset')+dx,p('launcherMassDriverScrewUpwardsOffset')+dz)
  return circularEnvelope(points,clearance,p('launcherMassDriverBracketRibWidth')/p('launcherMassDriverTubeInnerRadius'))
}

export function recoveryTunnelRadius(params) { return recoveryTunnelEnvelope(params).radius }

export function rampTunnelEnvelope(params) {
  const p=k=>params[k].value,layout=launchSledLayout(params),geometry=createRailWrappingSledGeometry(layout)
  const points=[],unique=new Set(),position=geometry.attributes.position
  const add=(x,z)=>{const key=x+','+z;if(!unique.has(key)){unique.add(key);points.push([x,z])}}
  for(let i=0;i<position.count;i++)add((position.getX(i)+p('launchSledSidewaysOffset'))*p('launchSystemRightwardScaleFactor'),
    (2*layout.vehicleZ-position.getZ(i)+p('launchSledUpwardsOffset'))*p('launchSystemUpwardScaleFactor'))
  geometry.dispose()
  const vehicleScale=p('launchVehicleScaleFactor'),radius=p('launchVehicleRadius')*vehicleScale
  for(let i=0;i<128;i++){const a=2*Math.PI*i/128;add(p('launchVehicleSidewaysOffset')+radius*Math.cos(a),p('launchVehicleUpwardsOffset')+radius*Math.sin(a))}
  for(const [x,z] of launchVehicleFinCrossSection(params))add(p('launchVehicleSidewaysOffset')+x*vehicleScale,p('launchVehicleUpwardsOffset')+z*vehicleScale)
  return circularEnvelope(points,params.launcherRampTubeClearance?.value??.25,p('launcherMassDriverBracketRibWidth')/p('launcherMassDriverTubeInnerRadius'))
}

// measured at the same downrange station.
export function designTubeFork(params, rampCurve, nutCurve, recovery=null, displayScale=1) {
  const radius = params.launcherMassDriverTubeInnerRadius.value
  const start = rampCurve.profile.detach.s
  const splitRadius=radius*displayScale
  const at = s => {
    const u = s / rampCurve.getLength(), v = s / nutCurve.getLength()
    const a = rampCurve.getPointAt(u), b = nutCurve.getPointAt(v)
    return { centre: a.clone().add(b).multiplyScalar(0.5), radius, separation: a.distanceTo(b), pinch:forkPinch(splitRadius,a.distanceTo(b)), split: a.clone().sub(b), a, b }
  }
  let low = start, high = Math.min(rampCurve.getLength(), nutCurve.getLength())
  if (displayScale===1&&at(high).separation < 2 * splitRadius) throw new Error('The nut recovery route does not separate enough to form a tube fork.')
  for (let i = 0; i < 45; i++) {
    const mid = (low + high) / 2
    if (at(mid).separation < 2 * splitRadius) low = mid; else high = mid
  }
  const end = (low + high) / 2
  const rampEnvelope=rampTunnelEnvelope(params)
  const rampRadius=Math.max(rampEnvelope.radius,radius*params.launcherRampTubeRadiusFactor.value)
  const branchRadius = rampRadius
  const branchRadiusAt = s => {
    const u=Math.max(0,Math.min(1,(s-end)/(10*radius))), smooth=u*u*(3-2*u)
    return radius+(branchRadius-radius)*smooth
  }
  const eetRadius=params.elevatedEvacuatedTubeInnerRadius.value
  const rampRadiusAt=s=>rampOutletRadius(s,rampCurve.getLength(),radius,eetRadius,branchRadiusAt(s))
  const nutEnvelope=recoveryTunnelEnvelope(params),nutRadius=nutEnvelope.radius,couplingLength=10*radius
  const marineStart=recovery?.marineStartDistance
  const recoveryRadiusAt=s=>{
    if(marineStart===null||marineStart===undefined)return radius
    const grow=(from,to,a,b)=>{const u=Math.max(0,Math.min(1,(s-a)/(b-a)));return from+(to-from)*u*u*(3-2*u)}
    if(s<end+couplingLength)return grow(radius,nutRadius,end,end+couplingLength)
    if(s<marineStart)return nutRadius
    return grow(nutRadius,radius,marineStart,marineStart+couplingLength)
  }
  const blend=(s,a,b)=>{const u=Math.max(0,Math.min(1,(s-a)/(b-a)));return u*u*(3-2*u)}
  const rampCentreOffsetAt=s=>rampEnvelope.centre*blend(s,end,end+couplingLength)*(1-blend(s,rampCurve.getLength()-couplingLength,rampCurve.getLength()))
  const rampAnchorOffsetAt=s=>params.launchVehicleUpwardsOffset.value*blend(s,end,end+couplingLength)*(1-blend(s,rampCurve.getLength()-couplingLength,rampCurve.getLength()))
  const recoveryAnchorOffsetAt=s=>marineStart===null||marineStart===undefined?0:params.launchVehicleUpwardsOffset.value*blend(s,end,end+couplingLength)*(1-blend(s,marineStart,marineStart+couplingLength))
  const recoveryCentreOffsetAt=s=>marineStart===null||marineStart===undefined?0:nutEnvelope.centre*blend(s,end,end+couplingLength)*(1-blend(s,marineStart,marineStart+couplingLength))
  return { start, end, radius, eetRadius, rampRadius:branchRadius, at, branchRadiusAt,recoveryRadiusAt,rampCentreOffsetAt,recoveryCentreOffsetAt,rampAnchorOffsetAt,recoveryAnchorOffsetAt,
    rampEnvelope,nutEnvelope,
    recoveryTunnelRadius:nutRadius,recoveryCouplingStart:marineStart,recoveryCouplingEnd:marineStart===null||marineStart===undefined?null:marineStart+couplingLength,
    tubeAt: s => s <= start ? { centre: rampCurve.getPointAt(s / rampCurve.getLength()), radius }
      : s < end ? at(s) : { centre: rampCurve.getPointAt(s / rampCurve.getLength()).addScaledVector(rampCurve.getNormalAt(s/rampCurve.getLength()),rampCentreOffsetAt(s)), radius:rampRadiusAt(s),centreOffset:rampCentreOffsetAt(s),anchorOffset:rampAnchorOffsetAt(s) } }
}

// Full train and braking hardware, centred on the reference curve. This is
// physical sizing only; neither the EET nor display exaggeration enters it.
export function centredGroundTubeRadius(params) {
  const ramp=rampTunnelEnvelope(params),nut=recoveryTunnelEnvelope(params)
  return Math.max(ramp.centredRadius,nut.centredRadius)+(params.launcherTunnelClearance?.value??.5)+params.launcherMassDriverBracketRibWidth.value
}
