import test from 'node:test'
import assert from 'node:assert/strict'
import {OrthographicCamera,PerspectiveCamera,MeshBasicMaterial} from 'three'
import {PixelLOD} from '../../src/scene/PixelLOD.js'
import {SubPixelFade,withSubPixelFade} from '../../src/scene/SubPixelFade.js'
test('orthographic production LOD measures pixel size independently of distance',()=>{
 const camera=new OrthographicCamera(-10,10,10,-10,.1,10000),lod=new PixelLOD(2)
 camera.updateProjectionMatrix();camera.updateMatrixWorld();lod.position.z=-10;lod.updateMatrixWorld()
 const near=lod.pixelsFor(camera);lod.position.z=-1000;lod.updateMatrixWorld()
 assert.equal(lod.pixelsFor(camera),near)
 const perspective=new PerspectiveCamera(45,1,.1,10000);perspective.updateMatrixWorld()
 const far=lod.pixelsFor(perspective);lod.position.z=-10;lod.updateMatrixWorld()
 assert.ok(lod.pixelsFor(perspective)>far*99)
 SubPixelFade.update(camera,720);assert.equal(SubPixelFade.uniforms.subPixelFadeOrthographic.value,1)
 const material=withSubPixelFade(new MeshBasicMaterial(),{size:.1}),shader={uniforms:{},vertexShader:'#include <common>\n#include <project_vertex>',fragmentShader:'#include <common>\n#include <alphatest_fragment>'}
 material.onBeforeCompile(shader)
 assert.equal(shader.uniforms.subPixelFadeOrthographic,SubPixelFade.uniforms.subPixelFadeOrthographic)
 SubPixelFade.update(perspective,720);assert.equal(SubPixelFade.uniforms.subPixelFadeOrthographic.value,0)
})
