import assert from 'node:assert/strict'
/* global window */
// Run with preset=toMarsHawaii at the smoke harness default 1280x720 viewport.
// The old atmosphere-fill cutoff and finite ocean disc made broad, sharp rings.
export default async function({page,screenshot}) {
  await page.waitForFunction(()=>window.tetheredRing?.app,{timeout:240000})
  const result=await page.evaluate(()=>{
    const a=window.tetheredRing.app
    a.renderer.setAnimationLoop(null);a.shots.pause();a.shots.setViewMode('free');a.camera.stopTracking()
    a.store.set('oceanSurfaceOpacity',.36);a.store.set('earthTextureOpacity',.9);a.store.derive()
    a.applyOceanSettings(a.d);a.planet.setOpacity(.9)
    a.shots.jumpToSimTime(205.9665);a.step(0)
    a.camera.setState({position:[-2874773.507,2163789.964,-5329571.279],target:[-2874842.985,2163886.164,-5329440.241],up:[-.416914,.337003,-.844163],orbitUp:[-.416914,.337003,-.844163],fov:45})
    a.sidebar.setCollapsed(true);a.gui.gui.hide();a.render()
    const gl=a.renderer.getContext(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,columns=[]
    for(const fraction of [.15625,.3125,.46875]) {
      const pixels=new Uint8Array(h*4);gl.readPixels(Math.round(w*fraction),0,1,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      let maxJump=0
      for(let y=Math.round(h*265/720);y<Math.round(h*345/720);y++)for(let c=0;c<3;c++) {
        const row=h-1-y
        maxJump=Math.max(maxJump,Math.abs(pixels[row*4+c]-pixels[(row+1)*4+c]))
      }
      columns.push(maxJump)
    }
    return {columns}
  })
  console.log('Transparent horizon pixel jumps:',result)
  assert.ok(result.columns.every(jump=>jump<=8),'horizon fill boundaries must blend without broad sharp bands')
  await screenshot('horizon')
}
