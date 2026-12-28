import assert from 'node:assert/strict'
/* global window */
export default async function({page}) {
  const report=await page.evaluate(()=>{
    const {app}=window.tetheredRing,s=app.shots,sidebar=app.sidebar
    s.pause();s.addKeyframe();s.setKeyframeProps(s.selected,{speed:1});sidebar.syncEditor()
    const row=[...sidebar.editor.children].find(el=>el.textContent.startsWith('Time speed'))
    const select=row.querySelector('select'),number=row.querySelector('input')
    const cases=[]
    for(const value of [5,0,50,5]) {
      select.focus();select.value=String(value)
      const option=select.selectedOptions[0]
      // Model frames arriving while the native dropdown is still focused and
      // before its change event commits the user's selection.
      for(let i=0;i<30;i++)sidebar.syncEditor()
      const during=select.value,sameOption=select.selectedOptions[0]===option
      select.dispatchEvent(new Event('change',{bubbles:true}))
      for(let i=0;i<30;i++)sidebar.syncEditor()
      cases.push({value,during,sameOption,display:select.selectedOptions[0].textContent,
        selected:select.value,stored:s.keyframes[s.selected].speed,numeric:Number(number.value)})
    }
    s.setKeyframeProps(s.selected,{speed:3.75});sidebar.syncEditor()
    return {cases,custom:select.value,customLabel:select.selectedOptions[0].textContent}
  })
  console.log('Keyframe time speed:',JSON.stringify(report))
  for(const c of report.cases) {
    assert.equal(c.during,String(c.value));assert.ok(c.sameOption)
    assert.equal(c.selected,String(c.value));assert.equal(c.stored,c.value);assert.equal(c.numeric,c.value)
    assert.equal(c.display,c.value===0?'frozen':`${c.value}x`)
  }
  assert.equal(report.custom,'3.75');assert.equal(report.customLabel,'3.75x')
}
