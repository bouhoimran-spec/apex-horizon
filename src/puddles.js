import * as THREE from 'three';
import { Reflector } from '../vendor/Reflector.js';

const PUDDLE_VERTEX_SHADER = /* glsl */ `
  uniform mat4 uTextureMatrix;
  attribute float aEdge;
  attribute float aSeed;

  varying vec4 vReflUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vEdge;
  varying float vSeed;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vReflUv = uTextureMatrix * wp;
    vEdge = aEdge;
    vSeed = aSeed;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const PUDDLE_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D tReflect;
  uniform float uTime;
  uniform float uPlaneY;
  uniform float uNightFactor;
  uniform float uSunsetFactor;
  uniform float uOpacityScale;
  uniform float uRainFactor;
  uniform float uSnowFactor;
  uniform float uVolcanoFactor;

  varying vec4 vReflUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vEdge;
  varying float vSeed;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // Distance & elevation-plane coherence fade so sloped hills far away stay artifact-free
    float distFade = 1.0 - smoothstep(65.0, 155.0, dist);
    float planeFade = 1.0 - smoothstep(0.85, 2.8, abs(vWorldPos.y - uPlaneY));
    float mask = smoothstep(1.0, 0.18, vEdge) * distFade * planeFade * uOpacityScale;
    if (mask < 0.01) discard;

    // Fine wet-tarmac micro-grain + surface water ripples (amplified in RAIN storm)
    vec2 p = vWorldPos.xz;
    float grain = (hash21(floor(p * 14.0)) - 0.5) * 0.0022;
    float rainBoost = 1.0 + uRainFactor * 1.45;
    float ripX = sin(p.x * 2.2 * rainBoost + uTime * (1.6 + uRainFactor * 3.5) + vSeed * 6.28) * cos(p.y * 1.9 - uTime * 1.3);
    float ripY = cos(p.x * 2.5 - uTime * (1.4 + uRainFactor * 3.0) + vSeed * 3.14) * sin(p.y * 2.2 + uTime * 1.7);
    float rippleStrength = (0.0018 + uRainFactor * 0.0022 + abs(grain)) * (1.0 - smoothstep(12.0, 85.0, dist)) * max(vReflUv.w, 0.2);

    vec4 projUv = vReflUv;
    projUv.x += (ripX * rippleStrength + grain * 0.8);
    projUv.y += (ripY * rippleStrength + grain * 0.8);

    if (projUv.w <= 0.001) discard;
    vec3 reflCol = texture2DProj(tReflect, projUv).rgb;

    // Realistic Fresnel on damp charcoal asphalt
    float NdotV = clamp(dot(normalize(vWorldNormal), V), 0.0, 1.0);
    float fresnel = 0.28 + 0.72 * pow(1.0 - NdotV, 2.6);

    // Weather-aware reflection tint (crisp night/rain, frosty snow, fiery volcano glow)
    vec3 wetTint = mix(vec3(0.76, 0.80, 0.86), vec3(1.12, 1.08, 1.15), uNightFactor + uSunsetFactor * 0.5);
    wetTint = mix(wetTint, vec3(0.85, 0.94, 1.08), uSnowFactor);
    wetTint = mix(wetTint, vec3(1.32, 0.78, 0.52), uVolcanoFactor);
    vec3 finalCol = reflCol * wetTint;

    // Blend Reflector (~38% in NIGHT, deeper ~54% in RAIN, subtle ~22% icy sheen in SNOW)
    float baseBlend = 0.34 + 0.10 * fresnel + uNightFactor * 0.06 + uRainFactor * 0.16 - uSnowFactor * 0.14;
    float alpha = mask * baseBlend;
    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.58));
  }
`;

// True Planar Mirror-Reflection Road Puddle System driven by THREE.Reflector
export class MirrorPuddleSystem {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.enabled = true;
    this.texW = 384;
    this.texH = 256;
    this._skipDuringReflect = [];
    this._skipPrevStates = [];

    this._invMat = new THREE.Matrix4();
    this._rotMat = new THREE.Matrix4();
    this._yAxis = new THREE.Vector3();

    this._buildPuddleMesh();
    this._buildReflector(this.texW, this.texH);
  }

  _isNearRamp(u) {
    for (const r of this.track.ramps) {
      let du = u - r.uCenter;
      if (du > 0.5) du -= 1;
      if (du < -0.5) du += 1;
      if (Math.abs(du * this.track.totalLength) < r.length * 0.85) return true;
    }
    return false;
  }

  _buildPuddleMesh() {
    const positions = [];
    const normals = [];
    const edges = [];
    const seeds = [];
    const indices = [];

    // Deterministic seeded PRNG so puddle placement is repeatable & scenic
    let seed = 7331;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const totalLen = this.track.totalLength;
    const stepM = 19.0;
    const count = Math.floor(totalLen / stepM);
    const segs = 20;
    const hw = this.track.halfWidth;

    let vertBase = 0;

    const addPuddle = (uCenter, latCenter, rx, rz, pSeed) => {
      const fC = this.track.getFrameAtU(uCenter);
      const centerPt = fC.pos.clone()
        .addScaledVector(fC.right, latCenter)
        .addScaledVector(fC.up, 0.028);

      // Center vertex (edge = 0)
      positions.push(centerPt.x, centerPt.y, centerPt.z);
      normals.push(fC.up.x, fC.up.y, fC.up.z);
      edges.push(0.0);
      seeds.push(pSeed);

      // Mid ring (edge = 0.45) + Outer organic rim (edge = 1.0)
      const rings = [0.62, 1.0];
      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        const rFrac = rings[rIdx];
        for (let a = 0; a < segs; a++) {
          const theta = (a / segs) * Math.PI * 2;
          const wobble =
            1.0 +
            0.22 * Math.sin(theta * 2.0 + pSeed * 11.3) +
            0.14 * Math.cos(theta * 3.0 - pSeed * 7.1) +
            0.08 * Math.sin(theta * 5.0 + pSeed * 4.7);

          const localRight = Math.cos(theta) * rx * wobble * rFrac;
          const localAlong = Math.sin(theta) * rz * wobble * rFrac;

          const clampedLat = THREE.MathUtils.clamp(latCenter + localRight, -(hw - 0.55), hw - 0.55);
          const uSample = uCenter + localAlong / totalLen;
          const f = this.track.getFrameAtU(uSample);

          const pt = f.pos.clone()
            .addScaledVector(f.right, clampedLat)
            .addScaledVector(f.up, 0.028);

          positions.push(pt.x, pt.y, pt.z);
          normals.push(f.up.x, f.up.y, f.up.z);
          edges.push(rIdx === 0 ? 0.35 : 1.0);
          seeds.push(pSeed);
        }
      }

      // Inner fan triangles facing UPWARD (+Y): (center, a, next) since right x tangent = +up
      for (let a = 0; a < segs; a++) {
        const next = (a + 1) % segs;
        indices.push(vertBase, vertBase + 1 + a, vertBase + 1 + next);
      }
      // Outer skirt quads facing UPWARD (+Y): (r0+a, r1+a, r0+next) and (r0+next, r1+a, r1+next)
      const r0 = vertBase + 1;
      const r1 = vertBase + 1 + segs;
      for (let a = 0; a < segs; a++) {
        const next = (a + 1) % segs;
        indices.push(r0 + a, r1 + a, r0 + next);
        indices.push(r0 + next, r1 + a, r1 + next);
      }

      vertBase += 1 + segs * 2;
    };

    // Hero mirror puddles right along the start/finish waterfront boulevard & chase corridor
    addPuddle(0.005, 1.4, 4.8, 12.0, 0.17);
    addPuddle(0.010, -2.0, 5.0, 13.0, 0.43);
    addPuddle(0.018, 1.2, 5.2, 13.5, 0.71);
    addPuddle(0.028, -2.2, 4.8, 12.5, 0.29);
    addPuddle(0.038, 1.6, 5.0, 13.5, 0.56);
    addPuddle(0.048, -1.6, 4.8, 13.0, 0.82);
    addPuddle(0.058, 1.4, 5.2, 14.0, 0.34);

    // Organic mirror puddles distributed continuously around the entire circuit
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.35 + rand() * 0.4) / count) % 1;
      if (this._isNearRamp(u)) continue;
      const side = (i % 2 === 0 ? -1 : 1);
      const lat = side * (1.5 + rand() * 5.2);
      const rx = 2.4 + rand() * 2.1;
      const rz = 5.2 + rand() * 5.4;
      addPuddle(u, lat, rx, rz, rand());

      // Occasional paired puddle on opposite lane
      if (rand() > 0.55) {
        const lat2 = -side * (2.2 + rand() * 4.5);
        addPuddle((u + 0.0035) % 1, lat2, 2.0 + rand() * 1.6, 4.5 + rand() * 4.2, rand());
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 1));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
    geo.setIndex(indices);

    this.puddleMaterial = new THREE.ShaderMaterial({
      vertexShader: PUDDLE_VERTEX_SHADER,
      fragmentShader: PUDDLE_FRAGMENT_SHADER,
      uniforms: {
        tReflect: { value: null },
        uTextureMatrix: { value: new THREE.Matrix4() },
        uTime: { value: 0 },
        uPlaneY: { value: 7.5 },
        uNightFactor: { value: 0 },
        uSunsetFactor: { value: 0 },
        uOpacityScale: { value: 1.0 },
        uRainFactor: { value: 0.0 },
        uSnowFactor: { value: 0.0 },
        uVolcanoFactor: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    this.puddleMesh = new THREE.Mesh(geo, this.puddleMaterial);
    this.puddleMesh.frustumCulled = false;
    this.puddleMesh.renderOrder = 2;
    this.scene.add(this.puddleMesh);
  }

  _buildReflector(width, height) {
    if (this.reflector) {
      this.scene.remove(this.reflector);
      this.reflector.dispose();
    }

    const planeGeo = new THREE.PlaneGeometry(2, 2);
    const reflector = new Reflector(planeGeo, {
      color: 0xffffff,
      textureWidth: width,
      textureHeight: height,
      clipBias: 0.003,
      multisample: 0,
    });

    // Invisible driver plane: executes the real planar Reflector pass before puddles render, writes zero pixels itself
    reflector.material.colorWrite = false;
    reflector.material.depthWrite = false;
    reflector.material.depthTest = false;
    reflector.frustumCulled = false;
    reflector.renderOrder = -10;

    const origBeforeRender = reflector.onBeforeRender;
    const self = this;
    this._frameCounter = 0;
    this._forceNextRender = true;

    reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      if (!self.enabled) return;

      // Clean planar reflection throttling: render every 2nd frame (or 4th on dry DAY), always fresh on weather/resize/boot!
      const stride = self.puddleMaterial.uniforms.uOpacityScale.value <= 0.16 ? 4 : 2;
      const shouldRender = self._forceNextRender || (self._frameCounter % stride === 0);
      self._frameCounter = (self._frameCounter + 1) & 0x7fffffff;
      if (!shouldRender) return;
      self._forceNextRender = false;

      const prevVis = self.puddleMesh.visible;
      self.puddleMesh.visible = false;

      // Temporarily hide camera-space weather/particle systems that don't reflect on road puddles
      const hidden = self._skipDuringReflect;
      const prevStates = self._skipPrevStates;
      for (let i = 0; i < hidden.length; i++) {
        prevStates[i] = hidden[i].visible;
        hidden[i].visible = false;
      }

      // Ensure reflector virtual pass renders into its HalfFloat RT without double-tonemapping
      const prevTone = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;

      origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);

      renderer.toneMapping = prevTone;
      self.puddleMesh.visible = prevVis;
      for (let i = 0; i < hidden.length; i++) {
        hidden[i].visible = prevStates[i];
      }

      // Convert reflector's local-space textureMatrix to world-space projective matrix for road puddles
      self._invMat.copy(reflector.matrixWorld).invert();
      self.puddleMaterial.uniforms.uTextureMatrix.value
        .copy(reflector.material.uniforms.textureMatrix.value)
        .multiply(self._invMat);
    };

    this.reflector = reflector;
    this.puddleMaterial.uniforms.tReflect.value = reflector.getRenderTarget().texture;
    this.scene.add(reflector);
  }

  setReflectionSkipObjects(objs) {
    this._skipDuringReflect = objs.filter(Boolean);
    this._skipPrevStates = new Array(this._skipDuringReflect.length);
  }

  invalidateReflection() {
    this._forceNextRender = true;
  }

  setQuality(preset, isSoftware = false, viewW = window.innerWidth, viewH = window.innerHeight) {
    if (preset === 'lite') {
      this.enabled = false;
      this.puddleMesh.visible = false;
      if (this.reflector) this.reflector.visible = false;
      return;
    }

    this.enabled = true;
    this.puddleMesh.visible = true;
    if (this.reflector) this.reflector.visible = true;

    // 0.45x viewport resolution (clamped cleanly for crisp wet reflections at low mobile fill-rate cost!)
    const scale = isSoftware ? 0.34 : (preset === 'high' ? 0.38 : 0.45);
    const maxDim = isSoftware ? 320 : 480;
    const targetW = Math.max(192, Math.min(maxDim, Math.round(viewW * scale)));
    const targetH = Math.max(128, Math.min(maxDim, Math.round(viewH * scale)));
    if (targetW !== this.texW || targetH !== this.texH) {
      this.texW = targetW;
      this.texH = targetH;
      this._buildReflector(targetW, targetH);
    }
    this._forceNextRender = true;
  }

  update(elapsed, playerSample, nightFactor, sunsetFactor, weatherMode = 'night') {
    if (!this.enabled || !playerSample) return;

    if (this._lastWeather !== weatherMode) {
      this._lastWeather = weatherMode;
      this._forceNextRender = true;
    }

    // Position the Reflector plane right on the road plane beneath the car / immediate foreground
    const f = playerSample.frame;
    this.reflector.position.copy(f.pos).addScaledVector(f.up, 0.02);

    // Reflector reflects across local +Z -> align basis (X=right, Y=up x right, Z=up), det = +1
    this._yAxis.crossVectors(f.up, f.right).normalize();
    this._rotMat.makeBasis(f.right, this._yAxis, f.up);
    this.reflector.quaternion.setFromRotationMatrix(this._rotMat);
    this.reflector.updateMatrixWorld(true);

    const u = this.puddleMaterial.uniforms;
    u.uTime.value = elapsed;
    u.uPlaneY.value = f.pos.y;
    u.uNightFactor.value = nightFactor;
    u.uSunsetFactor.value = sunsetFactor;
    u.uRainFactor.value = weatherMode === 'rain' ? 1.0 : 0.0;
    u.uSnowFactor.value = weatherMode === 'snow' ? 1.0 : 0.0;
    u.uVolcanoFactor.value = weatherMode === 'volcano' ? 1.0 : 0.0;
    // Matte dry daytime asphalt vs glossy mirror puddles in NIGHT / RAIN / SUNSET / VOLCANO
    const wetNeed = weatherMode === 'rain'
      ? 1.0
      : Math.max(nightFactor, sunsetFactor * 0.72, weatherMode === 'volcano' ? 0.85 : 0);
    u.uOpacityScale.value = 0.12 + wetNeed * 0.88;
  }
}
