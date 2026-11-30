import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Focus on the motor. The bow and foreground swells fall gently outside the
// focus plane, while short-range occlusion gives the hardware and seats weight.
export function createLens(renderer, camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: Math.min(4, renderer.capabilities.maxSamples),
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
  });
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      image: {value: target.texture}, depth: {value: target.depthTexture},
      texel: {value: new THREE.Vector2()},
      viewScale: {value: new THREE.Vector2()},
      clipRange: {value: new THREE.Vector2(camera.near, camera.far)},
      filmTime: {value: 0}, focusDistance: {value: 7.25},
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D image, depth;
      uniform vec2 texel, viewScale, clipRange;
      uniform float filmTime, focusDistance;
      float distanceToEye(vec2 uv) {
        float d = texture2D(depth, uv).r;
        return clipRange.x * clipRange.y / (clipRange.y - d * (clipRange.y - clipRange.x));
      }
      vec3 eyePoint(vec2 uv) {
        float z = distanceToEye(uv);
        return vec3((2. * uv - 1.) * viewScale * z, -z);
      }
      float contactShadow(vec3 p, vec3 n) {
        vec2 stepUV = .5 * .36 / (viewScale * -p.z);
        float total = 0.;
        vec2 direction = vec2(.995, .100);
        for (int i = 0; i < 12; i++) {
          float radius = (float(i) + .8) / 12.;
          vec3 delta = eyePoint(vUv + direction * stepUV * radius) - p;
          float d = max(.0005, length(delta));
          total += max(dot(n, delta / d) - .12, 0.) * (1. - smoothstep(.05, .55, d));
          direction = mat2(-.7374, .6755, -.6755, -.7374) * direction;
        }
        return 1. - min(.60, total * .175);
      }
      void main() {
        vec3 p = eyePoint(vUv);
        vec3 n = normalize(cross(dFdx(p), dFdy(p)));
        float range = -p.z;
        float ao = 1.;
        if (range < 16.) ao = contactShadow(p, n);
        // Set focus in the aft half. Blur falls on the near face of a swell
        // and on the bow together, independent of the device pixel ratio.
        float coc = clamp(abs(1. - focusDistance / range) * 4.7, .43, 2.6);
        coc *= (1. / texel.y) / 720.;
        vec2 radius = texel * coc;
        vec3 rgb = texture2D(image, vUv).rgb * .32;
        rgb += texture2D(image,vUv+radius*vec2(.92,.38)).rgb * .17;
        rgb += texture2D(image,vUv+radius*vec2(-.38,.92)).rgb * .17;
        rgb += texture2D(image,vUv+radius*vec2(-.92,-.38)).rgb * .17;
        rgb += texture2D(image,vUv+radius*vec2(.38,-.92)).rgb * .17;
        rgb *= ao;
        float y = dot(rgb, vec3(.2126,.7152,.0722));
        // Retain the cold blue glints without lifting the oil-dark troughs.
        rgb *= mix(.64, 1., smoothstep(.002,.095,y));
        float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + floor(filmTime * 15.),
                            vec2(.06711056,.00583715)))) - .5;
        rgb += grain * (.0002 + .006 * sqrt(max(y,0.)));
        gl_FragColor = vec4(max(rgb, .0),1.);
        #include <colorspace_fragment>
      }
    `,
  });
  const quad = new FullScreenQuad(material);
  return {
    resize() {
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      target.setSize(size.x, size.y);
      material.uniforms.texel.value.set(1 / size.x, 1 / size.y);
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      material.uniforms.viewScale.value.set(halfHeight * camera.aspect, halfHeight);
    },
    render(scene, time, focusDistance = 7.25) {
      material.uniforms.filmTime.value = time;
      material.uniforms.focusDistance.value = focusDistance;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      quad.render(renderer);
    },
  };
}
