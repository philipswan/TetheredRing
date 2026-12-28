// Attachment points stay on one fixed grid. Shallow water changes only how
// many consecutive points share an anchor fan, down to a single unforked line.
export function mooringSpan(start,limit,maxSpacing,maxLevels,spanPerLength,cableLengthAt,maxFanWidth=Infinity,gridOffset=0) {
  const pitch=maxSpacing/2**maxLevels
  const first=Math.ceil((start+gridOffset)/pitch-.5-1e-9),last=Math.ceil((limit+gridOffset)/pitch-.5-1e-9)
  const available=Math.max(0,last-first)
  if(!available)return {start,end:limit,levels:0,count:0,attachmentDistances:[],tributaryLengths:[]}
  let levels=Math.min(maxLevels,Math.floor(Math.log2(available)))
  for(;levels>0;levels--) {
    const count=2**levels,a=(first+.5)*pitch-gridOffset,b=(first+count-.5)*pitch-gridOffset
    const lengths=[a,(a+b)/2,b].map(s=>cableLengthAt(s,count)).filter(x=>Number.isFinite(x)&&x>0)
    const widthLimit=Math.min(maxFanWidth,lengths.length?spanPerLength*Math.min(...lengths):Infinity)
    if(b-a<=widthLimit+1e-6)break
  }
  const count=2**levels,end=Math.min(limit,(first+count)*pitch-gridOffset)
  const attachmentDistances=Array.from({length:count},(_,i)=>(first+i+.5)*pitch-gridOffset)
  const tributaryLengths=attachmentDistances.map((_,i)=>Math.max(0,Math.min(end,(first+i+1)*pitch-gridOffset)-(i===0?start:(first+i)*pitch-gridOffset)))
  return {start,end,levels,count,attachmentDistances,tributaryLengths}
}
