import * as THREE from 'three';
import skylightUrl from './skiff-skylight.bin?url';

// Each probe stores the fraction of the overcast sky visible through the actual
// hull and motor, integrated along 96 upward rays. The grid is in boat space.
export function createSkiffSkylight(boat) {
  const texture = new THREE.Data3DTexture(new Uint8Array(32 * 26 * 90).fill(255), 32, 26, 90);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  new THREE.FileLoader().setResponseType('arraybuffer').load(skylightUrl, bytes => {
    texture.image.data.set(new Uint8Array(bytes));
    texture.needsUpdate = true;
  });

  const worldToBoat = new THREE.Matrix4();
  const materials = new Map();
  function shade(source) {
    if (!source.isMeshStandardMaterial) return source;
    if (materials.has(source)) return materials.get(source);
    // Some fittings share a material with the stationary mooring post.
    const material = source.clone();
    material.onBeforeCompile = shader => {
      shader.uniforms.worldToBoat = {value: worldToBoat};
      shader.uniforms.skiffSky = {value: texture};
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform mat4 worldToBoat;
          varying vec3 vSkyProbe;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          mat4 modelToBoat = worldToBoat * modelMatrix;
          vec3 localPoint = (modelToBoat * vec4(transformed, 1.)).xyz;
          vec3 localNormal = mat3(worldToBoat) * transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);
          vSkyProbe = (localPoint + .052 * localNormal - vec3(-1.04, -.34, -2.54))
                    / vec3(2.08, 1.68, 5.82);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform highp sampler3D skiffSky;
          varying vec3 vSkyProbe;`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          float skyVisibility = texture(skiffSky, vSkyProbe).r;
          reflectedLight.indirectDiffuse *= mix(.18, 1., skyVisibility);
          reflectedLight.indirectSpecular *= mix(.32, 1., skyVisibility);`);
    };
    materials.set(source, material);
    return material;
  }
  boat.traverse(part => {
    if (part.isMesh) part.material = Array.isArray(part.material) ? part.material.map(shade) : shade(part.material);
  });
  return () => { worldToBoat.copy(boat.matrixWorld).invert(); };
}
