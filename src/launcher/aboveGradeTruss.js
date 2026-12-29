// Preliminary braced steel trestle: four tubular legs, horizontal ties and X
// bracing on all faces. Members share one section, sized conservatively for
// vertical load, local member buckling and global cantilever-tower Euler buckling.
// The returned member list is the sole source for both material cost and mesh.
export function aboveGradeTruss({height,loadPerMeter,spacing,width,density=7930,yieldStress=250e6,elasticModulus=200e9,safety=2,wallFraction=.02,minDiameter=.05,legBatter=1/12,minimumBaseWidth=0,deckSlope=0,footOffsets=[],foundationWidth=null,topWidth=width}) {
  if(!(height>0&&width>0&&spacing>0))return {mass:0,cost:0,members:[],diameter:0,area:0}
  const baseWidth=foundationWidth??Math.max(minimumBaseWidth,width+2*height*legBatter),batter=(baseWidth-topWidth)/(2*height),legInclination=Math.hypot(1,Math.SQRT2*legBatter)
  const bays=Math.max(1,Math.ceil(height/width)),bay=height/bays
  const legBucklingLength=Math.max(bay*legInclination,...footOffsets.map(Math.abs))
  const inner=1-2*wallFraction,kA=Math.PI/4*(1-inner**2),kI=Math.PI/64*(1-inner**4)
  const force=Math.max(0,loadPerMeter)*spacing*safety
  const deckSpan=spacing/Math.hypot(1,deckSlope)
  const deckDepth=Math.min(height,width,Math.max(1,spacing/8)),deckBays=Math.max(1,Math.ceil(deckSpan/width))
  // Two deck trusses share the span bending moment (M = w L^2 / 8).
  const legForce=Math.max(force/4,force*spacing/(16*deckDepth))*legInclination
  const globalI=force*(2*height)**2/(Math.PI**2*elasticModulus),b=kA*width**2
  const globalDiameter=Math.sqrt(2*globalI/(b+Math.sqrt(b*b+16*kI*globalI)))
  const diameter=Math.max(minDiameter,Math.sqrt(legForce/(yieldStress*kA)),
    (legForce*legBucklingLength**2/(Math.PI**2*elasticModulus*kI))**.25,globalDiameter)
  const area=kA*diameter**2,members=[]
  const corners=[[-topWidth/2,-topWidth/2],[topWidth/2,-topWidth/2],[topWidth/2,topWidth/2],[-topWidth/2,topWidth/2]]
  // Keep the deck width; splay the four tower legs toward the foundations.
  const point=(i,y)=>{const scale=(topWidth+2*(height-y)*batter)/topWidth;const z=corners[i][1]*scale;return [corners[i][0]*scale,y+corners[i][1]*deckSlope*y/height,z]}
  for(let i=0;i<4;i++)members.push({from:point(i,0),to:point(i,height)})
  for(let level=0;level<=bays;level++)for(let i=0;i<4;i++)members.push({from:point(i,level*bay),to:point((i+1)%4,level*bay)})
  for(let level=0;level<bays;level++)for(let i=0;i<4;i++){
    const j=(i+1)%4
    members.push({from:point(i,level*bay),to:point(j,(level+1)*bay)},{from:point(j,level*bay),to:point(i,(level+1)*bay)})
  }
  // Keep the lowest bracing ring above the highest ground. Vertical leg
  // extensions connect that ring to individual, equally exposed pile heads.
  for(let i=0;i<4;i++)if(footOffsets[i]<0){const top=point(i,0);members.push({from:[top[0],footOffsets[i],top[2]],to:top})}
  const towerMemberCount=members.length
  // Simplified Lethbridge-style girder deck between braced towers.
  for(const side of [-1,1])for(let i=0;i<deckBays;i++){
    const z0=-deckSpan/2+i*deckSpan/deckBays,z1=z0+deckSpan/deckBays,x=side*topWidth/2
    const a=[x,height+z0*deckSlope,z0],b=[x,height+z1*deckSlope,z1],c=[x,height-deckDepth+z0*deckSlope,z0],d=[x,height-deckDepth+z1*deckSlope,z1]
    members.push({from:a,to:b},{from:c,to:d},{from:a,to:c},{from:i%2?a:c,to:i%2?d:b})
    if(i===deckBays-1)members.push({from:b,to:d})
  }
  let length=0
  for(const m of members)length+=Math.hypot(...m.to.map((v,i)=>v-m.from[i]))
  return {members,diameter,area,length,mass:length*area*density,height,width,topWidth,baseWidth,legBatter:batter,deckSlope,towerMemberCount,bays}
}
