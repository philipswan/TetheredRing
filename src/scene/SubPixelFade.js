// Fades small objects in by their on-screen size instead of letting them pop into view at a level-of-
// detail threshold. An object smaller than a pixel covers only part of it, so its opacity is
// (pixels / fullPixels)^2 (its share of the pixel's area) until it reaches fullPixels across; a long
// thin part (a rod, a cable) covers a share of each pixel along it in proportion to its width, so it
// passes exponent: 1 and size: its diameter. Opaque
// materials use alpha hashing (dithered, no sorting needed); transparent ones multiply their alpha.
//
//   const material = withSubPixelFade(baseMaterial.clone(), { size: fanDiameter })
//   SubPixelFade.update(camera, viewportHeight)   // once per frame (App.render)
//
// Thin transverse plates (local Y axis) may specify thickness.
//
// Works for InstancedMesh (each instance fades by its own distance) and ordinary meshes (by the
// object's origin). Pair it with a level of detail whose last level stops drawing at minimumPixels(),
// where the object is all but invisible.
import { PixelLOD } from './PixelLOD.js'

export const SubPixelFade = {
  // Shared by every faded material.
  uniforms: { subPixelFadePixelsPerRadian: { value: 1300 }, subPixelFadeOrthographic: { value: 0 } },

  update(camera, viewportHeight) {
    SubPixelFade.uniforms.subPixelFadeOrthographic.value = camera.isOrthographicCamera?1:0
    SubPixelFade.uniforms.subPixelFadePixelsPerRadian.value = camera.projectionMatrix.elements[5] * viewportHeight / 2 / PixelLOD.lodBias
  },

  // On-screen size (px) at which a faded object has the given opacity: below it, it can stop drawing.
  minimumPixels(fullPixels = 1.5, opacity = 0.04, exponent = 2) {
    return fullPixels * opacity ** (1 / exponent)
  },
}

export function withSubPixelFade(material, { size, fullPixels = 1.5, exponent = 2, thickness = null }) {
  if (!material.transparent) material.alphaHash = true
  material.onBeforeCompile = (shader) => {
    shader.uniforms.subPixelFadePixelsPerRadian = SubPixelFade.uniforms.subPixelFadePixelsPerRadian
    shader.uniforms.subPixelFadeOrthographic = SubPixelFade.uniforms.subPixelFadeOrthographic
    shader.uniforms.subPixelFadeSize = { value: size }
    shader.uniforms.subPixelFadeThickness = { value: thickness ?? size }
    shader.uniforms.subPixelFadeFullPixels = { value: fullPixels }
    shader.uniforms.subPixelFadeExponent = { value: exponent }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float subPixelFadePixelsPerRadian;
uniform float subPixelFadeOrthographic;
uniform float subPixelFadeSize;
uniform float subPixelFadeThickness;
uniform float subPixelFadeFullPixels;
uniform float subPixelFadeExponent;
varying float vSubPixelFade;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef USE_INSTANCING
  vec4 subPixelFadeCentre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
#else
  vec4 subPixelFadeCentre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
#endif
  float subPixelFadeWidth = subPixelFadeSize;
  ${thickness === null ? '' : `
#ifdef USE_INSTANCING
  vec3 subPixelFadeAxis = mat3(modelViewMatrix) * mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0);
#else
  vec3 subPixelFadeAxis = mat3(modelViewMatrix) * vec3(0.0, 1.0, 0.0);
#endif
  float endOn = abs(dot(normalize(subPixelFadeAxis), normalize(subPixelFadeCentre.xyz)));
  float edgeOn = sqrt(max(0.0, 1.0 - endOn * endOn));
  subPixelFadeWidth = subPixelFadeThickness * edgeOn + subPixelFadeSize * endOn;
`}
  float subPixelFadeRatio = subPixelFadeWidth * subPixelFadePixelsPerRadian / mix(max(length(subPixelFadeCentre.xyz), 1e-3), 1.0, subPixelFadeOrthographic) / subPixelFadeFullPixels;
  vSubPixelFade = pow(clamp(subPixelFadeRatio, 0.0, 1.0), subPixelFadeExponent);`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vSubPixelFade;`)
      .replace('#include <alphatest_fragment>', `diffuseColor.a *= vSubPixelFade;
#include <alphatest_fragment>`)
  }
  material.customProgramCacheKey = () => `subPixelFade:${size}:${fullPixels}:${exponent}:${thickness}`
  return material
}
