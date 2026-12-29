// Default output describes physical sections, not implementation diagnostics.
export function sectionEngineeringRows({construction,moorings,concrete}) {
  const rows=[]
  const add=(label,value,units)=>rows.push({label,value,units})
  for(const [key,name] of [['massDriver','Acceleration'],['ramp','Ramp'],['recovery','Recovery']]) {
    const c=construction[key],m=moorings[key],wall=concrete[key]
    if(!c)continue
    if(c.underwaterLength>0) {
      const prefix='Submerged '+name+' Section'
      add(prefix+' Length',c.underwaterLength,'m')
      if(c.submergedSupportMass>0){add(prefix+' Steel Trestle Mass',c.submergedSupportMass,'kg');add(prefix+' Steel Trestle Cost',c.submergedSupportCost,'USD')}
      if(wall?.mass>0){add(prefix+' Concrete Wall Mass',wall.mass,'kg');add(prefix+' Concrete Wall Material Cost',wall.cost,'USD')}
      if(m?.mass>0){add(prefix+' Mooring Line Mass',m.mass,'kg');add(prefix+' Mooring Material Cost',m.cost,'USD')}
      if(m?.maxUpliftPerMeter>0)add(prefix+' Peak Empty-Tube Uplift',m.maxUpliftPerMeter,'N/m')
      if(m?.loadedTargetMissedLength>1)add(prefix+' Loaded Buoyancy Target Unmet Length',m.loadedTargetMissedLength,'m')
      const uncosted=(m?.unknownLength??0)+(m?.unusableLength??0)
      if(uncosted>1)add(prefix+' Uncosted Mooring Length',uncosted,'m')
    }
    if(c.tunnelLength>0){const prefix='Underground '+name+' Section';add(prefix+' Length',c.tunnelLength,'m');add(prefix+' Tunnelling Cost',c.tunnelCost,'USD')}
    if(c.aboveGradeLength>0){const prefix='Above Grade '+name+' Section';add(prefix+' Length',c.aboveGradeLength,'m');add(prefix+' Steel Truss Mass',c.aboveGradeSupportMass??c.supportMass,'kg');add(prefix+' Steel Truss Material Cost',c.aboveGradeSupportCost??c.supportCost,'USD')}
    if(c.unknownLength>0)add(name+' Section Unclassified Length',c.unknownLength,'m')
  }
  return rows
}
