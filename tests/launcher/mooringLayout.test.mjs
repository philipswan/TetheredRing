import test from 'node:test'
import assert from 'node:assert/strict'
import {mooringSpan} from '../../src/launcher/mooringLayout.js'
import {Vector3} from 'three'
import {mooringBranches} from '../../src/launcher/catenary.js'

test('short cables reduce forks without changing the fixed attachment grid',()=>{
  for(const length of [10,100,1000,10000]) {
    let cursor=0,lastLevels=0,points=[]
    while(cursor<1234) {
      const s=mooringSpan(cursor,1234,1000,4,.25,()=>length)
      assert.equal(s.start,cursor);assert.ok(s.end>cursor)
      assert.ok(!s.count||s.attachmentDistances.at(-1)-s.attachmentDistances[0]<=length*.25+1e-8);points.push(...s.attachmentDistances)
      assert.equal(s.count,2**s.levels);lastLevels=Math.max(lastLevels,s.levels);cursor=s.end
    }
    assert.equal(cursor,1234)
    for(let i=1;i<points.length;i++)assert.equal(points[i]-points[i-1],62.5)
    assert.equal(points.length,20)
    if(length<1000)assert.ok(lastLevels<4)
  }
})
test('shallow-water fan branches remain close to the main cable direction',()=>{
  for(const depth of [10,100,1000,5000]) {
    const length=depth*Math.SQRT2,s=mooringSpan(0,10000,1000,4,.25,()=>length)
    const anchor=new Vector3(6371000-depth,0,-depth)
    const apex=new Vector3(6371000,0,0)
    const attachments=Array.from({length:s.count},(_,i)=>apex.clone().add(new Vector3(0,s.attachmentDistances[i]-(s.attachmentDistances[0]+s.attachmentDistances.at(-1))/2,0)))
    const branches=mooringBranches.call({shape:2,cableRadius:1,toLocal:(p,t)=>t.copy(p)},apex,anchor,attachments)
    for(const b of branches) {
      const base=b.basePath,n=base.length-1
      const at=t=>{const x=t*n,i=Math.min(n-1,Math.floor(x));return base[i].clone().lerp(base[i+1],x-i)}
      const direction=at(b.parameters.at(-1)).sub(at(b.parameters[0])).normalize()
      const chord=b.points.at(-1).clone().sub(b.points[0]).normalize()
      assert.ok(chord.angleTo(direction)<15*Math.PI/180)
    }
  }
})


test('attachment positions do not move across changing depths and partial spans',()=>{
 const points=[],levels=[];let cursor=17
 while(cursor<5017){const s=mooringSpan(cursor,5017,1000,4,.25,d=>d<2500?10000:20)
  assert.ok(s.end>cursor);points.push(...s.attachmentDistances);levels.push(s.levels)
  if(s.count)assert.ok(Math.abs(s.tributaryLengths.reduce((a,b)=>a+b,0)-(s.end-s.start))<1e-8)
  cursor=s.end
 }
 assert.ok(levels.includes(4)&&levels.includes(0))
 assert.deepEqual(points,Array.from({length:80},(_,i)=>(i+.5)*62.5))
})

test('route offsets keep the same global grid across section boundaries',()=>{
 const offset=123.45,s=mooringSpan(0,1000,1000,4,.25,()=>20,Infinity,offset)
 assert.equal(s.count,1)
 assert.ok(Math.abs((s.attachmentDistances[0]+offset)/62.5-.5-Math.round((s.attachmentDistances[0]+offset)/62.5-.5))<1e-9)
})
