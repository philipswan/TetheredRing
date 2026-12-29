import {Shape,Path,Vector2} from 'three'

// Round the feature junctions identified by createShape. Sampled arc vertices
// are not physical corners, regardless of the rendering detail level.
export function filletBracketShapes(shapes,radius,corners=[],segmentsPerQuarter=8) {
  if(!(radius>0))return {shapes,fillets:[]}
  const ring=path=>{
    const points=path.getPoints(1).map(p=>p.toArray())
    if(points.length && points[0][0]===points.at(-1)[0] && points[0][1]===points.at(-1)[1])points.pop()
    return [...points,points[0]]
  }
  const polygons=shapes.map(s=>[ring(s),...s.holes.map(ring)])
  const fillets=[]
  const rounded=coordinates=>{
    const points=coordinates.slice(0,-1).map(p=>new Vector2(...p)),n=points.length
    const lengths=points.map((p,i)=>p.distanceTo(points[(i+1)%n])),stations=[0]
    for(const length of lengths)stations.push(stations.at(-1)+length)
    const perimeter=stations.at(-1),mod=i=>(i%n+n)%n
    const edge=i=>{
      const j=mod(i),p=points[j],length=lengths[j],d=points[(j+1)%n].clone().sub(p).divideScalar(length)
      return {p,d,length,station:stations[j]+Math.floor(i/n)*perimeter}
    }
    const cuts=[]
    for(let i=0;i<n;i++){
      const p=points[i],incoming=edge(i-1).d,outgoing=edge(i).d
      const turn=Math.atan2(incoming.cross(outgoing),incoming.dot(outgoing))
      if(!corners.some(c=>p.distanceTo(c)<1e-8)||Math.abs(turn)<1e-8)continue
      const sign=Math.sign(turn),limit=2*radius*(1+Math.tan(Math.abs(turn)/2)),options=[]
      // Tangency may cross a sampled-circle vertex. Walk to its next edge
      // instead of silently shrinking the requested physical fillet radius.
      for(let back=0;back<Math.min(n,24);back++){
        const a=edge(i-1-back)
        if(stations[i]-(a.station+a.length)>limit)break
        for(let ahead=0;ahead<Math.min(n,24);ahead++){
          const b=edge(i+ahead)
          if(b.station-stations[i]>limit)break
          const normalA=new Vector2(-a.d.y,a.d.x),normalB=new Vector2(-b.d.y,b.d.x)
          const cross=a.d.cross(b.d);if(Math.abs(cross)<1e-10)continue
          const oa=a.p.clone().addScaledVector(normalA,sign*radius),ob=b.p.clone().addScaledVector(normalB,sign*radius)
          const centre=oa.clone().addScaledVector(a.d,ob.clone().sub(oa).cross(b.d)/cross)
          const start=centre.clone().addScaledVector(normalA,-sign*radius),end=centre.clone().addScaledVector(normalB,-sign*radius)
          const ta=start.clone().sub(a.p).dot(a.d),tb=end.clone().sub(b.p).dot(b.d)
          if(ta< -1e-8||ta>a.length+1e-8||tb< -1e-8||tb>b.length+1e-8)continue
          const from=a.station+ta,to=b.station+tb
          if(from>stations[i]+1e-8||to<stations[i]-1e-8)continue
          const ra=start.clone().sub(centre),rb=end.clone().sub(centre)
          let delta=Math.atan2(ra.cross(rb),ra.dot(rb));if(delta*sign<0)delta+=sign*2*Math.PI
          if(Math.abs(delta)>Math.PI+1e-8)continue
          options.push({from,to,start,end,centre,delta,corner:p})
        }
      }
      options.sort((a,b)=>(a.to-a.from)-(b.to-b.from))
      if(!options.length)throw new Error(`A ${radius} m bracket fillet does not fit at (${p.x}, ${p.y}).`)
      cuts.push(options[0])
    }
    const intervals=cuts.flatMap(c=>[-perimeter,0,perimeter].map(offset=>({from:c.from+offset,to:c.to+offset}))).sort((a,b)=>a.from-b.from)
    for(let i=1;i<intervals.length;i++)if(intervals[i].from<intervals[i-1].to-1e-7)throw new Error('Adjacent bracket fillets overlap at the requested radius.')
    const events=points.flatMap((p,i)=>intervals.some(c=>stations[i]>c.from-1e-8&&stations[i]<c.to+1e-8)?[]:[{station:stations[i],points:[p]}])
    for(const c of cuts){
      const angle=Math.atan2(c.start.y-c.centre.y,c.start.x-c.centre.x),count=Math.max(2,Math.ceil(Math.abs(c.delta)/(Math.PI/2)*segmentsPerQuarter))
      const arc=Array.from({length:count+1},(_,k)=>new Vector2(c.centre.x+radius*Math.cos(angle+c.delta*k/count),c.centre.y+radius*Math.sin(angle+c.delta*k/count)))
      arc[0]=c.start;arc[count]=c.end
      events.push({station:(c.from%perimeter+perimeter)%perimeter,points:arc})
      fillets.push({radius,centre:c.centre.toArray(),corner:c.corner.toArray(),start:c.start.toArray(),end:c.end.toArray()})
    }
    return events.sort((a,b)=>a.station-b.station).flatMap(e=>e.points)
  }
  const result=polygons.map(([outer,...holes])=>{
    const shape=new Shape(rounded(outer));shape.closePath()
    shape.holes=holes.map(h=>{const path=new Path(rounded(h));path.closePath();return path})
    return shape
  })
  return {shapes:result,fillets}
}
