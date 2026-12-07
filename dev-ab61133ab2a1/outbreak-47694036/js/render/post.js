// Outbreak post-processing: bloom (glow on shots, lava, crystals, UFO lights) + per-region colour grade + vignette.
// Written by Claude (AI), 6 Dec 2026 (Dennis: "de wereld, belichting, omgeving en achtergrond zijn nogal saai").
// No three.js addons: one MSAA HalfFloat scene target, a bright-pass at 1/2 size, a separable blur at 1/4 and 1/8 size,
// and one composite pass that adds the glow, applies the grade, a soft vignette and the sRGB encode.
//
//   const post = createPost(renderer);
//   post.setSize(w, h, pixelRatio);  post.enabled = true|false;  post.bloom = true|false;
//   post.grade.set(r, g, b);  post.render(scene, camera);
// With enabled = false it renders straight to the screen (exactly the old look).
import * as THREE from 'three';

export const POST = {
  threshold: 1.3,       // linear max-channel where glow starts: lit toon surfaces (even ice) stay below, emissive/hot above
  knee: 0.3,           // soft start of the glow
  strength: 0.75,       // glow added on top
  vignette: 0.28,       // darker corners (0 = off)
  saturation: 1.08,     // a little punchier colours
  contrast: 1.04,
};

const VERT = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function createPost(renderer) {
  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false };
  const scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const half = new THREE.WebGLRenderTarget(4, 4, rtOpts);
  const qa = new THREE.WebGLRenderTarget(4, 4, rtOpts), qb = new THREE.WebGLRenderTarget(4, 4, rtOpts);
  const ea = new THREE.WebGLRenderTarget(4, 4, rtOpts), eb = new THREE.WebGLRenderTarget(4, 4, rtOpts);
  for (const t of [half, qa, qb, ea, eb]) { t.texture.minFilter = t.texture.magFilter = THREE.LinearFilter; t.texture.generateMipmaps = false; }

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const qs = new THREE.Scene(); qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const bright = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTh: { value: POST.threshold }, uKnee: { value: POST.knee }, uTexel: { value: new THREE.Vector2() } },
    vertexShader: VERT,
    fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform float uTh, uKnee; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        // 4-tap box down-sample (anti-flicker), then a soft-knee bright pass
        vec3 c = 0.25 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5,-0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5,-0.5)).rgb
                       + texture2D(tSrc, vUv + uTexel * vec2(-0.5,0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5,0.5)).rgb);
        float l = max(c.r, max(c.g, c.b));
        float s = clamp(l - uTh + uKnee, 0.0, 2.0 * uKnee); s = s * s / (4.0 * uKnee + 1e-4);
        float w = max(s, l - uTh) / max(l, 1e-4);
        gl_FragColor = vec4(min(c * w, vec3(8.0)), 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const blur = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
    vertexShader: VERT,
    fragmentShader: /* glsl */`uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
      void main(){   // 9-tap gaussian with linear-sampling offsets (5 fetches)
        vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
        c += texture2D(tSrc, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
        c += texture2D(tSrc, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
        c += texture2D(tSrc, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
        c += texture2D(tSrc, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const copy = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null } }, vertexShader: VERT,
    fragmentShader: /* glsl */`uniform sampler2D tSrc; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tSrc, vUv); }`,
    depthTest: false, depthWrite: false,
  });
  const comp = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: scene.texture }, tB1: { value: qa.texture }, tB2: { value: ea.texture },
      uBloom: { value: POST.strength }, uGrade: { value: new THREE.Color(1, 1, 1) }, uVig: { value: POST.vignette },
      uSat: { value: POST.saturation }, uCon: { value: POST.contrast }, uAspect: { value: 1 },
      uHeat: { value: 0 }, uTime: { value: 0 },   // 8 Dec: heat shimmer near lava (0 = off)
    },
    vertexShader: VERT,
    fragmentShader: /* glsl */`uniform sampler2D tScene, tB1, tB2; uniform float uBloom, uVig, uSat, uCon, uAspect, uHeat, uTime; uniform vec3 uGrade; varying vec2 vUv;
      vec3 toSRGB(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
      void main(){
        vec2 uv = vUv;
        if (uHeat > 0.001) {   // rising wavy air, strongest low on the screen (the hot ground), none at the top
          float w = uHeat * (1.0 - smoothstep(0.15, 0.75, vUv.y));
          uv.x += w * 0.0022 * sin(vUv.y * 70.0 - uTime * 5.0 + sin(vUv.x * 23.0 + uTime * 1.7) * 2.0);
          uv.y += w * 0.0014 * sin(vUv.x * 55.0 + uTime * 3.1);
        }
        vec3 c = texture2D(tScene, uv).rgb;
        vec3 b = texture2D(tB1, vUv).rgb * 0.6 + texture2D(tB2, vUv).rgb * 0.8;
        c = c * uGrade + b * uBloom;
        vec3 s = toSRGB(c);
        float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
        s = mix(vec3(l), s, uSat);
        s = (s - 0.5) * uCon + 0.5;
        vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
        s *= 1.0 - uVig * smoothstep(0.35, 1.05, length(q));
        gl_FragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });

  let W = 4, H = 4;
  const post = {
    enabled: true,
    bloom: true,
    grade: comp.uniforms.uGrade.value,
    /** 8 Dec: heat shimmer 0..1 (lava) at time t (s). */
    heat(k, t) { comp.uniforms.uHeat.value = Math.max(0, Math.min(1, k || 0)); comp.uniforms.uTime.value = t % 1000; },
    /** Size in CSS px x pixel ratio (same as the renderer's drawing buffer). */
    setSize(w, h, pr) {
      W = Math.max(4, Math.round(w * pr)); H = Math.max(4, Math.round(h * pr));
      scene.setSize(W, H);
      half.setSize(W >> 1, H >> 1);
      qa.setSize(W >> 2, H >> 2); qb.setSize(W >> 2, H >> 2);
      ea.setSize(W >> 3, H >> 3); eb.setSize(W >> 3, H >> 3);
      comp.uniforms.uAspect.value = W / H;
    },
    render(sc, cam) {
      if (!post.enabled) { renderer.setRenderTarget(null); renderer.render(sc, cam); return; }
      const auto = renderer.autoClear;
      renderer.setRenderTarget(scene); renderer.render(sc, cam);
      renderer.autoClear = true;
      if (post.bloom) {
        pass(bright, { tSrc: scene.texture }, half, () => bright.uniforms.uTexel.value.set(1 / W, 1 / H));
        pass(copy, { tSrc: half.texture }, qa);
        pass(blur, { tSrc: qa.texture }, qb, () => blur.uniforms.uDir.value.set(1 / (W >> 2), 0));
        pass(blur, { tSrc: qb.texture }, qa, () => blur.uniforms.uDir.value.set(0, 1 / (H >> 2)));
        pass(copy, { tSrc: qa.texture }, ea);
        pass(blur, { tSrc: ea.texture }, eb, () => blur.uniforms.uDir.value.set(1 / (W >> 3), 0));
        pass(blur, { tSrc: eb.texture }, ea, () => blur.uniforms.uDir.value.set(0, 1 / (H >> 3)));
        comp.uniforms.uBloom.value = POST.strength;
      } else comp.uniforms.uBloom.value = 0;
      pass(comp, null, null);
      renderer.autoClear = auto;
    },
    /** 6 Dec gamefeel: 0 normal .. 1 near death (greyer picture, darker edges). */
    mood(k) {
      k = Math.max(0, Math.min(1, k || 0));
      comp.uniforms.uSat.value = POST.saturation * (1 - 0.6 * k);
      comp.uniforms.uVig.value = POST.vignette + 0.42 * k;
    },
    dispose() { for (const t of [scene, half, qa, qb, ea, eb]) t.dispose(); },
  };
  function pass(mat, tex, target, set) {
    if (tex) for (const k in tex) mat.uniforms[k].value = tex[k];
    if (set) set();
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(qs, qc);
  }
  return post;
}
