// Return distance decreases along the outbound track. The motor supplies the
// configured acceleration until cutoff speed, then switches off for the coast.
// Braking begins exactly at the ramp top, with the outbound EET brake force/mass.
export function poweredSledReturnProfile({startDistance,rampTopDistance,rampStartDistance,radiusAt,mu,
  brakeAcceleration,motorAcceleration=10,cutoffSpeed=100,dragFactor=0,step=0.1}) {
  if(!(startDistance>rampTopDistance&&rampTopDistance>rampStartDistance&&brakeAcceleration>0&&
    motorAcceleration>0&&cutoffSpeed>0&&dragFactor>=0&&step>0))throw new Error('Invalid powered sled return parameters.')
  const count=8192,spacing=(startDistance-rampStartDistance)/count
  const radii=Array.from({length:count+1},(_,i)=>radiusAt(rampStartDistance+i*spacing))
  const gravity=radii.map((r,i)=>mu/(r*r)*(radii[Math.min(count,i+1)]-radii[Math.max(0,i-1)])/
    ((i===0||i===count?1:2)*spacing))
  const downhill=s=>{
    const u=Math.max(0,Math.min(count,(s-rampStartDistance)/spacing)),i=Math.min(count-1,Math.floor(u))
    return gravity[i]+(gravity[i+1]-gravity[i])*(u-i)
  }
  let s=startDistance,v=0,t=0,phase='motor',motorEndTime=null,brakingStartTime=null,brakingEntrySpeed=null
  const samples=[{t,s,v}]
  // Maglev magnetic friction is currently zero. Update this when measured or
  // design data for the maglev track's magnetic friction becomes available.
  const acceleration=(s,v)=>downhill(s)-dragFactor*v*v+(phase==='motor'?motorAcceleration:phase==='brake'?-brakeAcceleration:0)
  const advance=h=>{
    const a1=acceleration(s,v),v2=v+h*a1/2,s2=s-h*v/2
    const a2=acceleration(s2,v2),v3=v+h*a2/2,s3=s-h*v2/2
    const a3=acceleration(s3,v3),v4=v+h*a3,s4=s-h*v3
    const a4=acceleration(s4,v4)
    return {s:s-h*(v+2*v2+2*v3+v4)/6,v:v+h*(a1+2*a2+2*a3+a4)/6}
  }
  while(t<100000) {
    let h=step,next=advance(h)
    const hitTop=phase!=='brake'&&next.s<=rampTopDistance
    const hitCutoff=phase==='motor'&&next.v>=cutoffSpeed
    const hitStop=phase==='brake'&&next.v<=0
    if(hitTop||hitCutoff||hitStop) {
      const eventTime=predicate=>{
        let lo=0,hi=step
        for(let i=0;i<40;i++){const mid=(lo+hi)/2;if(predicate(advance(mid)))hi=mid;else lo=mid}
        return (lo+hi)/2
      }
      h=Math.min(hitTop?eventTime(p=>p.s<=rampTopDistance):Infinity,
        hitCutoff?eventTime(p=>p.v>=cutoffSpeed):Infinity,hitStop?eventTime(p=>p.v<=0):Infinity)
      next=advance(h)
    }
    s=next.s;v=next.v;t+=h
    if(s<rampStartDistance-1e-5)throw new Error('The returning launch sled does not stop on the ramp. Extend the ramp or increase return braking force.')
    if(v<0&&phase!=='brake')throw new Error('The return motor cannot move the launch sled back toward the ramp.')
    if(phase!=='brake'&&s<=rampTopDistance+1e-7) {
      s=rampTopDistance;motorEndTime??=t;phase='brake';brakingStartTime=t;brakingEntrySpeed=v
    } else if(phase==='motor'&&v>=cutoffSpeed-1e-8) {
      v=cutoffSpeed;motorEndTime=t;phase='coast'
    }
    if(phase==='brake'&&v<=1e-8){v=0;samples.push({t,s,v});break}
    samples.push({t,s,v})
  }
  if(v!==0)throw new Error('The powered sled return did not finish within its time limit.')
  const endDistance=s,duration=t
  const atTime=time=>{
    if(time<=0)return samples[0]
    if(time>=duration)return samples.at(-1)
    let lo=0,hi=samples.length-1
    while(hi-lo>1){const mid=(lo+hi)>>1;if(samples[mid].t<=time)lo=mid;else hi=mid}
    const a=samples[lo],b=samples[hi],h=b.t-a.t,u=(time-a.t)/h
    // Cubic Hermite distance preserves velocity across the motor/coast/brake joins.
    const delta=b.s-a.s,c1=-a.v*h,c2=3*delta+(2*a.v+b.v)*h,c3=-2*delta-(a.v+b.v)*h
    return {s:a.s+u*(c1+u*(c2+u*c3)),v:Math.max(0,-(c1+u*(2*c2+3*u*c3))/h)}
  }
  return {duration,endDistance,brakingStartDistance:rampTopDistance,brakingEntrySpeed,
    brakingDeceleration:brakeAcceleration,brakingDistance:rampTopDistance-endDistance,
    accelerationDuration:motorEndTime,coastDuration:brakingStartTime,
    freeCoastDuration:brakingStartTime-motorEndTime,brakingDuration:duration-brakingStartTime,
    samples,distanceAt:time=>atTime(time).s,speedAt:time=>atTime(time).v}
}
