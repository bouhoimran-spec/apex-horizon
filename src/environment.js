import * as THREE from 'three';

// Procedural Building Facade Texture Pair (Day Albedo + Night Illuminated Windows)
function createBuildingTextures(variant = 0) {
  const w = 256;
  const h = 512;

  const dayCanvas = document.createElement('canvas');
  dayCanvas.width = w;
  dayCanvas.height = h;
  const dctx = dayCanvas.getContext('2d');

  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = w;
  nightCanvas.height = h;
  const nctx = nightCanvas.getContext('2d');

  const baseColors = ['#2d3644', '#39404a', '#263240', '#3d3935'];
  const glassColors = ['#4b6a88', '#3e5770', '#54738e', '#4c5e72'];
  dctx.fillStyle = baseColors[variant % baseColors.length];
  dctx.fillRect(0, 0, w, h);

  nctx.fillStyle = '#000000';
  nctx.fillRect(0, 0, w, h);

  const cols = variant % 2 === 0 ? 8 : 6;
  const rows = 24;
  const padX = 5;
  const padY = 5;
  const cellW = w / cols;
  const cellH = h / rows;

  const winPalettes = [
    '#ffe0a3', // warm residential amber
    '#fff2d6', // soft warm white
    '#b8e4ff', // cool office cyan-white
    '#ffd178', // golden penthouse
    '#9bd5ff', // modern glass blue
  ];

  // Deterministic pseudo-random per variant
  let seed = 1337 + variant * 7919;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    // Horizontal concrete slab / balcony shadow line
    dctx.fillStyle = 'rgba(15, 20, 28, 0.45)';
    dctx.fillRect(0, r * cellH, w, 3);

    const floorLitProb = r < 2 ? 0.85 : (rand() > 0.25 ? 0.58 : 0.18);
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + padX;
      const y = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      // Daytime reflective architectural glass
      const grad = dctx.createLinearGradient(x, y, x, y + wh);
      grad.addColorStop(0, glassColors[variant % glassColors.length]);
      grad.addColorStop(1, '#1d2b3a');
      dctx.fillStyle = grad;
      dctx.fillRect(x, y, ww, wh);

      // Subtle balcony rail highlight
      if (variant % 2 === 1) {
        dctx.fillStyle = 'rgba(210, 222, 236, 0.28)';
        dctx.fillRect(x - 1, y + wh - 3, ww + 2, 2);
      }

      // Nighttime lit window
      if (rand() < floorLitProb) {
        const col = winPalettes[Math.floor(rand() * winPalettes.length)];
        const alpha = 0.55 + rand() * 0.45;
        nctx.fillStyle = col;
        nctx.globalAlpha = alpha;
        nctx.fillRect(x + 1, y + 1, ww - 2, wh - 2);
        // Subtle interior ceiling blind band
        nctx.fillStyle = '#000000';
        nctx.globalAlpha = 0.22;
        nctx.fillRect(x + 1, y + 1, ww - 2, wh * 0.28);
        nctx.globalAlpha = 1.0;
      }
    }
  }

  const dayTex = new THREE.CanvasTexture(dayCanvas);
  dayTex.colorSpace = THREE.SRGBColorSpace;
  dayTex.wrapS = THREE.RepeatWrapping;
  dayTex.wrapT = THREE.RepeatWrapping;
  dayTex.anisotropy = 4;

  const nightTex = new THREE.CanvasTexture(nightCanvas);
  nightTex.colorSpace = THREE.SRGBColorSpace;
  nightTex.wrapS = THREE.RepeatWrapping;
  nightTex.wrapT = THREE.RepeatWrapping;

  return { dayTex, nightTex };
}

// Sky Dome GLSL Shader: Atmospheric scattering + Bright Sun + God Rays + Twinkling Stars + Flowing Aurora Borealis
const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  varying vec3 vWorldDir;

  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform float uDayFactor;
  uniform float uSunsetFactor;
  uniform float uNightFactor;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  vec3 hash33(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  // Crisp, distortion-free 3D directional star layer (works uniformly across whole dome)
  vec3 starLayer(vec3 dir, float scale, float densityThresh, float sizeFactor, float t) {
    vec3 p = dir * scale;
    vec3 id = floor(p);
    vec3 gv = fract(p) - 0.5;

    float rnd = hash31(id);
    if (rnd < densityThresh) return vec3(0.0);

    vec3 j = hash33(id + 17.3) - 0.5;
    vec3 diff = gv - j * 0.62;
    float d = length(diff);

    float mag = (rnd - densityThresh) / max(0.0001, 1.0 - densityThresh);
    float radius = mix(0.055, 0.145, pow(mag, 1.8)) * sizeFactor;
    float core = smoothstep(radius, 0.0, d);
    float pinpoint = exp(-d * d / max(0.00015, radius * radius * 0.16));

    // Natural atmospheric scintillation twinkle
    float twinkle = 0.65 + 0.35 * sin(t * (2.0 + mag * 5.2) + rnd * 94.2);

    // Realistic stellar blackbody temperatures (blue-white, pure white, pale gold, soft amber)
    float temp = fract(rnd * 71.37);
    vec3 col = temp < 0.35
      ? mix(vec3(0.68, 0.84, 1.0), vec3(0.95, 0.98, 1.0), temp / 0.35)
      : (temp < 0.78
        ? mix(vec3(0.95, 0.98, 1.0), vec3(1.0, 0.94, 0.80), (temp - 0.35) / 0.43)
        : mix(vec3(1.0, 0.92, 0.75), vec3(1.0, 0.76, 0.52), (temp - 0.78) / 0.22));

    float intensity = (core * 0.75 + pinpoint * 1.45) * (0.45 + 1.55 * pow(mag, 1.5)) * twinkle;
    return col * intensity;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, -0.2, 1.0);
    float horizonMix = pow(1.0 - max(elev, 0.0), 3.2);

    // Day sky colors (crisp Mediterranean coastal azure)
    vec3 dayZenith = vec3(0.07, 0.32, 0.78);
    vec3 dayHorizon = vec3(0.54, 0.80, 0.98);
    vec3 dayCol = mix(dayZenith, dayHorizon, horizonMix);

    // Sunset / Dawn sky colors
    vec3 sunZenith = vec3(0.09, 0.12, 0.30);
    vec3 sunMid = vec3(0.56, 0.26, 0.34);
    vec3 sunHorizon = vec3(1.05, 0.46, 0.16);
    vec3 sunsetCol = mix(sunZenith, sunMid, pow(1.0 - max(elev, 0.0), 1.6));
    sunsetCol = mix(sunsetCol, sunHorizon, pow(1.0 - max(elev, 0.0), 4.6));

    // Natural ZERO-LIGHT-POLLUTION Night Sky: deep obsidian-indigo all the way down to the horizon!
    vec3 nightZenith = vec3(0.0018, 0.0032, 0.0115);
    vec3 nightHorizon = vec3(0.0045, 0.0095, 0.025);
    vec3 nightCol = mix(nightZenith, nightHorizon, pow(1.0 - max(elev, 0.0), 4.5));

    vec3 sky = dayCol * uDayFactor + sunsetCol * uSunsetFactor + nightCol * uNightFactor;

    // Bright Sun Disc + Volumetric God-Ray Halo (Morning / Day / Sunset)
    float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunVis = clamp(uDayFactor + uSunsetFactor * 1.1, 0.0, 1.0) * smoothstep(-0.06, 0.08, uSunDir.y);

    if (sunVis > 0.01) {
      vec3 sunTint = mix(vec3(1.0, 0.96, 0.88), vec3(1.18, 0.56, 0.22), uSunsetFactor);
      sky += sunTint * pow(sunAmt, 10.0) * 0.42 * sunVis;
      sky += sunTint * pow(sunAmt, 80.0) * 1.2 * sunVis;
      float disc = smoothstep(0.9985, 0.9994, sunAmt);
      sky += sunTint * disc * 5.2 * sunVis;

      // Sky-dome subtle radial sunbeam rays
      vec3 upRef = vec3(0.0, 1.0, 0.0);
      vec3 sRight = normalize(cross(upRef, normalize(uSunDir)));
      vec3 sUp = cross(normalize(uSunDir), sRight);
      vec2 sunPlane = vec2(dot(dir, sRight), dot(dir, sUp));
      float rayAngle = atan(sunPlane.y, sunPlane.x);
      float rays = 0.5 + 0.5 * sin(rayAngle * 11.0 + uTime * 0.14) * cos(rayAngle * 7.0 - uTime * 0.09);
      rays = pow(rays, 2.2);
      float beamFalloff = pow(sunAmt, 4.5) * smoothstep(0.0, 0.25, elev + 0.1);
      sky += sunTint * rays * beamFalloff * (0.28 * uDayFactor + 0.44 * uSunsetFactor) * sunVis;
    }

    // Subtle wispy sunlit clouds in day/sunset ONLY (zero clouds washing out night stars!)
    if (elev > 0.02 && (uDayFactor + uSunsetFactor) > 0.08) {
      vec2 cloudUV = dir.xz / (elev + 0.18) * 0.65 + vec2(uTime * 0.008, uTime * 0.004);
      float c = fbm(cloudUV * 2.2);
      float cloudMask = smoothstep(0.54, 0.84, c) * smoothstep(0.02, 0.22, elev);
      vec3 cloudDay = vec3(0.96, 0.98, 1.0);
      vec3 cloudSunset = mix(vec3(0.95, 0.46, 0.34), vec3(1.15, 0.78, 0.42), pow(sunAmt, 2.0));
      vec3 cloudCol = mix(cloudDay, cloudSunset, uSunsetFactor);
      sky = mix(sky, cloudCol, cloudMask * 0.38 * (uDayFactor + uSunsetFactor));
    }

    // Crystal-Clear Zero-Light-Pollution Starfield + Subtle Natural Milky Way + Clean Aurora Borealis
    if (uNightFactor > 0.02 && elev > -0.02) {
      float horizonFade = smoothstep(-0.01, 0.10, elev);

      // 1. Subtle Natural Milky Way Galactic Band + Dark Dust Rift
      vec3 mwNormal = normalize(vec3(0.32, 0.52, -0.79));
      vec3 mwU = normalize(cross(vec3(0.0, 1.0, 0.0), mwNormal));
      vec3 mwV = cross(mwNormal, mwU);
      float bandCoord = dot(dir, mwNormal);
      float bandMask = exp(-bandCoord * bandCoord * 16.0);
      vec2 mwPlane = vec2(dot(dir, mwU), dot(dir, mwV));
      float mwAngle = atan(mwPlane.y, mwPlane.x);
      float mwCloud = fbm(vec2(mwAngle * 2.8, bandCoord * 7.5));
      float dustRift = smoothstep(0.38, 0.68, fbm(vec2(mwAngle * 4.5 + 3.1, bandCoord * 12.0)));
      float mwGlow = bandMask * smoothstep(0.28, 0.78, mwCloud) * (1.0 - dustRift * 0.55);
      vec3 mwCol = mix(vec3(0.038, 0.052, 0.095), vec3(0.085, 0.092, 0.125), mwCloud);
      sky += mwCol * mwGlow * 1.15 * uNightFactor * horizonFade;

      // 2. Thousands of Crisp Twinkling Stars across 3 magnitude tiers (denser inside Milky Way!)
      float mwBoost = bandMask * 0.024;
      vec3 stars = vec3(0.0);
      stars += starLayer(dir, 140.0, 0.952 - mwBoost, 1.32, uTime) * 1.95; // Bright navigational & constellation stars
      stars += starLayer(dir, 275.0, 0.946 - mwBoost, 1.10, uTime) * 1.35; // Rich mid-magnitude starfield
      stars += starLayer(dir, 490.0, 0.935 - mwBoost * 1.4, 0.95, uTime) * 0.85; // Fine pinpoint star dust
      sky += stars * uNightFactor * horizonFade;

      // Crisp natural silver crescent/full moon disc (minimal atmospheric halo -> dark-sky clarity)
      float moonAmt = max(dot(dir, normalize(uMoonDir)), 0.0);
      sky += vec3(0.36, 0.48, 0.72) * pow(moonAmt, 96.0) * 0.18 * uNightFactor;
      sky += vec3(0.95, 0.97, 1.0) * smoothstep(0.9992, 0.99965, moonAmt) * 2.1 * uNightFactor;

      // 3. Clean Natural Aurora Borealis Curtains (sharp vertical magnetic-field rays, zero muddy fog!)
      float auroraMask = smoothstep(0.07, 0.24, elev) * smoothstep(0.86, 0.34, elev);
      if (auroraMask > 0.001) {
        vec2 aUV = dir.xz / (elev + 0.26);
        float wave1 = sin(aUV.x * 2.4 + uTime * 0.26 + sin(aUV.y * 1.7 - uTime * 0.16));
        float curtain1 = exp(-abs(aUV.y * 0.92 + wave1 * 0.44 + 0.28) * 5.2);
        float rays1 = 0.42 + 0.58 * pow(fbm(vec2(aUV.x * 6.4 + uTime * 0.2, elev * 2.2 - uTime * 0.12)), 1.3);

        float wave2 = cos(aUV.x * 1.85 - uTime * 0.21 + sin(aUV.y * 2.2 + uTime * 0.14));
        float curtain2 = exp(-abs(aUV.y * 0.88 - wave2 * 0.52 - 0.38) * 4.8);
        float rays2 = 0.40 + 0.60 * pow(fbm(vec2(aUV.x * 5.0 - uTime * 0.18, elev * 2.8 + uTime * 0.1)), 1.3);

        float verticalFade = smoothstep(0.07, 0.20, elev) * pow(1.0 - clamp((elev - 0.16) * 1.38, 0.0, 1.0), 1.55);
        float intensity = (curtain1 * rays1 * 1.05 + curtain2 * rays2 * 0.78) * verticalFade;

        vec3 auroraLow = vec3(0.04, 1.12, 0.56);   // pure oxygen-green aurora base
        vec3 auroraMid = vec3(0.05, 0.82, 0.98);   // clean glacial cyan
        vec3 auroraHigh = vec3(0.42, 0.18, 0.88);  // delicate upper nitrogen violet
        vec3 auroraCol = mix(auroraLow, auroraMid, smoothstep(0.15, 0.42, elev));
        auroraCol = mix(auroraCol, auroraHigh, smoothstep(0.42, 0.68, elev));

        sky += auroraCol * intensity * 0.96 * uNightFactor;
      }
    }

    // Clean below-horizon blend
    if (dir.y < 0.0) {
      vec3 belowCol = mix(nightZenith * 0.8, dayHorizon * 0.22, uDayFactor);
      sky = mix(sky, belowCol, clamp(-dir.y * 4.5, 0.0, 1.0));
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

// Crystal-Clear Turquoise-to-Deep-Blue Coastal Ocean GLSL Shader:
// Analytic Shore SDF + Sunlit Shallow Caustics + Razor Golden GGX/Blinn-Phong Sun-Glitter Lines
const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    // Gentle coastal ocean swell
    float w1 = sin(wp.x * 0.022 + uTime * 1.15) * cos(wp.z * 0.018 + uTime * 0.85) * 0.34;
    float w2 = sin((wp.x * 0.045 - wp.z * 0.038) + uTime * 1.65) * 0.14;
    wp.y += w1 + w2;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  varying vec3 vWorldPos;

  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyZenith;
  uniform vec3 uSunColor;
  uniform float uDayFactor;
  uniform float uSunsetFactor;
  uniform float uNightFactor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  // Signed distance to the coastal shorelines (city peninsula, south headland, east promontory)
  float sdBox2D(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  float computeShoreDistance(vec2 p) {
    // 1. Downtown waterfront seawall & western peninsula (x <= 20, z in [-225, 575])
    float dCity = sdBox2D(p - vec2(-235.0, 175.0), vec2(255.0, 405.0));
    // 2. Southern tunnel headland ellipse around (220, 375)
    vec2 ps = (p - vec2(220.0, 375.0)) / vec2(430.0, 225.0);
    float dSouth = (length(ps) - 1.0) * 265.0;
    // 3. Eastern coastal promontory ellipse around (530, 115)
    vec2 pe = (p - vec2(530.0, 115.0)) / vec2(150.0, 305.0);
    float dEast = (length(pe) - 1.0) * 190.0;
    return min(dCity, min(dSouth, dEast));
  }

  // Animated sunlit shallow-water caustics pattern
  float computeCaustics(vec2 p, float t) {
    vec2 uv1 = p * 0.24 + vec2(t * 0.28, -t * 0.21);
    vec2 uv2 = p * 0.37 + vec2(-t * 0.24, t * 0.31);
    float c1 = abs(sin(uv1.x + sin(uv1.y * 1.4 + t * 0.7)) * cos(uv1.y + cos(uv1.x * 1.3 - t * 0.6)));
    float c2 = abs(sin(uv2.x * 1.2 - cos(uv2.y + t * 0.8)) * cos(uv2.y * 1.1 + sin(uv2.x - t * 0.5)));
    float web = pow(1.0 - min(c1, c2), 4.5);
    return clamp(web, 0.0, 1.0);
  }

  // Analytical 6-octave crisp capillary ocean wave normal (creates sharp sparkling glitter streaks!)
  vec3 computeWaveNormal(vec2 p, float t, float detailFade) {
    float dx = 0.0;
    float dz = 0.0;

    float ph1 = p.x * 0.075 + p.y * 0.048 + t * 1.35;
    dx += cos(ph1) * 0.075 * 0.38;
    dz += cos(ph1) * 0.048 * 0.38;

    float ph2 = p.x * -0.13 + p.y * 0.11 + t * 1.85;
    dx += cos(ph2) * -0.13 * 0.26;
    dz += cos(ph2) * 0.11 * 0.26;

    float ph3 = p.x * 0.27 + p.y * -0.21 + t * 2.45;
    dx += cos(ph3) * 0.27 * 0.15;
    dz += cos(ph3) * -0.21 * 0.15;

    float ph4 = p.x * 0.56 + p.y * 0.44 - t * 3.15;
    dx += cos(ph4) * 0.56 * 0.085 * (0.4 + 0.6 * detailFade);
    dz += cos(ph4) * 0.44 * 0.085 * (0.4 + 0.6 * detailFade);

    float ph5 = p.x * -1.05 + p.y * 0.82 + t * 3.95;
    dx += cos(ph5) * -1.05 * 0.052 * (0.35 + 0.65 * detailFade);
    dz += cos(ph5) * 0.82 * 0.052 * (0.35 + 0.65 * detailFade);

    // High-frequency crisp glitter facets (perpendicular to sun streaks)
    float ph6 = p.x * 1.95 - p.y * 1.65 - t * 4.7;
    dx += cos(ph6) * 1.95 * 0.026 * (0.3 + 0.7 * detailFade);
    dz += cos(ph6) * -1.65 * 0.026 * (0.3 + 0.7 * detailFade);

    return normalize(vec3(-dx, 1.0, -dz));
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    float detailFade = 1.0 - smoothstep(240.0, 1400.0, dist);
    vec3 N = computeWaveNormal(vWorldPos.xz, uTime, detailFade);

    // Schlick Fresnel
    float NdotV = max(dot(N, V), 0.001);
    float fresnel = 0.03 + 0.97 * pow(1.0 - NdotV, 4.6);

    // Analytic shoreline depth for crystal-clear turquoise shallows -> deep clear sapphire blue
    float shoreDist = max(computeShoreDistance(vWorldPos.xz), 0.0);
    float shallow = exp(-shoreDist / 58.0);
    float veryShallow = exp(-shoreDist / 20.0);

    vec3 deepDay = vec3(0.006, 0.078, 0.255);
    vec3 midDay = vec3(0.012, 0.30, 0.55);
    vec3 turqDay = vec3(0.055, 0.70, 0.74);
    vec3 sandTint = vec3(0.76, 0.69, 0.50);

    vec3 waterDay = mix(deepDay, midDay, smoothstep(0.0, 0.55, shallow));
    waterDay = mix(waterDay, turqDay, smoothstep(0.28, 0.92, shallow));
    // Translucent sunlit sandy bottom peeking through crystal-clear shallows
    waterDay = mix(waterDay, sandTint * vec3(0.62, 0.95, 0.92), veryShallow * 0.44);

    // Sunlit animated underwater caustics in shallow coastal turquoise zone
    float sunDayVis = clamp(uDayFactor + uSunsetFactor * 0.55, 0.0, 1.0);
    if (shallow > 0.04 && sunDayVis > 0.05) {
      float caust = computeCaustics(vWorldPos.xz, uTime);
      vec3 caustCol = mix(vec3(0.45, 1.0, 0.96), vec3(1.0, 0.78, 0.45), uSunsetFactor);
      waterDay += caustCol * caust * shallow * 0.44 * sunDayVis * (1.0 - smoothstep(140.0, 620.0, dist));
    }

    // Subtle white shoreline wave foam lapping the sandy coast
    float waveLap = sin(shoreDist * 0.55 - uTime * 2.4 + sin(vWorldPos.z * 0.06) * 2.5);
    float foam = smoothstep(9.5, 0.5, shoreDist) * smoothstep(0.15, 0.85, waveLap * 0.5 + 0.5);
    waterDay = mix(waterDay, vec3(0.90, 0.96, 0.98), foam * 0.55 * (0.35 + 0.65 * sunDayVis));

    // Blend smoothly into sunset & dark-sky night ocean tones
    vec3 deepNight = vec3(0.002, 0.008, 0.024);
    vec3 shallowNight = vec3(0.005, 0.026, 0.048);
    vec3 waterNight = mix(deepNight, shallowNight, shallow * 0.75);

    vec3 waterBody = waterDay * uDayFactor
      + mix(waterDay * vec3(0.62, 0.52, 0.66), vec3(0.05, 0.08, 0.16), 0.38) * uSunsetFactor
      + waterNight * uNightFactor;

    // Sky reflection
    vec3 R = reflect(-V, N);
    vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(pow(max(R.y, 0.0), 0.55), 0.0, 1.0));

    // Natural Aurora reflection on dark crystal ocean at night (clean, no muddy urban smog!)
    if (uNightFactor > 0.05) {
      float auroraWave = 0.5 + 0.5 * sin(vWorldPos.x * 0.011 + uTime * 0.42 + N.x * 9.0);
      vec3 auroraRefl = mix(vec3(0.03, 0.68, 0.44), vec3(0.06, 0.46, 0.78), auroraWave);
      skyRefl += auroraRefl * 0.24 * uNightFactor * smoothstep(0.0, 0.6, R.y + 0.15);
    }

    // Keep crystal turquoise water clear and luminous at steeper look angles, reflective at grazing angles
    float reflMix = clamp(fresnel * (0.92 - shallow * 0.30 * uDayFactor), 0.06, 0.92);
    vec3 color = mix(waterBody, skyRefl, reflMix);

    // Sharp, Bright Golden Sun-Glitter Reflection Lines (Multi-Tier GGX/Blinn-Phong Specular Streak!)
    vec3 L = normalize(uSunDir);
    float sunUp = smoothstep(-0.04, 0.07, L.y);
    if (sunUp > 0.01 && (uDayFactor + uSunsetFactor) > 0.05) {
      vec3 H = normalize(L + V);
      float NdotH = max(dot(N, H), 0.0);

      // Broad warm golden water path + crisp horizontal glitter ribbons + razor HDR diamond sparkles
      float broadPath = pow(NdotH, 72.0) * 0.55;
      float glitterRibbons = pow(NdotH, 460.0) * 3.8;
      float razorDiamond = pow(NdotH, 1950.0) * 14.0;

      // Subtle animated wave-crest scintillation along the sun path
      float sparkleMod = 0.75 + 0.25 * sin(vWorldPos.x * 0.85 + vWorldPos.z * 0.65 + uTime * 6.5);
      vec3 goldSparkle = mix(vec3(1.38, 1.04, 0.46), vec3(1.42, 0.70, 0.20), uSunsetFactor);
      float dayBoost = uDayFactor * 1.15 + uSunsetFactor * 1.55;
      color += goldSparkle * (broadPath + (glitterRibbons + razorDiamond) * sparkleMod) * sunUp * dayBoost;
    }

    // Crisp silver moonlight reflection ribbon at night
    if (uNightFactor > 0.1) {
      vec3 Lm = normalize(vec3(-0.35, 0.42, -0.82));
      vec3 Hm = normalize(Lm + V);
      float mNdotH = max(dot(N, Hm), 0.0);
      float moonStreak = pow(mNdotH, 240.0) * 0.95 + pow(mNdotH, 1200.0) * 2.8;
      color += vec3(0.72, 0.86, 1.15) * moonStreak * uNightFactor;
    }

    // Exponential atmospheric horizon fog blend
    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

export class CoastalEnvironment {
  constructor(scene, track) {
    this.scene = scene;
    this.track = track;
    this.group = new THREE.Group();
    scene.add(this.group);

    // Dynamic Auto Day-Night Cycle (starts in Golden Morning -> Day -> Sunset -> Aurora Night -> Dawn)
    // Hours 0..24: 8.5 = crisp bright morning with golden sun-glitter on the ocean
    this.timeOfDay = 8.8;
    this.cycleMode = 'auto'; // 'auto' | 'clock' | 'day' | 'sunset' | 'night'
    this.cycleSpeed = 0.095; // full 24h cycle every ~4 minutes of driving so player sees all moods naturally

    this.sunDir = new THREE.Vector3(0.55, 0.55, -0.6).normalize();
    this.moonDir = new THREE.Vector3(-0.35, 0.42, -0.82).normalize();
    this.dayFactor = 1;
    this.sunsetFactor = 0;
    this.nightFactor = 0;

    this.buildingNightMaterials = [];
    this.cityGlowMaterials = [];

    this._buildLights();
    this._buildSkyDome();
    this._buildOcean();
    this._buildTerrainAndPromenade();
    this._buildCitySkyline();
    this._buildPalmsAndCoastalCliffs();
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x26303d, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4df, 2.8);
    this.sunLight.position.set(160, 180, -140);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const d = 95;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.scene.fog = new THREE.FogExp2(0x7fb4e8, 0.00072);
  }

  _buildSkyDome() {
    this.skyUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir.clone() },
      uMoonDir: { value: this.moonDir.clone() },
      uDayFactor: { value: 1.0 },
      uSunsetFactor: { value: 0.0 },
      uNightFactor: { value: 0.0 },
    };

    const skyGeo = new THREE.SphereGeometry(2200, 40, 24);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    this.scene.add(this.skyMesh);
  }

  _buildOcean() {
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir.clone() },
      uSkyHorizon: { value: new THREE.Color(0x8ecaff) },
      uSkyZenith: { value: new THREE.Color(0x1655c6) },
      uSunColor: { value: new THREE.Color(0xfff1cc) },
      uDayFactor: { value: 1.0 },
      uSunsetFactor: { value: 0.0 },
      uNightFactor: { value: 0.0 },
      uFogColor: { value: new THREE.Color(0x7fb4e8) },
      uFogDensity: { value: 0.00055 },
    };

    const oceanGeo = new THREE.PlaneGeometry(3800, 3800, 64, 64);
    oceanGeo.rotateX(-Math.PI * 0.5);
    const oceanMat = new THREE.ShaderMaterial({
      vertexShader: OCEAN_VERTEX_SHADER,
      fragmentShader: OCEAN_FRAGMENT_SHADER,
      uniforms: this.oceanUniforms,
      fog: false,
    });

    this.oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    this.oceanMesh.position.set(160, 0, 80);
    this.group.add(this.oceanMesh);
  }

  _buildTerrainAndPromenade() {
    // Inland city terrace / peninsula ground pad on the west side (-x) & south headland
    // Carefully kept away from the Bay Bridge water span so the bridge crosses pure crystal ocean!
    const landMat = new THREE.MeshStandardMaterial({
      color: 0x262f39,
      roughness: 0.9,
      metalness: 0.05,
    });
    const sandMat = new THREE.MeshStandardMaterial({
      color: 0xd9c398,
      roughness: 0.92,
      metalness: 0.02,
    });

    // Main downtown coastal land shelf (west of waterfront road, x from -480 to -16, z from -220 to +560)
    const cityBase = new THREE.Mesh(new THREE.BoxGeometry(470, 9.0, 820), landMat);
    cityBase.position.set(-252, 2.2, 165);
    cityBase.receiveShadow = true;
    this.group.add(cityBase);

    // Southern headland island for the coastal tunnel & eastern hillside + sandy beach ring
    const southLand = new THREE.Mesh(new THREE.CylinderGeometry(285, 325, 11.5, 28), landMat);
    southLand.scale.set(1.42, 1.0, 0.72);
    southLand.position.set(220, 3.8, 375);
    southLand.receiveShadow = true;
    this.group.add(southLand);

    const southBeach = new THREE.Mesh(new THREE.CylinderGeometry(312, 345, 2.4, 28), sandMat);
    southBeach.scale.set(1.42, 1.0, 0.72);
    southBeach.position.set(220, 0.25, 375);
    southBeach.receiveShadow = true;
    this.group.add(southBeach);

    // Eastern coastal promontory beneath the banked ocean sweeper + sandy beach shelf
    const eastLand = new THREE.Mesh(new THREE.CylinderGeometry(165, 200, 10.0, 24), landMat);
    eastLand.scale.set(0.75, 1.0, 1.6);
    eastLand.position.set(530, 3.2, 115);
    this.group.add(eastLand);

    const eastBeach = new THREE.Mesh(new THREE.CylinderGeometry(188, 224, 2.2, 24), sandMat);
    eastBeach.scale.set(0.75, 1.0, 1.6);
    eastBeach.position.set(530, 0.25, 115);
    eastBeach.receiveShadow = true;
    this.group.add(eastBeach);

    // Concrete seawall promenade + golden sandy waterfront beach strip along the start straight
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x4b535e, roughness: 0.75, metalness: 0.1 });
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(4.5, 7.2, 420), wallMat);
    seawall.position.set(17.5, 3.6, 55);
    this.group.add(seawall);

    const waterfrontSand = new THREE.Mesh(new THREE.BoxGeometry(18.0, 1.8, 440), sandMat);
    waterfrontSand.position.set(26.5, 0.35, 55);
    waterfrontSand.receiveShadow = true;
    this.group.add(waterfrontSand);
  }

  _isClearOfTrack(x, z, minDist) {
    const frames = this.track.frames;
    const minSq = minDist * minDist;
    for (let i = 0; i < frames.length; i += 3) {
      const p = frames[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    // Strictly keep all buildings outside the hollow tunnel headland envelope!
    if (this.track.tunnelFrames) {
      const tMinSq = (minDist + 34) * (minDist + 34);
      for (let i = 0; i < this.track.tunnelFrames.length; i += 2) {
        const p = this.track.tunnelFrames[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        if (dx * dx + dz * dz < tMinSq) return false;
      }
    }
    return true;
  }

  _buildCitySkyline() {
    // 4 architectural facade material variants with dynamic night window glow
    const buildingMats = [];
    for (let v = 0; v < 4; v++) {
      const { dayTex, nightTex } = createBuildingTextures(v);
      const mat = new THREE.MeshStandardMaterial({
        map: dayTex,
        emissiveMap: nightTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.0,
        roughness: 0.35,
        metalness: 0.42,
      });
      buildingMats.push(mat);
      this.buildingNightMaterials.push(mat);
    }

    const roofMat = new THREE.MeshStandardMaterial({ color: 0x202630, roughness: 0.7, metalness: 0.3 });
    const neonTrimColors = [0xffcf6a, 0x38d8ff, 0xff5a5a, 0x6bffb8];
    const neonMats = neonTrimColors.map((c) => {
      const m = new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 0.2,
        roughness: 0.15,
      });
      this.cityGlowMaterials.push(m);
      return m;
    });

    // Deterministic seeded PRNG for architectural skyline placement
    let seed = 4207;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // High-density waterfront downtown corridor on the LEFT (-x) of the start straight + inland skyline depth
    const candidates = [];

    // 1. Prime waterfront front-row skyline along x = -38..-68, z = -200..+320
    for (let z = -195; z <= 310; z += 34) {
      candidates.push({
        x: -44 - rand() * 14,
        z: z + (rand() - 0.5) * 10,
        w: 22 + rand() * 12,
        d: 22 + rand() * 12,
        h: 58 + rand() * 98,
        hero: true,
      });
    }

    // 2. Second & third tier dramatic towers behind waterfront (creating deep parallax skyline!)
    for (let row = 0; row < 4; row++) {
      const bx = -95 - row * 56;
      for (let z = -230; z <= 410; z += 44) {
        candidates.push({
          x: bx + (rand() - 0.5) * 18,
          z: z + (rand() - 0.5) * 18,
          w: 26 + rand() * 18,
          d: 26 + rand() * 18,
          h: 65 + rand() * 145 + (row === 1 ? 35 : 0),
          hero: row === 0,
        });
      }
    }

    // 3. Coastal resort towers along the inner southern bay hillside
    for (let i = 0; i < 24; i++) {
      const x = 40 + rand() * 340;
      const z = 180 + rand() * 220;
      candidates.push({
        x,
        z,
        w: 20 + rand() * 16,
        d: 20 + rand() * 16,
        h: 42 + rand() * 75,
        hero: false,
      });
    }

    const baseY = 6.5;
    for (let idx = 0; idx < candidates.length; idx++) {
      const b = candidates[idx];
      const clearance = Math.max(b.w, b.d) * 0.65 + 21;
      if (!this._isClearOfTrack(b.x, b.z, clearance)) continue;

      const mat = buildingMats[idx % buildingMats.length];
      const bGroup = new THREE.Group();
      bGroup.position.set(b.x, baseY, b.z);

      // Main tower shaft
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), mat);
      shaft.position.y = b.h * 0.5;
      bGroup.add(shaft);

      // Architectural setback crown on taller skyscrapers
      if (b.h > 85) {
        const crownH = b.h * 0.24;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.72, crownH, b.d * 0.72), mat);
        crown.position.y = b.h + crownH * 0.5;
        bGroup.add(crown);

        // Glowing architectural crown light band (looks extraordinary reflecting on wet roads at night!)
        const stripMat = neonMats[idx % neonMats.length];
        const band = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.74, 0.9, b.d * 0.74), stripMat);
        band.position.y = b.h + crownH - 1.2;
        bGroup.add(band);

        // Rooftop spire
        if (b.h > 125) {
          const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 24, 6), roofMat);
          spire.position.y = b.h + crownH + 12;
          bGroup.add(spire);
        }
      } else {
        // Rooftop parapet cap
        const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w + 0.6, 1.4, b.d + 0.6), roofMat);
        cap.position.y = b.h + 0.7;
        bGroup.add(cap);
      }

      // Balcony ledges on hero waterfront buildings
      if (b.hero) {
        const balcMat = roofMat;
        for (let bh = 16; bh < b.h - 10; bh += 14) {
          const ledge = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, b.d * 0.86), balcMat);
          ledge.position.set(b.w * 0.5 + 0.5, bh, 0);
          bGroup.add(ledge);
        }
      }

      this.group.add(bGroup);
    }
  }

  _buildPalmsAndCoastalCliffs() {
    // Realistic coastal palm trees with curved trunks and 6 arching fronds (instanced for 60 FPS)
    const trunkGeo = new THREE.CylinderGeometry(0.15, 0.32, 9.0, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4936, roughness: 0.9 });
    // Tapered arching palm frond blade
    const frondGeo = new THREE.BoxGeometry(0.55, 0.08, 3.6);
    frondGeo.translate(0, 0, 1.8);
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x1e643a, roughness: 0.72, metalness: 0.05 });

    const trunkMats = [];
    const frondMats = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < this.track.frames.length; i += 14) {
      const f = this.track.frames[i];
      if (f.inTunnel || f.onBridge) continue;
      const side = (f.u < 0.16 || f.u > 0.86) ? -1 : 1;
      const p = f.pos.clone().addScaledVector(f.right, side * (this.track.halfWidth + 5.2));
      if (p.y < 6.0) continue;

      const scale = 0.88 + (i % 4) * 0.11;
      dummy.position.set(p.x, p.y + 4.3 * scale, p.z);
      dummy.rotation.set(Math.sin(i) * 0.07, i * 1.1, Math.cos(i) * 0.07);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());

      const crownY = p.y + 8.7 * scale;
      for (let k = 0; k < 6; k++) {
        const yaw = (k / 6) * Math.PI * 2 + i * 0.7;
        dummy.position.set(p.x, crownY, p.z);
        dummy.rotation.set(0.38 + (k % 2) * 0.16, yaw, 0, 'YXZ');
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        frondMats.push(dummy.matrix.clone());
      }
    }

    if (trunkMats.length > 0) {
      const tInst = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkMats.length);
      trunkMats.forEach((m, i) => tInst.setMatrixAt(i, m));
      this.group.add(tInst);

      const fInst = new THREE.InstancedMesh(frondGeo, frondMat, frondMats.length);
      frondMats.forEach((m, i) => fInst.setMatrixAt(i, m));
      this.group.add(fInst);
    }
  }

  setCycleMode(mode) {
    this.cycleMode = mode;
    if (mode === 'day') this.timeOfDay = 10.2;
    else if (mode === 'sunset') this.timeOfDay = 18.2;
    else if (mode === 'night') this.timeOfDay = 23.2;
  }

  getTimeLabel() {
    if (this.cycleMode === 'clock') {
      const h = Math.floor(this.timeOfDay);
      const m = Math.floor((this.timeOfDay - h) * 60);
      return `CLK ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    if (this.cycleMode === 'day') return 'DAY';
    if (this.cycleMode === 'sunset') return 'SUNSET';
    if (this.cycleMode === 'night') return 'NIGHT';
    // Auto mode displays live phase
    if (this.nightFactor > 0.55) return 'AUTO • NIGHT';
    if (this.sunsetFactor > 0.45) return this.timeOfDay < 12 ? 'AUTO • DAWN' : 'AUTO • SUNSET';
    return 'AUTO • DAY';
  }

  update(dt, elapsed, cameraPos, playerPos) {
    // Advance Dynamic Auto Day-Night Cycle (or sync device clock)
    if (this.cycleMode === 'auto') {
      this.timeOfDay = (this.timeOfDay + dt * this.cycleSpeed) % 24;
    } else if (this.cycleMode === 'clock') {
      const now = new Date();
      this.timeOfDay = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    }

    // Compute Sun Elevation & Azimuth smoothly across 0..24h
    // 6:00 sunrise (east +x), 12:00 zenith, 18:00 sunset (west/ocean), 0:00 midnight
    const sunAngle = ((this.timeOfDay - 6.0) / 24.0) * Math.PI * 2;
    const sunY = Math.sin(sunAngle) * 0.72;
    const sunX = Math.cos(sunAngle) * 0.85;
    const sunZ = -0.52;
    this.sunDir.set(sunX, sunY, sunZ).normalize();

    // Blend factors for Morning/Day, Golden Sunset/Dawn, and Starry Aurora Night
    const dayRaw = THREE.MathUtils.smoothstep(sunY, 0.08, 0.34);
    const nightRaw = 1.0 - THREE.MathUtils.smoothstep(sunY, -0.18, 0.04);
    const sunsetRaw = Math.max(0, 1.0 - dayRaw - nightRaw);
    const sum = dayRaw + sunsetRaw + nightRaw || 1;
    this.dayFactor = dayRaw / sum;
    this.sunsetFactor = sunsetRaw / sum;
    this.nightFactor = nightRaw / sum;

    const blendRGB = (out, c1, w1, c2, w2, c3, w3) => {
      out.setRGB(
        c1.r * w1 + c2.r * w2 + c3.r * w3,
        c1.g * w1 + c2.g * w2 + c3.g * w3,
        c1.b * w1 + c2.b * w2 + c3.b * w3
      );
      return out;
    };

    // Update Sky Dome
    this.skyMesh.position.copy(cameraPos);
    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uSunDir.value.copy(this.sunDir);
    this.skyUniforms.uDayFactor.value = this.dayFactor;
    this.skyUniforms.uSunsetFactor.value = this.sunsetFactor;
    this.skyUniforms.uNightFactor.value = this.nightFactor;

    // Compute cohesive Soft Coastal Horizon Fog (warm golden sunset mist + crisp zero-haze obsidian night!)
    const fogDay = new THREE.Color(0x90c4f0);
    const fogSunset = new THREE.Color(0xdd8252);
    const fogNight = new THREE.Color(0x030712);
    const fogColor = blendRGB(new THREE.Color(), fogDay, this.dayFactor, fogSunset, this.sunsetFactor, fogNight, this.nightFactor);

    this.scene.fog.color.copy(fogColor);
    const fogDensity = 0.00054 * this.dayFactor + 0.00080 * this.sunsetFactor + 0.00030 * this.nightFactor;
    this.scene.fog.density = fogDensity;

    // Update Ocean Uniforms
    this.oceanUniforms.uTime.value = elapsed;
    this.oceanUniforms.uSunDir.value.copy(this.sunDir);
    this.oceanUniforms.uDayFactor.value = this.dayFactor;
    this.oceanUniforms.uSunsetFactor.value = this.sunsetFactor;
    this.oceanUniforms.uNightFactor.value = this.nightFactor;
    this.oceanUniforms.uFogColor.value.copy(fogColor);
    this.oceanUniforms.uFogDensity.value = fogDensity;

    blendRGB(
      this.oceanUniforms.uSkyHorizon.value,
      new THREE.Color(0x8ecaff), this.dayFactor,
      new THREE.Color(0xf58442), this.sunsetFactor,
      new THREE.Color(0x040a18), this.nightFactor
    );

    blendRGB(
      this.oceanUniforms.uSkyZenith.value,
      new THREE.Color(0x1656c6), this.dayFactor,
      new THREE.Color(0x28275c), this.sunsetFactor,
      new THREE.Color(0x01030a), this.nightFactor
    );

    // Update Directional Sun/Moon Shadow Light following player
    const activeDir = this.nightFactor > 0.65 ? this.moonDir : this.sunDir;
    this.sunLight.position.copy(playerPos).addScaledVector(activeDir, 145);
    this.sunLight.target.position.copy(playerPos);
    this.sunLight.target.updateMatrixWorld();

    blendRGB(
      this.sunLight.color,
      new THREE.Color(0xfff5e2), this.dayFactor,
      new THREE.Color(0xff9248), this.sunsetFactor,
      new THREE.Color(0x7aa8ff), this.nightFactor
    );

    this.sunLight.intensity = 2.9 * this.dayFactor + 2.2 * this.sunsetFactor + 0.72 * this.nightFactor;

    // Hemisphere fill light (gives rich Aurora teal/blue ambient bounce at night!)
    blendRGB(
      this.hemiLight.color,
      new THREE.Color(0x98ceff), this.dayFactor,
      new THREE.Color(0xff9b6a), this.sunsetFactor,
      new THREE.Color(0x226878), this.nightFactor
    );
    blendRGB(
      this.hemiLight.groundColor,
      new THREE.Color(0x2a3340), this.dayFactor,
      new THREE.Color(0x241c24), this.sunsetFactor,
      new THREE.Color(0x121826), this.nightFactor
    );
    this.hemiLight.intensity = 0.85 * this.dayFactor + 0.65 * this.sunsetFactor + 0.58 * this.nightFactor;

    // Modulate City Skyline illuminated night windows & neon trims
    const cityWindowGlow = this.nightFactor * 2.15 + this.sunsetFactor * 0.95;
    for (const m of this.buildingNightMaterials) {
      m.emissiveIntensity = cityWindowGlow;
    }
    const neonGlow = 0.12 + this.nightFactor * 2.8 + this.sunsetFactor * 1.25;
    for (const m of this.cityGlowMaterials) {
      m.emissiveIntensity = neonGlow;
    }

    // Update track streetlamps & wet reflection responsiveness
    this.track.updateTimeOfDay(this.nightFactor, this.sunsetFactor);
  }
}
