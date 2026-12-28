// Existing visual volume per attachment; not structural sizing or a cost estimate.
export const MOORING_ANCHOR_LENGTH=40
export const MOORING_ANCHOR_SIDES=6
export const MOORING_ANCHOR_DIAMETER_SCALE=.25
export function mooringAnchor(base,apex,attachmentCount,{baseVolume=20**3}={}) {
  const up=base.clone().normalize(),clearance=apex.clone().sub(base).dot(up)
  const height=MOORING_ANCHOR_LENGTH,buriedLength=.8*height,exposedHeight=height-buriedLength
  // Keep the common length and burial ratio even in shallow water. Omit an
  // anchor whose exposed head would reach the tube instead of flattening it.
  if(!(clearance>exposedHeight))return null
  const count=Math.max(1,attachmentCount),volume=baseVolume*count*MOORING_ANCHOR_DIAMETER_SCALE**2*(height/20)
  const crossSectionFactor=MOORING_ANCHOR_SIDES*Math.sin(2*Math.PI/MOORING_ANCHOR_SIDES)/2
  const radius=Math.sqrt(volume/(crossSectionFactor*height))
  return {base:base.clone(),bottom:base.clone().addScaledVector(up,-buriedLength),
    position:base.clone().addScaledVector(up,exposedHeight),up,height,radius,volume,
    buriedLength,exposedHeight,attachmentCount:count}
}
