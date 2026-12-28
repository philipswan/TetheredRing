import * as THREE from 'three'
import glowTubeVertexShader from '../shaders/glowTube.vert.glsl?raw'
import glowTubeFragmentShader from '../shaders/glowTube.frag.glsl?raw'

// Materials for light without a surface (the launch vehicles' plasma and exhaust), tested against the
// scene's depth but not writing it. Shared by every object that uses them.
//
// The light is added to what is behind it by screen blending, src + dst (1 - src). The canvas holds
// sRGB-encoded colours, so plain addition of the (encoded) light would brighten a bright background,
// such as sunlit cloud, far more than adding the same light in linear terms does; screening keeps a
// faint glow faint over it, and is plain addition over the dark.
const screen = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcColorFactor,
}

let glowTube = null

// GlowTube (src/scene/GlowTube.js): drawn on the bounding tube's far side only. Set
// uniforms.glowPixelAngle (radians per drawing-buffer pixel) before drawing.
export function glowTubeMaterial() {
  if (glowTube) return glowTube
  glowTube = new THREE.ShaderMaterial({
    name: 'glowTube',
    uniforms: { glowPixelAngle: { value: 0 }, glowDisplayIntensity: { value: 1 }, glowHeadLength: { value: 0 }, glowHeadBoost: { value: 0 }, glowClipPlane: { value: new THREE.Vector4(0, 0, 0, 1) } },
    vertexShader: glowTubeVertexShader,
    fragmentShader: glowTubeFragmentShader,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    ...screen,
  })
  const parentToView = new THREE.Matrix4(), viewPlane = new THREE.Plane()
  glowTube.onBeforeRender = (_renderer, _scene, camera, _geometry, tube) => {
    glowTube.uniforms.glowDisplayIntensity.value = tube.displayIntensity ?? 1
    glowTube.uniforms.glowHeadLength.value = tube.displayHeadLength ?? 0
    glowTube.uniforms.glowHeadBoost.value = tube.displayHeadBoost ?? 0
    const uniform = glowTube.uniforms.glowClipPlane.value
    if (tube.clipPlane) {
      parentToView.multiplyMatrices(camera.matrixWorldInverse, tube.parent.matrixWorld)
      viewPlane.copy(tube.clipPlane).applyMatrix4(parentToView)
      uniform.set(...viewPlane.normal, viewPlane.constant)
    } else {
      uniform.set(0, 0, 0, 1)
    }
    glowTube.uniformsNeedUpdate = true
  }
  glowTube.userData.keep = true
  return glowTube
}
