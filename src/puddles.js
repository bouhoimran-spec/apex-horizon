import * as THREE from 'three';

const PUDDLE_VERTEX_SHADER = /* glsl */ `
  attribute float aEdge;
  attribute float aSeed;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vEdge;
  varying float vSeed;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vEdge = aEdge;
    vSeed = aSeed;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Zero-extra-scene-pass wet-tarmac puddle reflection shader:
// Crisp Fresnel sky sheen + animated rain ripples + projected ruby-red car taillight & warm streetlamp/city wet streaks (1 draw call total!)
const PUDDLE_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uNightFactor;
  uniform float uSunsetFactor;
  uniform float uOpacityScale;
  uniform float uRainFactor;
  uniform float uSnowFactor;
  uniform float uVolcanoFactor;
  uniform vec3 uCarPos;
  uniform vec3 uCarFwd;
  uniform float uTailBoost;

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

    float distFade = 1.0 - smoothstep(75.0, 185.0, dist);
    float mask = smoothstep(1.0, 0.16, vEdge) * distFade * uOpacityScale;
    if (mask < 0.01) discard;

    // Fine wet-tarmac micro-grain + raindrop surface ripples
    vec2 p = vWorldPos.xz;
    float grain = (hash21(floor(p * 11.0)) - 0.5) * 0.06;
    float rainBoost = 1.0 + uRainFactor * 1.5;
    float ripX = sin(p.x * 1.8 * rainBoost + uTime * (1.8 + uRainFactor * 3.2) + vSeed * 6.28) * 0.055;
    float ripZ = cos(p.y * 1.9 * rainBoost - uTime * (1.5 + uRainFactor * 2.8) + vSeed * 3.14) * 0.055;
    vec3 N = normalize(vWorldNormal + vec3(ripX + grain, 0.0, ripZ - grain));

    float NdotV = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.22 + 0.78 * pow(1.0 - NdotV, 2.8);

    // Base glossy sky/horizon reflection matched to active weather
    vec3 R = reflect(-V, N);
    vec3 skyNight = mix(vec3(0.03, 0.06, 0.14), vec3(0.11, 0.17, 0.30), clamp(1.0 - abs(R.y) * 2.0, 0.0, 1.0));
    vec3 skyDay = mix(vec3(0.28, 0.44, 0.62), vec3(0.56, 0.70, 0.86), clamp(1.0 - abs(R.y) * 1.8, 0.0, 1.0));
    vec3 skySunset = mix(vec3(0.22, 0.11, 0.16), vec3(0.75, 0.36, 0.18), clamp(1.0 - abs(R.y) * 1.8, 0.0, 1.0));
    vec3 skySnow = vec3(0.14, 0.22, 0.34);
    vec3 skyVolcano = mix(vec3(0.26, 0.06, 0.02), vec3(0.92, 0.32, 0.06), clamp(1.0 - abs(R.y) * 2.0, 0.0, 1.0));

    float dayF = max(0.0, 1.0 - uNightFactor - uSunsetFactor);
    vec3 reflCol = skyDay * dayF + skySunset * uSunsetFactor + skyNight * uNightFactor;
    reflCol = mix(reflCol, skySnow, uSnowFactor);
    reflCol = mix(reflCol, skyVolcano, uVolcanoFactor);

    // Warm amber streetlamp & downtown skyline vertical reflection streaks on wet tarmac (NIGHT / RAIN / VOLCANO)
    float nightVis = max(uNightFactor, uSunsetFactor * 0.6);
    if (nightVis > 0.05) {
      float lampWave = pow(max(0.0, cos((p.y + ripZ * 18.0) * 0.17)), 6.0);
      float cityBand = smoothstep(14.0, -18.0, p.x) * (0.45 + 0.55 * sin(p.y * 0.34 + p.x * 0.22 + ripX * 14.0));
      vec3 warmAmber = mix(vec3(0.95, 0.62, 0.22), vec3(1.15, 0.42, 0.12), uVolcanoFactor);
      vec3 coolCity = vec3(0.24, 0.46, 0.85);
      reflCol += warmAmber * (lampWave * 0.46 + max(0.0, cityBand) * 0.34) * nightVis * (0.7 + 0.45 * uRainFactor);
      reflCol += coolCity * pow(max(0.0, sin(p.y * 0.23 - p.x * 0.15)), 4.0) * 0.20 * nightVis * (1.0 - uVolcanoFactor);
    }

    // Crisp real-time projected player ruby-red LED taillight reflection streak directly behind car!
    vec2 toFrag = vWorldPos.xz - uCarPos.xz;
    vec2 fwd2 = normalize(uCarFwd.xz + vec2(0.0001, 0.0));
    vec2 right2 = vec2(-fwd2.y, fwd2.x);
    float along = dot(toFrag, fwd2);   // positive = ahead of car, negative = behind car
    float across = dot(toFrag, right2);

    // Twin taillight streaks trailing cleanly behind the rear bumper (-1.8m .. -16m)
    float tailTrail = smoothstep(-0.8, -2.4, along) * exp(-max(0.0, -along - 2.0) * 0.22);
    float twinL = exp(-pow((across + 0.62 + ripX * 1.6) * 2.1, 2.0));
    float twinR = exp(-pow((across - 0.62 + ripX * 1.6) * 2.1, 2.0));
    float centerBar = exp(-pow((across + ripX * 1.2) * 1.15, 2.0)) * 0.55;
    float tailStreak = tailTrail * (twinL + twinR + centerBar) * uTailBoost;
    reflCol += vec3(1.55, 0.09, 0.16) * tailStreak * (0.48 + 0.52 * nightVis);

    // Crisp ice-white xenon headlight wet streak projecting ahead of the car (+2.2m .. +26m)
    float headTrail = smoothstep(1.6, 4.2, along) * exp(-max(0.0, along - 3.6) * 0.095);
    float headBeam = exp(-pow((across + ripX * 2.2) * 0.38, 2.0));
    reflCol += vec3(0.55, 0.72, 0.98) * headTrail * headBeam * 0.36 * nightVis;

    float baseBlend = 0.28 + 0.14 * fresnel + uNightFactor * 0.06 + uRainFactor * 0.16 - uSnowFactor * 0.12;
    float alpha = mask * baseBlend;
    gl_FragColor = vec4(reflCol, clamp(alpha, 0.0, 0.58));
  }
`;

// Zero-Extra-Pass Lightweight Wet Road Puddle & Projected Light-Streak Reflection System (1 draw call!)
export class MirrorPuddleSystem {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.enabled = true;
    this._carFwd = new THREE.Vector3(0, 0, -1);
    this._buildPuddleMesh();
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

    let seed = 7331;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const totalLen = this.track.totalLength;
    const stepM = 19.0;
    const count = Math.floor(totalLen / stepM);
    const segs = 16;
    const hw = this.track.halfWidth;

    let vertBase = 0;

    const addPuddle = (uCenter, latCenter, rx, rz, pSeed) => {
      const fC = this.track.getFrameAtU(uCenter);
      const centerPt = fC.pos.clone()
        .addScaledVector(fC.right, latCenter)
        .addScaledVector(fC.up, 0.028);

      positions.push(centerPt.x, centerPt.y, centerPt.z);
      normals.push(fC.up.x, fC.up.y, fC.up.z);
      edges.push(0.0);
      seeds.push(pSeed);

      const rings = [0.62, 1.0];
      for (let rIdx = 0; rIdx < rings.length; rIdx++) {
        const rFrac = rings[rIdx];
        for (let a = 0; a < segs; a++) {
          const theta = (a / segs) * Math.PI * 2;
          const wobble = 1.0
            + 0.24 * Math.sin(theta * 3.0 + pSeed * 12.0)
            + 0.14 * Math.cos(theta * 5.0 - pSeed * 7.0);
          const localR = rx * rFrac * wobble;
          const localZ = rz * rFrac * wobble;
          const dx = Math.cos(theta) * localR;
          const dz = Math.sin(theta) * localZ;

          const uPt = ((uCenter + dz / totalLen) % 1 + 1) % 1;
          const latPt = THREE.MathUtils.clamp(latCenter + dx, -(hw - 0.55), hw - 0.55);
          const fP = this.track.getFrameAtU(uPt);
          const wp = fP.pos.clone()
            .addScaledVector(fP.right, latPt)
            .addScaledVector(fP.up, 0.028);

          positions.push(wp.x, wp.y, wp.z);
          normals.push(fP.up.x, fP.up.y, fP.up.z);
          edges.push(rIdx === 0 ? 0.45 : 1.0);
          seeds.push(pSeed);
        }
      }

      const ring1Start = vertBase + 1;
      const ring2Start = vertBase + 1 + segs;
      for (let a = 0; a < segs; a++) {
        const next = (a + 1) % segs;
        indices.push(vertBase, ring1Start + next, ring1Start + a);
        indices.push(ring1Start + a, ring1Start + next, ring2Start + a);
        indices.push(ring1Start + next, ring2Start + next, ring2Start + a);
      }

      vertBase += 1 + segs * 2;
    };

    // Hero foreground wet puddles right along start/downtown straight
    addPuddle(0.004, 0.0, 5.2, 13.0, 0.11);
    addPuddle(0.012, -2.0, 4.4, 11.5, 0.27);
    addPuddle(0.019, 2.2, 4.2, 10.5, 0.43);
    addPuddle(0.028, -0.8, 4.8, 12.0, 0.61);

    for (let i = 0; i < count; i++) {
      const u = (i / count + rand() * 0.004) % 1;
      if (this._isNearRamp(u)) continue;
      if (rand() < 0.26) continue;

      const side = rand() > 0.5 ? 1 : -1;
      const lat = side * (0.6 + rand() * (hw - 4.4));
      const rx = 2.6 + rand() * 2.4;
      const rz = 5.5 + rand() * 6.5;
      addPuddle(u, lat, rx, rz, rand());

      if (rand() > 0.58) {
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
        uTime: { value: 0 },
        uNightFactor: { value: 1.0 },
        uSunsetFactor: { value: 0.0 },
        uOpacityScale: { value: 1.0 },
        uRainFactor: { value: 0.0 },
        uSnowFactor: { value: 0.0 },
        uVolcanoFactor: { value: 0.0 },
        uCarPos: { value: new THREE.Vector3() },
        uCarFwd: { value: new THREE.Vector3(0, 0, -1) },
        uTailBoost: { value: 1.0 },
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

  // Kept as clean no-ops for interface compatibility (zero second scene pass needed!)
  setReflectionSkipObjects() {}
  invalidateReflection() {}

  setQuality(preset) {
    this.enabled = preset !== 'lite';
    this.puddleMesh.visible = this.enabled;
  }

  update(elapsed, playerSample, nightFactor, sunsetFactor, weatherMode = 'night', carPos = null, carQuat = null, braking = false) {
    if (!this.enabled || !playerSample) return;

    const u = this.puddleMaterial.uniforms;
    u.uTime.value = elapsed;
    u.uNightFactor.value = nightFactor;
    u.uSunsetFactor.value = sunsetFactor;
    u.uRainFactor.value = weatherMode === 'rain' ? 1.0 : 0.0;
    u.uSnowFactor.value = weatherMode === 'snow' ? 1.0 : 0.0;
    u.uVolcanoFactor.value = weatherMode === 'volcano' ? 1.0 : 0.0;

    if (carPos) {
      u.uCarPos.value.copy(carPos);
    }
    if (carQuat) {
      this._carFwd.set(0, 0, -1).applyQuaternion(carQuat);
      u.uCarFwd.value.copy(this._carFwd);
    }
    u.uTailBoost.value = braking ? 1.65 : 1.05;

    // Matte dry daytime asphalt vs glossy wet tarmac in NIGHT / RAIN / SUNSET / VOLCANO
    const wetNeed = weatherMode === 'rain'
      ? 1.0
      : Math.max(nightFactor, sunsetFactor * 0.72, weatherMode === 'volcano' ? 0.85 : 0);
    u.uOpacityScale.value = 0.08 + wetNeed * 0.92;
  }
}
