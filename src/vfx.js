import * as THREE from 'three';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Pass 1: HDR Selective Bright-Pass Extract (soft threshold knee so daytime road stays crisp)
const BRIGHT_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform float uThreshold;

  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float br = max(c.r, max(c.g, c.b));
    float knee = 0.35;
    float soft = br - uThreshold + knee;
    soft = clamp(soft, 0.0, 2.0 * knee);
    soft = (soft * soft) / (4.0 * knee + 0.0001);
    float contrib = max(soft, br - uThreshold) / max(br, 0.0001);
    gl_FragColor = vec4(c * max(contrib, 0.0), 1.0);
  }
`;

// Pass 2/3: Separable 9-tap Gaussian Blur for smooth mobile-friendly HDR Bloom
const BLUR_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform vec2 uDirection;

  void main() {
    vec2 stepUv = uTexelSize * uDirection;
    vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
    sum += texture2D(tDiffuse, vUv + stepUv * 1.384615).rgb * 0.316216;
    sum += texture2D(tDiffuse, vUv - stepUv * 1.384615).rgb * 0.316216;
    sum += texture2D(tDiffuse, vUv + stepUv * 3.230769).rgb * 0.070270;
    sum += texture2D(tDiffuse, vUv - stepUv * 3.230769).rgb * 0.070270;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

// Pass 3b: Screen-Space Volumetric Sunbeams (Crepuscular God Rays radiating past buildings/bridge/palms)
const GODRAY_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D tDiffuse;
  uniform vec2 uSunScreen;
  uniform float uDensity;
  uniform float uWeight;
  uniform float uDecay;
  uniform float uExposure;

  void main() {
    vec2 texCoord = vUv;
    vec2 deltaTexCoord = (texCoord - uSunScreen) * (1.0 / 24.0) * uDensity;
    vec3 accum = vec3(0.0);
    float illumDecay = 1.0;

    for (int i = 0; i < 24; i++) {
      texCoord -= deltaTexCoord;
      vec2 clamped = clamp(texCoord, vec2(0.002), vec2(0.998));
      vec3 samp = texture2D(tDiffuse, clamped).rgb;
      accum += samp * illumDecay * uWeight;
      illumDecay *= uDecay;
    }

    gl_FragColor = vec4(accum * uExposure, 1.0);
  }
`;

// Pass 4: Final Cinematic Composite
// - HDR Selective Bloom add + Volumetric God Rays
// - Dynamic Radial Motion Blur + Subtle Chromatic Edge Pulse on high speed / Nitro
// - Exhaust Heat Shimmer behind tailpipes
// - Solar Anamorphic Lens Flare & Ghosts over ocean/sky
// - ACES Filmic Tone Mapping + Vignette + sRGB encoding
const COMPOSITE_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;

  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform sampler2D tGodRays;
  uniform float uBloomStrength;
  uniform float uGodRayStrength;
  uniform float uMotionBlur;
  uniform float uSpeedLines;
  uniform float uHeatShimmer;
  uniform float uTime;
  uniform float uExposure;
  uniform vec2 uSunScreen;
  uniform float uSunFlareVis;
  uniform float uSunsetFactor;
  uniform float uAspect;
  uniform float uBustRed;

  vec3 acesToneMap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec2 uv = vUv;

    // 1. Subtle Exhaust Heat Shimmer localized behind the car tailpipes (lower-center frame)
    if (uHeatShimmer > 0.01) {
      vec2 exhaustCenter = vec2(0.5, 0.28);
      vec2 dEx = (uv - exhaustCenter) * vec2(uAspect, 1.0);
      float exMask = exp(-dot(dEx, dEx) * 26.0) * uHeatShimmer;
      uv.x += sin(uv.y * 95.0 - uTime * 34.0) * 0.0028 * exMask;
      uv.y += cos(uv.x * 80.0 - uTime * 28.0) * 0.0022 * exMask;
    }

    // 2. Dynamic Radial Motion Blur & subtle Nitro chromatic split
    vec3 sceneCol;
    if (uMotionBlur > 0.015) {
      vec2 dir = uv - vec2(0.5, 0.48);
      float distFromCenter = length(dir);
      vec2 stepDir = dir * (uMotionBlur * 0.030 * smoothstep(0.14, 0.72, distFromCenter));
      vec3 acc = vec3(0.0);
      acc += texture2D(tScene, uv).rgb * 0.34;
      acc += texture2D(tScene, uv - stepDir * 0.45).rgb * 0.26;
      acc += texture2D(tScene, uv - stepDir * 0.90).rgb * 0.22;
      acc += texture2D(tScene, uv - stepDir * 1.45).rgb * 0.18;
      float rCh = texture2D(tScene, uv + stepDir * 0.35).r;
      float bCh = texture2D(tScene, uv - stepDir * 0.35).b;
      sceneCol = mix(acc, vec3(rCh, acc.g, bCh), clamp(uMotionBlur * 0.38, 0.0, 0.34));
    } else {
      sceneCol = texture2D(tScene, uv).rgb;
    }

    // 3. Add HDR Selective Bloom + Volumetric Daytime/Sunset God Rays
    vec3 bloomCol = texture2D(tBloom, vUv).rgb * uBloomStrength;
    vec3 color = sceneCol + bloomCol;
    if (uGodRayStrength > 0.005) {
      vec3 rayTint = mix(vec3(1.04, 0.94, 0.78), vec3(1.22, 0.68, 0.34), uSunsetFactor);
      vec3 raysCol = texture2D(tGodRays, vUv).rgb * rayTint;
      color += raysCol * uGodRayStrength;
    }

    // 4. Cinematic Solar Lens Flare & Warm Sunset Sun Glare
    if (uSunFlareVis > 0.01) {
      vec2 sunDelta = (vUv - uSunScreen) * vec2(uAspect, 1.0);
      float sunDist = length(sunDelta);
      vec3 glareTint = mix(vec3(1.0, 0.88, 0.62), vec3(1.25, 0.64, 0.26), uSunsetFactor);
      vec3 flare = glareTint * exp(-sunDist * (4.4 - uSunsetFactor * 1.4)) * (0.30 + uSunsetFactor * 0.26);
      float streak = exp(-abs(sunDelta.y) * 52.0) * exp(-abs(sunDelta.x) * 1.85);
      flare += glareTint * streak * (0.26 + uSunsetFactor * 0.22);
      vec2 ghost1 = vec2(1.0) - uSunScreen;
      vec2 g1d = (vUv - mix(uSunScreen, ghost1, 0.58)) * vec2(uAspect, 1.0);
      flare += vec3(0.45, 0.85, 1.0) * smoothstep(0.09, 0.01, length(g1d)) * 0.11;
      vec2 g2d = (vUv - mix(uSunScreen, ghost1, 0.85)) * vec2(uAspect, 1.0);
      flare += vec3(1.0, 0.68, 0.32) * smoothstep(0.14, 0.02, length(g2d)) * 0.10;

      color += flare * uSunFlareVis;
    }

    // 4b. Subtle Peripheral Radial Speed Lines at High Speed / N2O Boost
    if (uSpeedLines > 0.01) {
      vec2 sc = (vUv - vec2(0.5, 0.48)) * vec2(uAspect, 1.0);
      float r = length(sc);
      float ang = atan(sc.y, sc.x);
      float edgeMask = smoothstep(0.42, 0.92, r);
      float s1 = pow(max(0.0, sin(ang * 34.0 + sin(uTime * 14.0) * 0.4)), 14.0);
      float s2 = pow(max(0.0, sin(ang * 58.0 - uTime * 9.0)), 18.0);
      float pulse = 0.55 + 0.45 * sin(r * 16.0 - uTime * 42.0 + ang * 7.0);
      float lines = (s1 * 0.65 + s2 * 0.55) * edgeMask * pulse * uSpeedLines;
      color += vec3(0.78, 0.90, 1.12) * lines * 0.16;
    }

    // 5. Exposure + ACES Filmic Tone Mapping
    color *= uExposure;
    color = acesToneMap(color);

    // 6. Subtle Cinema Vignette (<= 18% darkening strictly at extreme corners + red pulse on police bust)
    vec2 vigUv = (vUv - 0.5) * 2.0;
    float vig = 1.0 - smoothstep(0.35, 1.42, length(vigUv)) * 0.17;
    color *= vig;

    if (uBustRed > 0.01) {
      float edge = smoothstep(0.35, 1.15, length(vigUv));
      color = mix(color, vec3(0.95, 0.08, 0.12), edge * uBustRed * 0.55);
    }

    // sRGB Gamma output
    color = pow(color, vec3(1.0 / 2.2));
    gl_FragColor = vec4(color, 1.0);
  }
`;

export class CinematicPostPipeline {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.enabled = true;
    this.bloomScale = 0.5;

    const rtType = THREE.HalfFloatType;
    const rtOpts = {
      type: rtType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    };

    this.sceneRT = new THREE.WebGLRenderTarget(width, height, rtOpts);
    this.bloomRT1 = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(width * 0.5)), Math.max(2, Math.floor(height * 0.5)), {
      ...rtOpts,
      depthBuffer: false,
    });
    this.bloomRT2 = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(width * 0.5)), Math.max(2, Math.floor(height * 0.5)), {
      ...rtOpts,
      depthBuffer: false,
    });
    this.godRayRT = new THREE.WebGLRenderTarget(Math.max(2, Math.floor(width * 0.25)), Math.max(2, Math.floor(height * 0.25)), {
      ...rtOpts,
      depthBuffer: false,
    });

    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BRIGHT_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: 0.85 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / (width * 0.5), 1 / (height * 0.5)) },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.godRayMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: GODRAY_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
        uDensity: { value: 0.92 },
        uWeight: { value: 0.085 },
        uDecay: { value: 0.94 },
        uExposure: { value: 0.72 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: this.sceneRT.texture },
        tBloom: { value: this.bloomRT1.texture },
        tGodRays: { value: this.godRayRT.texture },
        uBloomStrength: { value: 0.55 },
        uGodRayStrength: { value: 0.0 },
        uMotionBlur: { value: 0.0 },
        uSpeedLines: { value: 0.0 },
        uHeatShimmer: { value: 0.0 },
        uTime: { value: 0.0 },
        uExposure: { value: 1.08 },
        uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
        uSunFlareVis: { value: 0.0 },
        uSunsetFactor: { value: 0.0 },
        uAspect: { value: width / Math.max(1, height) },
        uBustRed: { value: 0.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(quadGeo, this.compositeMat);
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quadMesh);
  }

  setQuality(preset, width, height) {
    if (preset === 'lite') {
      this.enabled = false;
      this.bloomScale = 0.25;
    } else if (preset === 'high') {
      this.enabled = true;
      this.bloomScale = 0.38;
      this.blurPasses = 1;
    } else if (preset === 'ultra') {
      this.enabled = true;
      this.bloomScale = 0.45;
      this.blurPasses = 1;
    } else {
      // ultra_max: crisp half-resolution selective bloom (1 separable pass -> buttery 60 FPS mobile!)
      this.enabled = true;
      this.bloomScale = 0.50;
      this.blurPasses = 1;
    }
    this.resize(width, height);
  }

  resize(width, height) {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    this.sceneRT.setSize(w, h);
    const bw = Math.max(2, Math.floor(w * this.bloomScale));
    const bh = Math.max(2, Math.floor(h * this.bloomScale));
    this.bloomRT1.setSize(bw, bh);
    this.bloomRT2.setSize(bw, bh);
    this.godRayRT.setSize(Math.max(2, Math.floor(w * 0.25)), Math.max(2, Math.floor(h * 0.25)));
    this.blurMat.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
    this.compositeMat.uniforms.uAspect.value = w / h;
  }

  render(scene, camera, params) {
    if (!this.enabled) {
      // Lite fast path: direct ACES tone-mapped render to screen
      this.renderer.setRenderTarget(null);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
      this.renderer.render(scene, camera);
      return;
    }

    // Main HDR scene render (disable built-in tone mapping during HDR RT pass so bloom reads true HDR)
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // Fullscreen quad passes overwrite 100% of pixels -> disable redundant RT clears on mobile tile GPUs!
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;

    // Bright extract -> bloomRT1 (0.5x resolution)
    this.quadMesh.material = this.brightMat;
    this.brightMat.uniforms.tDiffuse.value = this.sceneRT.texture;
    this.brightMat.uniforms.uThreshold.value = params.bloomThreshold ?? 0.85;
    this.renderer.setRenderTarget(this.bloomRT1);
    this.renderer.render(this.quadScene, this.quadCamera);

    // Screen-space volumetric God Rays pass (ONLY active in Day & Sunset when sun is visible)
    const godRayVis = params.godRayStrength ?? 0.0;
    if (godRayVis > 0.005) {
      this.quadMesh.material = this.godRayMat;
      this.godRayMat.uniforms.tDiffuse.value = this.bloomRT1.texture;
      this.godRayMat.uniforms.uSunScreen.value.copy(params.sunScreen);
      this.renderer.setRenderTarget(this.godRayRT);
      this.renderer.render(this.quadScene, this.quadCamera);
    }

    // Separable 9-tap Gaussian blur at 0.5x resolution
    const passes = this.blurPasses || 1;
    this.quadMesh.material = this.blurMat;
    for (let p = 0; p < passes; p++) {
      const spread = 1.0 + p * 1.1;
      this.blurMat.uniforms.tDiffuse.value = this.bloomRT1.texture;
      this.blurMat.uniforms.uDirection.value.set(spread, 0);
      this.renderer.setRenderTarget(this.bloomRT2);
      this.renderer.render(this.quadScene, this.quadCamera);

      this.blurMat.uniforms.tDiffuse.value = this.bloomRT2.texture;
      this.blurMat.uniforms.uDirection.value.set(0, spread);
      this.renderer.setRenderTarget(this.bloomRT1);
      this.renderer.render(this.quadScene, this.quadCamera);
    }

    // Final composite -> screen
    const cu = this.compositeMat.uniforms;
    cu.tScene.value = this.sceneRT.texture;
    cu.tBloom.value = this.bloomRT1.texture;
    cu.tGodRays.value = this.godRayRT.texture;
    cu.uBloomStrength.value = params.bloomStrength ?? 0.52;
    cu.uGodRayStrength.value = godRayVis;
    cu.uMotionBlur.value = params.motionBlur ?? 0.0;
    cu.uSpeedLines.value = params.speedLines ?? 0.0;
    cu.uHeatShimmer.value = params.heatShimmer ?? 0.0;
    cu.uTime.value = params.elapsed ?? 0.0;
    cu.uExposure.value = params.exposure ?? 1.06;
    cu.uSunScreen.value.copy(params.sunScreen);
    cu.uSunFlareVis.value = params.sunFlareVis ?? 0.0;
    cu.uSunsetFactor.value = params.sunsetFactor ?? 0.0;
    cu.uBustRed.value = params.bustRed ?? 0.0;

    this.quadMesh.material = this.compositeMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCamera);
    this.renderer.autoClear = prevAutoClear;
  }
}

// Soft procedural smoke puff texture
function createSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(225, 232, 240, 0.72)');
  g.addColorStop(0.5, 'rgba(195, 204, 215, 0.32)');
  g.addColorStop(1, 'rgba(180, 190, 200, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

// Fine translucent wet-road mist spray texture (soft multi-lobe feathered mist, zero polka-dot circles)
function createWaterSprayTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const lobes = [
    [32, 34, 24, 0.36],
    [22, 30, 18, 0.24],
    [42, 32, 18, 0.24],
    [32, 22, 16, 0.20],
  ];
  for (const [cx, cy, r, a] of lobes) {
    const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
    g.addColorStop(0, `rgba(218, 232, 244, ${a})`);
    g.addColorStop(0.55, `rgba(182, 206, 226, ${a * 0.42})`);
    g.addColorStop(1, 'rgba(160, 190, 215, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

// Real-time Tire Drift Smoke, Wet-Road Tire Water Spray, Metal Scrape Sparks & Persistent Road Skid Marks
export class RacingVFXSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);

    this._initSmokePool();
    this._initSprayPool();
    this._initSparkPool();
    this._initSkidMarks();
    this._initSlipstreamPool();
    this.smokeEmitAccum = 0;
    this.sprayEmitAccum = 0;
    this.rivalSprayAccum = 0;
    this.skidEmitAccum = 0;
    this.slipClock = 0;
  }

  _initSmokePool() {
    const count = 90;
    const smokeTex = createSmokeTexture();
    const mat = new THREE.SpriteMaterial({
      map: smokeTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      color: 0xdce4ee,
    });
    this.smokeParticles = [];
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(mat.clone());
      sprite.visible = false;
      this.group.add(sprite);
      this.smokeParticles.push({
        sprite,
        vel: new THREE.Vector3(),
        age: 99,
        life: 0.8,
        startScale: 0.6,
      });
    }
    this.smokeCursor = 0;
  }

  _initSprayPool() {
    const count = 120;
    const sprayTex = createWaterSprayTexture();
    const mat = new THREE.SpriteMaterial({
      map: sprayTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      color: 0xd6e8f8,
    });
    this.sprayParticles = [];
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(mat.clone());
      sprite.visible = false;
      this.group.add(sprite);
      this.sprayParticles.push({
        sprite,
        vel: new THREE.Vector3(),
        age: 99,
        life: 0.38,
        startScale: 0.45,
        baseOpacity: 0.26,
      });
    }
    this.sprayCursor = 0;
  }

  _initSparkPool() {
    const count = 110;
    this._dummy = new THREE.Object3D();
    this._zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();

    const sparkGeo = new THREE.BoxGeometry(0.055, 0.055, 0.48);
    // HDR emissive orange-gold spark material so selective bloom makes sparks glow intensely
    const sparkMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.6, 1.85, 0.45),
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, count);
    this.sparkInst.frustumCulled = false;
    this.sparkInst.visible = false;
    this.sparks = [];
    for (let i = 0; i < count; i++) {
      this.sparkInst.setMatrixAt(i, this._zeroMat);
      this.sparks.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 99,
        life: 0.45,
        groundY: 0,
      });
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkInst);
    this.sparkCursor = 0;
  }

  _initSkidMarks() {
    const maxMarks = 220;
    const geo = new THREE.PlaneGeometry(0.34, 1.35);
    geo.rotateX(-Math.PI * 0.5);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x08090c,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidInst = new THREE.InstancedMesh(geo, mat, maxMarks);
    this.skidInst.frustumCulled = false;
    this.skidInst.visible = false;
    for (let i = 0; i < maxMarks; i++) {
      this.skidInst.setMatrixAt(i, this._zeroMat);
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.skidInst);
    this.skidCount = maxMarks;
    this.skidCursor = 0;
  }

  _initSlipstreamPool() {
    const count = 18;
    const geo = new THREE.BoxGeometry(0.032, 0.032, 3.4);
    this.slipMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.72, 1.55, 2.2),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.slipInst = new THREE.InstancedMesh(geo, this.slipMat, count);
    this.slipInst.frustumCulled = false;
    this.slipInst.visible = false;
    this.slipStreaks = [];
    for (let i = 0; i < count; i++) {
      this.slipInst.setMatrixAt(i, this._zeroMat);
      const side = i % 2 === 0 ? -1 : 1;
      this.slipStreaks.push({
        lx: side * (0.45 + ((i * 37) % 100) / 100 * 1.15),
        ly: 0.42 + ((i * 53) % 100) / 100 * 0.92,
        phase: i / count,
        speed: 2.2 + ((i * 29) % 10) * 0.14,
      });
    }
    this.slipInst.instanceMatrix.needsUpdate = true;
    this.group.add(this.slipInst);
  }

  emitSmoke(worldPos, carVel, intensity = 1.0) {
    const p = this.smokeParticles[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeParticles.length;

    p.sprite.position.copy(worldPos);
    p.vel.copy(carVel).multiplyScalar(0.18);
    p.vel.y += 1.2 + Math.random() * 1.1;
    p.vel.x += (Math.random() - 0.5) * 2.2;
    p.vel.z += (Math.random() - 0.5) * 2.2;
    p.age = 0;
    p.life = 0.55 + Math.random() * 0.4;
    p.startScale = 0.55 + intensity * 0.5;
    p.sprite.scale.setScalar(p.startScale);
    p.sprite.material.opacity = 0.42 * intensity;
    p.sprite.visible = true;
  }

  emitSpray(worldPos, carVel, speedRatio = 0.6, tintHex = 0xd8ecfa) {
    const p = this.sprayParticles[this.sprayCursor];
    this.sprayCursor = (this.sprayCursor + 1) % this.sprayParticles.length;

    p.sprite.position.copy(worldPos);
    p.vel.copy(carVel).multiplyScalar(0.12);
    p.vel.y += 1.5 + speedRatio * 1.8 + Math.random() * 0.9;
    p.vel.x += (Math.random() - 0.5) * 1.6;
    p.vel.z += (Math.random() - 0.5) * 1.6;
    p.age = 0;
    p.life = 0.28 + Math.random() * 0.18;
    p.startScale = 0.42 + speedRatio * 0.35;
    p.baseOpacity = Math.min(0.42, 0.15 + speedRatio * 0.16);
    p.sprite.material.color.setHex(tintHex);
    p.sprite.scale.setScalar(p.startScale);
    p.sprite.material.opacity = p.baseOpacity;
    p.sprite.visible = true;
  }

  emitSparks(worldPos, baseVel, normalDir, count = 8, groundY = 0) {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;

      s.pos.copy(worldPos);
      s.vel.copy(baseVel).multiplyScalar(0.35);
      s.vel.addScaledVector(normalDir, 3.0 + Math.random() * 7.5);
      s.vel.x += (Math.random() - 0.5) * 6.5;
      s.vel.y += 2.2 + Math.random() * 5.8;
      s.vel.z += (Math.random() - 0.5) * 6.5;
      s.age = 0;
      s.life = 0.25 + Math.random() * 0.35;
      s.groundY = groundY;
    }
    this.sparkInst.visible = true;
  }

  stampSkid(worldPos, carQuat) {
    const idx = this.skidCursor;
    this.skidCursor = (this.skidCursor + 1) % this.skidCount;
    const d = this._dummy;
    d.position.copy(worldPos);
    d.position.y += 0.04;
    d.quaternion.copy(carQuat);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    this.skidInst.setMatrixAt(idx, d.matrix);
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.skidInst.visible = true;
  }

  clearTransient() {
    if (this.slipInst) {
      this.slipInst.visible = false;
    }
    for (let i = 0; i < this.smokeParticles.length; i++) {
      this.smokeParticles[i].age = 99;
      this.smokeParticles[i].sprite.visible = false;
    }
    for (let i = 0; i < this.sprayParticles.length; i++) {
      this.sprayParticles[i].age = 99;
      this.sprayParticles[i].sprite.visible = false;
    }
    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].age = 99;
      this.sparkInst.setMatrixAt(i, this._zeroMat);
    }
    this.sparkInst.instanceMatrix.needsUpdate = true;
    this.sparkInst.visible = false;

    for (let i = 0; i < this.skidCount; i++) {
      this.skidInst.setMatrixAt(i, this._zeroMat);
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.skidInst.visible = false;

    this.smokeEmitAccum = 0;
    this.sprayEmitAccum = 0;
    this.rivalSprayAccum = 0;
    this.skidEmitAccum = 0;
  }

  update(dt, player, rivals = null, cameraPos = null, weatherMode = 'night', slipstreamStrength = 0) {
    const v1 = this._v1;
    const v2 = this._v2;
    const v3 = this._v3;
    const d = this._dummy;

    // 0. Batched Slipstream Wind-Draft Ribbon Lines (1 single InstancedMesh draw call!)
    if (this.slipInst && this.slipMat) {
      if (slipstreamStrength > 0.05) {
        this.slipClock += dt;
        this.slipMat.opacity = Math.min(0.55, slipstreamStrength * 0.55);
        for (let i = 0; i < this.slipStreaks.length; i++) {
          const st = this.slipStreaks[i];
          const prog = (this.slipClock * st.speed + st.phase) % 1.0;
          const lz = -13.5 + prog * 18.0; // flows from ahead of nose past rear wing
          v1.set(st.lx, st.ly, lz).applyQuaternion(player.worldQuat).add(player.pos);
          d.position.copy(v1);
          d.quaternion.copy(player.worldQuat);
          const archFade = Math.sin(prog * Math.PI);
          d.scale.set(1.0, 1.0, 0.5 + archFade * 1.15);
          d.updateMatrix();
          this.slipInst.setMatrixAt(i, d.matrix);
        }
        this.slipInst.instanceMatrix.needsUpdate = true;
        this.slipInst.visible = true;
      } else if (this.slipInst.visible) {
        this.slipInst.visible = false;
      }
    }

    // 1. Emit rear tire drift smoke & persistent dark skid marks (1 batched InstancedMesh!)
    if (player.grounded && player.driftSlip > 0.24 && player.speedKmh > 32) {
      this.smokeEmitAccum += dt * (28 * player.driftSlip);
      this.skidEmitAccum += dt * (player.speedKmh * 0.36);

      v1.set(-0.92, 0.14, 1.38).applyQuaternion(player.worldQuat).add(player.pos);
      v2.set(0.92, 0.14, 1.38).applyQuaternion(player.worldQuat).add(player.pos);

      while (this.smokeEmitAccum >= 1) {
        this.smokeEmitAccum -= 1;
        this.emitSmoke(v1, player.vel, player.driftSlip);
        this.emitSmoke(v2, player.vel, player.driftSlip);
      }

      if (this.skidEmitAccum >= 1) {
        this.skidEmitAccum = 0;
        v1.y = player.pos.y;
        v2.y = player.pos.y;
        this.stampSkid(v1, player.worldQuat);
        this.stampSkid(v2, player.worldQuat);
      }
    }

    // 2. Weather-aware wet-road tire water spray / frosty snow mist behind player car
    const isRain = weatherMode === 'rain';
    const isSnow = weatherMode === 'snow';
    const isVolcano = weatherMode === 'volcano';
    const sprayRateMult = isRain ? 1.65 : (isSnow ? 1.35 : (isVolcano ? 0.65 : 1.0));
    const sprayOpBoost = isRain ? 1.32 : (isSnow ? 1.22 : 0.90);
    const sprayTint = isSnow ? 0xeef8ff : (isVolcano ? 0xff9a66 : 0xd8ecfa);

    if (player.grounded && player.speedKmh > 55) {
      const spdRatio = THREE.MathUtils.clamp((player.speedKmh - 55) / 230, 0.18, 1.0);
      this.sprayEmitAccum += dt * (14 + spdRatio * 20) * sprayRateMult;
      while (this.sprayEmitAccum >= 1) {
        this.sprayEmitAccum -= 1;
        v1.set(-0.96, 0.16, 1.82).applyQuaternion(player.worldQuat).add(player.pos);
        v2.set(0.96, 0.16, 1.82).applyQuaternion(player.worldQuat).add(player.pos);
        this.emitSpray(v1, player.vel, spdRatio * sprayOpBoost, sprayTint);
        this.emitSpray(v2, player.vel, spdRatio * sprayOpBoost, sprayTint);
      }
    }

    // 2b. Wet-road water spray / frosty mist behind nearby AI rival supercars (within 90m)
    if (rivals && rivals.length > 0 && cameraPos) {
      this.rivalSprayAccum += dt * 16 * sprayRateMult;
      if (this.rivalSprayAccum >= 1) {
        this.rivalSprayAccum = 0;
        for (let i = 0; i < rivals.length; i++) {
          const r = rivals[i];
          if (!r.model.root.visible || r.speed < 15) continue;
          if (r.pos.distanceToSquared(cameraPos) > 8100) continue;
          const spdRatio = THREE.MathUtils.clamp((r.speed * 3.6 - 55) / 230, 0.18, 0.92);
          v3.set(0, 0, -r.speed).applyQuaternion(r.quat);
          v1.set(-0.96, 0.16, 1.82).applyQuaternion(r.quat).add(r.pos);
          v2.set(0.96, 0.16, 1.82).applyQuaternion(r.quat).add(r.pos);
          this.emitSpray(v1, v3, spdRatio * 0.88 * sprayOpBoost, sprayTint);
          this.emitSpray(v2, v3, spdRatio * 0.88 * sprayOpBoost, sprayTint);
        }
      }
    }

    // 3. Emit golden-orange guardrail scrape sparks continuously while scraping
    if (player.scrapingWall && player.speedKmh > 35) {
      v1.set(player.scrapeSide * 1.05, 0.45, 0.2).applyQuaternion(player.worldQuat).add(player.pos);
      v2.set(-player.scrapeSide, 0.35, 0).applyQuaternion(player.worldQuat).normalize();
      this.emitSparks(v1, player.vel, v2, 3, player.pos.y + 0.06);
    }

    // Update smoke pool
    for (let i = 0; i < this.smokeParticles.length; i++) {
      const p = this.smokeParticles[i];
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.exp(-2.2 * dt));
      const sc = p.startScale + t * 2.4;
      p.sprite.scale.setScalar(sc);
      p.sprite.material.opacity = (1 - t) * (1 - t) * 0.42;
    }

    // Update wet-road water spray pool
    for (let i = 0; i < this.sprayParticles.length; i++) {
      const p = this.sprayParticles[i];
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        continue;
      }
      const t = p.age / p.life;
      p.vel.y -= 5.2 * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      p.sprite.scale.setScalar(p.startScale + t * 1.35);
      p.sprite.material.opacity = (1 - t) * (1 - t) * p.baseOpacity;
    }

    // Update batched InstancedMesh spark pool (1 draw call for all 110 sparks, zero allocations!)
    if (this.sparkInst.visible) {
      let anySparkAlive = false;
      for (let i = 0; i < this.sparks.length; i++) {
        const s = this.sparks[i];
        if (s.age >= s.life) continue;
        s.age += dt;
        if (s.age >= s.life) {
          this.sparkInst.setMatrixAt(i, this._zeroMat);
          continue;
        }
        anySparkAlive = true;
        s.vel.y -= 24.0 * dt;
        s.pos.addScaledVector(s.vel, dt);
        if (s.pos.y < s.groundY) {
          s.pos.y = s.groundY;
          s.vel.y = Math.abs(s.vel.y) * 0.45;
        }
        d.position.copy(s.pos);
        v1.copy(s.pos).add(s.vel);
        d.lookAt(v1);
        const fade = 1 - s.age / s.life;
        d.scale.set(fade, fade, 0.4 + fade * 0.9);
        d.updateMatrix();
        this.sparkInst.setMatrixAt(i, d.matrix);
      }
      this.sparkInst.instanceMatrix.needsUpdate = true;
      this.sparkInst.visible = anySparkAlive;
    }
  }
}
