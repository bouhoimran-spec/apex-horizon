import * as THREE from 'three';

// Shared procedural carbon-fiber weave texture
let cachedCarbonTextures = null;
function getCarbonTextures() {
  if (cachedCarbonTextures) return cachedCarbonTextures;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, size, size);

  const step = 8;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const diag = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = diag ? '#252a34' : '#0f1217';
      ctx.fillRect(x, y, step - 1, step - 1);
      ctx.fillStyle = diag ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, y, step * 0.5, step * 0.5);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 14);
  map.anisotropy = 4;

  cachedCarbonTextures = { map };
  return cachedCarbonTextures;
}

// Shared soft ambient-occlusion contact shadow texture for grounded vehicles
let cachedShadowTexture = null;
function getContactShadowTexture() {
  if (cachedShadowTexture) return cachedShadowTexture;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  // Soft multi-layer elliptical underbody shadow
  const g1 = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.08, size * 0.5, size * 0.5, size * 0.48);
  g1.addColorStop(0.0, 'rgba(0, 0, 0, 0.88)');
  g1.addColorStop(0.42, 'rgba(0, 0, 0, 0.72)');
  g1.addColorStop(0.74, 'rgba(0, 0, 0, 0.28)');
  g1.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  cachedShadowTexture = tex;
  return tex;
}

function createContactShadowMesh(width, length) {
  const geo = new THREE.PlaneGeometry(width, length);
  geo.rotateX(-Math.PI * 0.5);
  const mat = new THREE.MeshBasicMaterial({
    map: getContactShadowTexture(),
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.035;
  mesh.renderOrder = 3;
  return mesh;
}

// Shared soft radial glow texture for police siren ground light splashes
let cachedGlowTexture = null;
function getGlowTexture() {
  if (cachedGlowTexture) return cachedGlowTexture;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  cachedGlowTexture = new THREE.CanvasTexture(c);
  return cachedGlowTexture;
}

// Smooth Class-A Automotive Surface Loft Builder
// Cross-sections run from front nose (-Z, u=0) to rear tail (+Z, u=1).
// Each section: { z, hw, yBot, yTop, shoulder, topPow, botPow, tumble, crownBoost, hoodDip }
function createLoftedBodyGeometry(rawSections, stepsPerSeg = 4, radialSegs = 36) {
  // Catmull-Rom interpolate all scalar parameters cleanly across stations
  const catmull = (p0, p1, p2, p3, t) => {
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
      (2 * p1) +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
  };

  const keys = ['z', 'hw', 'yBot', 'yTop', 'shoulder', 'topPow', 'botPow', 'tumble', 'crownBoost', 'hoodDip'];
  const getVal = (sec, k) => {
    if (sec[k] !== undefined) return sec[k];
    if (k === 'shoulder') return 0.38;
    if (k === 'topPow') return 2.2;
    if (k === 'botPow') return 2.2;
    if (k === 'tumble') return 0.88;
    return 0;
  };

  const sections = [];
  const M = rawSections.length;
  for (let i = 0; i < M - 1; i++) {
    const s0 = rawSections[Math.max(0, i - 1)];
    const s1 = rawSections[i];
    const s2 = rawSections[i + 1];
    const s3 = rawSections[Math.min(M - 1, i + 2)];
    const count = i === M - 2 ? stepsPerSeg : stepsPerSeg - 1;
    for (let k = 0; k <= count; k++) {
      const t = k / stepsPerSeg;
      const obj = {};
      for (const key of keys) {
        obj[key] = catmull(getVal(s0, key), getVal(s1, key), getVal(s2, key), getVal(s3, key), t);
      }
      obj.hw = Math.max(0.05, obj.hw);
      obj.yTop = Math.max(obj.yBot + 0.04, obj.yTop);
      obj.topPow = Math.max(1.2, obj.topPow);
      obj.botPow = Math.max(1.2, obj.botPow);
      sections.push(obj);
    }
  }

  const zMin = sections[0].z;
  const zMax = sections[sections.length - 1].z;
  const zSpan = Math.max(0.001, zMax - zMin);

  const positions = [];
  const uvs = [];
  const indices = [];

  const S = sections.length;
  const row = radialSegs + 1;

  for (let s = 0; s < S; s++) {
    const sec = sections[s];
    const u = (sec.z - zMin) / zSpan;
    const h = sec.yTop - sec.yBot;
    const yMid = sec.yBot + h * sec.shoulder;
    const hTop = Math.max(0.01, sec.yTop - yMid);
    const hBot = Math.max(0.01, yMid - sec.yBot);

    for (let a = 0; a <= radialSegs; a++) {
      const v = a / radialSegs;
      const theta = -Math.PI * 0.5 + v * Math.PI * 2;
      const ct = Math.cos(theta);
      const st = Math.sin(theta);

      let x;
      let y;
      if (st >= 0) {
        // Upper sculptural body & tumblehome crown
        const p = 2.0 / sec.topPow;
        const sx = Math.sign(ct) * Math.pow(Math.abs(ct), p);
        const sy = Math.pow(st, p);
        const taper = 1.0 - (1.0 - sec.tumble) * sy * sy;
        x = sx * sec.hw * taper;
        y = yMid + sy * hTop;
        // Subtle sculpted fender arches & central hood power-bulge/scoop
        const sideArch = Math.pow(Math.sin(Math.min(1, Math.abs(sx)) * Math.PI), 2.0) * sy;
        y += sec.crownBoost * sideArch;
        y -= sec.hoodDip * Math.pow(1.0 - Math.min(1, Math.abs(sx)), 2.2) * sy;
      } else {
        // Lower aerodynamic rocker tuck
        const p = 2.0 / sec.botPow;
        const sx = Math.sign(ct) * Math.pow(Math.abs(ct), p);
        const sy = -Math.pow(-st, p);
        x = sx * sec.hw * (0.92 + 0.08 * (1 + sy));
        y = yMid + sy * hBot;
      }

      positions.push(x, y, sec.z);
      uvs.push(u, v);
    }
  }

  // Outward-facing CCW side quads
  for (let s = 0; s < S - 1; s++) {
    for (let a = 0; a < radialSegs; a++) {
      const p00 = s * row + a;
      const p01 = p00 + 1;
      const p10 = p00 + row;
      const p11 = p10 + 1;
      indices.push(p00, p01, p10, p01, p11, p10);
    }
  }

  // Front nose cap (outward normal -Z)
  const frontCenterIdx = positions.length / 3;
  const sF = sections[0];
  positions.push(0, (sF.yBot + sF.yTop) * 0.5, sF.z - 0.03);
  uvs.push(0, 0.5);
  for (let a = 0; a < radialSegs; a++) {
    indices.push(frontCenterIdx, a + 1, a);
  }

  // Rear tail cap (outward normal +Z)
  const rearCenterIdx = positions.length / 3;
  const sR = sections[S - 1];
  const rBase = (S - 1) * row;
  positions.push(0, (sR.yBot + sR.yTop) * 0.5, sR.z + 0.02);
  uvs.push(1, 0.5);
  for (let a = 0; a < radialSegs; a++) {
    indices.push(rearCenterIdx, rBase + a, rBase + a + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export const SUPERCAR_PAINTS = {
  gold: {
    name: 'Liquid Gold',
    swatch: '#d9a438',
    color: 0xdba334,
    sheen: 0xffe29c,
    metalness: 0.9,
    roughness: 0.12,
    iridescence: 0.48,
    caliper: 0xcc1822,
    carbonBody: false,
  },
  rosso: {
    name: 'Rosso Corsa Red',
    swatch: '#cc1224',
    color: 0xcc1024,
    sheen: 0xff5a4a,
    metalness: 0.9,
    roughness: 0.11,
    iridescence: 0.34,
    caliper: 0xe6b422,
    carbonBody: false,
  },
  sapphire: {
    name: 'Sapphire Blue',
    swatch: '#1356d4',
    color: 0x0f50cc,
    sheen: 0x4ae0ff,
    metalness: 0.9,
    roughness: 0.12,
    iridescence: 0.55,
    caliper: 0xffaa1d,
    carbonBody: false,
  },
  emerald: {
    name: 'Emerald',
    swatch: '#0b8750',
    color: 0x08804c,
    sheen: 0x48ffc0,
    metalness: 0.9,
    roughness: 0.12,
    iridescence: 0.5,
    caliper: 0xe8b84a,
    carbonBody: false,
  },
  carbon: {
    name: 'Stealth Carbon',
    swatch: '#232832',
    color: 0x1e222b,
    sheen: 0x586578,
    metalness: 0.65,
    roughness: 0.18,
    iridescence: 0.2,
    caliper: 0xe8b84a,
    carbonBody: true,
  },
  silver: {
    name: 'Titanium Silver',
    swatch: '#cfd8e4',
    color: 0xcbd4e0,
    sheen: 0xffffff,
    metalness: 0.94,
    roughness: 0.10,
    iridescence: 0.28,
    caliper: 0xd61c24,
    carbonBody: false,
  },
};

const _wheelGeoCache = new Map();
let _sharedDrumMat = null;

function _mergeStaticGeometries(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint16Array(totalIdx);
  let vOff = 0;
  let iOff = 0;
  for (let i = 0; i < geos.length; i++) {
    const g = geos[i];
    const pos = g.attributes.position.array;
    const norm = g.attributes.normal.array;
    const uv = g.attributes.uv.array;
    const vCount = g.attributes.position.count;
    positions.set(pos, vOff * 3);
    normals.set(norm, vOff * 3);
    uvs.set(uv, vOff * 2);
    if (g.index) {
      const idx = g.index.array;
      for (let k = 0; k < idx.length; k++) indices[iOff + k] = idx[k] + vOff;
      iOff += idx.length;
    } else {
      for (let k = 0; k < vCount; k++) indices[iOff + k] = vOff + k;
      iOff += vCount;
    }
    vOff += vCount;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

function _getWheelGeometries(isFront) {
  const key = isFront ? 'F' : 'R';
  if (_wheelGeoCache.has(key)) return _wheelGeoCache.get(key);

  const wheelRadius = isFront ? 0.36 : 0.385;
  const tireWidth = isFront ? 0.29 : 0.35;

  const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, tireWidth, 24);
  tireGeo.rotateZ(Math.PI * 0.5);

  const barrelGeo = new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, tireWidth + 0.015, 22, 1, true);
  barrelGeo.rotateZ(Math.PI * 0.5);

  const drumGeo = new THREE.CylinderGeometry(wheelRadius * 0.67, wheelRadius * 0.67, tireWidth * 0.88, 18);
  drumGeo.rotateZ(Math.PI * 0.5);

  // Forged 5-twin-Y-spoke alloy wheel face (20 spokes merged into 1 single static draw call!)
  const spokeCount = 5;
  const spokeLen = wheelRadius * 0.67;
  const spokeParts = [];
  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const posV = new THREE.Vector3();
  const oneV = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < spokeCount; i++) {
    const baseAngle = (i / spokeCount) * Math.PI * 2;
    for (const sgn of [-1, 1]) {
      const ang = baseAngle + sgn * 0.17;
      const rMid = spokeLen * 0.52;
      euler.set(-ang - sgn * 0.16, 0, 0);
      quat.setFromEuler(euler);
      for (const xSide of [tireWidth * 0.44, -tireWidth * 0.44]) {
        const g = new THREE.BoxGeometry(0.032, spokeLen, 0.028);
        posV.set(xSide, Math.cos(ang) * rMid, Math.sin(ang) * rMid);
        mat4.compose(posV, quat, oneV);
        g.applyMatrix4(mat4);
        spokeParts.push(g);
      }
    }
  }
  const spokesGeo = _mergeStaticGeometries(spokeParts);

  const hubGeo = new THREE.CylinderGeometry(0.055, 0.068, tireWidth + 0.04, 8);
  hubGeo.rotateZ(Math.PI * 0.5);

  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.54, wheelRadius * 0.54, 0.045, 20);
  discGeo.rotateZ(Math.PI * 0.5);

  const calGeo = new THREE.BoxGeometry(0.11, wheelRadius * 0.34, 0.15);

  const pack = { wheelRadius, tireWidth, tireGeo, barrelGeo, drumGeo, spokesGeo, hubGeo, discGeo, calGeo };
  _wheelGeoCache.set(key, pack);
  return pack;
}

function createMultiSpokeWheel(isFront, rimMat, tireMat, discMat, caliperMat, hubColor = 0xdca83b) {
  const g = _getWheelGeometries(isFront);
  const wheelRadius = g.wheelRadius;
  if (!_sharedDrumMat) {
    _sharedDrumMat = new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 0.6, metalness: 0.5 });
  }

  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  steerPivot.add(spinGroup);

  // Outer rubber tire
  const tire = new THREE.Mesh(g.tireGeo, tireMat);
  tire.castShadow = true;
  spinGroup.add(tire);

  // Outer metallic barrel rim lip
  const barrel = new THREE.Mesh(g.barrelGeo, rimMat);
  spinGroup.add(barrel);

  // Dark inner rim drum
  spinGroup.add(new THREE.Mesh(g.drumGeo, _sharedDrumMat));

  // Forged 5-twin-Y-spoke alloy wheel face (single merged draw call)
  spinGroup.add(new THREE.Mesh(g.spokesGeo, rimMat));

  // Center lock hub nut
  const hubMat = new THREE.MeshStandardMaterial({ color: hubColor, metalness: 0.92, roughness: 0.18 });
  spinGroup.add(new THREE.Mesh(g.hubGeo, hubMat));

  // Visible slotted Brake Disc Rotor (spins with wheel, glows red-orange under heavy braking)
  const disc = new THREE.Mesh(g.discGeo, discMat);
  spinGroup.add(disc);

  // Visible stationary Brake Caliper (mounted to steerPivot so it does NOT spin)
  const caliper = new THREE.Mesh(g.calGeo, caliperMat);
  caliper.position.set(0, wheelRadius * 0.14, isFront ? -wheelRadius * 0.36 : wheelRadius * 0.36);
  steerPivot.add(caliper);

  return { steerPivot, spinGroup, radius: wheelRadius };
}

// Sculpted Curved Aerodynamic Hypercar (Smooth Lofted Body + Teardrop Canopy + Carbon Aero + Active Wing)
export class HyperSupercar {
  constructor(initialPaint = 'gold', options = {}) {
    this.isAI = Boolean(options.isAI);
    this.root = new THREE.Group();
    // Chassis sub-group pivots smoothly for weight transfer (pitch nose-dive/squat, body roll, suspension heave)
    this.chassis = new THREE.Group();
    this.root.add(this.chassis);

    this.carbonTex = getCarbonTextures().map;

    // Materials (clearcoat: 1.0, clearcoatRoughness: 0.05, metalness: 0.92 + crisp Fresnel edge rim-light!)
    this.paintMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xdba334,
      metalness: 0.92,
      roughness: 0.11,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      sheen: 0.42,
      sheenRoughness: 0.26,
      sheenColor: new THREE.Color(0xd2e8ff),
      iridescence: 0.48,
      iridescenceIOR: 1.40,
      envMapIntensity: 2.45,
    });
    this.paintMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
          float rimNdotV = max(dot(normalize(vNormal), normalize(vViewPosition)), 0.0);
          float rimFresnel = pow(1.0 - rimNdotV, 3.4);
          gl_FragColor.rgb += vec3(0.42, 0.56, 0.78) * rimFresnel * 0.36;
          #include <dithering_fragment>
        `
      );
    };

    this.carbonMaterial = new THREE.MeshPhysicalMaterial({
      map: this.carbonTex,
      color: 0x565e6b,
      roughness: 0.25,
      metalness: 0.46,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.45,
    });

    this.glassMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x060c16,
      metalness: 0.42,
      roughness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 2.85,
    });

    this.brakeDiscMaterial = new THREE.MeshStandardMaterial({
      color: 0x8e96a2,
      metalness: 0.88,
      roughness: 0.28,
      emissive: 0xff3c00,
      emissiveIntensity: 0.0,
    });

    this.caliperMaterial = new THREE.MeshStandardMaterial({
      color: 0xcc1822,
      roughness: 0.28,
      metalness: 0.45,
    });

    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xe8f6ff,
      emissiveIntensity: 3.6,
      roughness: 0.05,
    });

    this.taillightMat = new THREE.MeshStandardMaterial({
      color: 0xff1a24,
      emissive: 0xff0d18,
      emissiveIntensity: 2.4,
      roughness: 0.08,
    });

    this.wheels = [];
    this.brakeGlowHeat = 0;
    this.backfireTimer = 0;
    this.spoilerLift = 0;
    this.spoilerPitch = 0;

    // Grounded soft contact shadow
    this.contactShadow = createContactShadowMesh(2.85, 5.45);
    this.root.add(this.contactShadow);

    this._buildBodywork();
    this._buildCockpitAndInterior();
    this._buildCarbonAeroAndSpoiler();
    this._buildLightsAndExhausts();
    this._buildWheels();

    this.setPaint(initialPaint);
  }

  _buildBodywork() {
    // Sleek, continuously curved mid-engine hypercar fuselage with coke-bottle waist & sculpted haunches
    const bodySections = [
      // Razor-low pointed front nose (-Z)
      { z: -2.26, hw: 0.72, yBot: 0.20, yTop: 0.34, shoulder: 0.42, topPow: 2.0, botPow: 2.0, tumble: 0.86, crownBoost: 0.02, hoodDip: 0.03 },
      { z: -1.96, hw: 0.94, yBot: 0.20, yTop: 0.54, shoulder: 0.40, topPow: 2.2, botPow: 2.1, tumble: 0.88, crownBoost: 0.07, hoodDip: 0.06 },
      // Front wheel arch muscular peak
      { z: -1.42, hw: 0.98, yBot: 0.24, yTop: 0.74, shoulder: 0.44, topPow: 2.3, botPow: 2.2, tumble: 0.86, crownBoost: 0.11, hoodDip: 0.08 },
      // Cowl / base of windshield
      { z: -0.82, hw: 0.96, yBot: 0.21, yTop: 0.77, shoulder: 0.42, topPow: 2.4, botPow: 2.2, tumble: 0.88, crownBoost: 0.06, hoodDip: 0.03 },
      // Sculpted aerodynamic coke-bottle waist (doors)
      { z: -0.05, hw: 0.93, yBot: 0.20, yTop: 0.80, shoulder: 0.44, topPow: 2.4, botPow: 2.2, tumble: 0.89, crownBoost: 0.04, hoodDip: 0.0 },
      // Side intake flare into wide rear haunches
      { z: 0.72, hw: 1.02, yBot: 0.21, yTop: 0.88, shoulder: 0.46, topPow: 2.3, botPow: 2.1, tumble: 0.86, crownBoost: 0.09, hoodDip: 0.03 },
      // Rear wheel haunch crest
      { z: 1.38, hw: 1.03, yBot: 0.26, yTop: 0.91, shoulder: 0.48, topPow: 2.3, botPow: 2.0, tumble: 0.85, crownBoost: 0.10, hoodDip: 0.04 },
      // Tapered muscular tail
      { z: 1.98, hw: 0.96, yBot: 0.29, yTop: 0.82, shoulder: 0.50, topPow: 2.4, botPow: 2.0, tumble: 0.88, crownBoost: 0.04, hoodDip: 0.02 },
      // Kammback rear fascia (+Z)
      { z: 2.26, hw: 0.84, yBot: 0.34, yTop: 0.70, shoulder: 0.52, topPow: 2.3, botPow: 2.0, tumble: 0.90, crownBoost: 0.0, hoodDip: 0.0 },
    ];

    const bodyGeo = createLoftedBodyGeometry(bodySections, 4, 38);
    const mainBody = new THREE.Mesh(bodyGeo, this.paintMaterial);
    mainBody.castShadow = true;
    mainBody.receiveShadow = true;
    this.chassis.add(mainBody);

    // Sculpted side aero air-intake ducts & teardrop side mirrors
    const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.75, metalness: 0.25 });
    for (const side of [-1, 1]) {
      const duct = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.72), darkRecessMat);
      duct.position.set(side * 0.94, 0.54, 0.58);
      this.chassis.add(duct);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.09), this.carbonMaterial);
      blade.position.set(side * 0.99, 0.55, 0.44);
      blade.rotation.x = 0.24;
      this.chassis.add(blade);

      // Sculpted teardrop aerodynamic side mirrors
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.036, 0.055), this.carbonMaterial);
      stem.position.set(side * 0.92, 0.84, -0.46);
      stem.rotation.z = side * 0.25;
      this.chassis.add(stem);

      const mirrorGeo = new THREE.SphereGeometry(0.082, 12, 10);
      mirrorGeo.scale(1.25, 0.62, 1.05);
      const cap = new THREE.Mesh(mirrorGeo, this.paintMaterial);
      cap.position.set(side * 1.03, 0.89, -0.44);
      this.chassis.add(cap);
    }

    // Center hood sculpted aero vent recess
    const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.04, 0.54), darkRecessMat);
    hoodVent.position.set(0, 0.65, -1.42);
    hoodVent.rotation.x = 0.18;
    this.chassis.add(hoodVent);

    // Hinged passenger-side (+X) dihedral supercar door (shown smoothly during TAXI boarding & drop-off)
    this.passengerDoorPivot = null;
    this.doorRecessMesh = null;
    if (!this.isAI) {
      // Dark cabin entry recess revealed only while door swings open
      this.doorRecessMesh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.48, 1.08), darkRecessMat);
      this.doorRecessMesh.position.set(0.84, 0.56, -0.10);
      this.doorRecessMesh.visible = false;
      this.chassis.add(this.doorRecessMesh);

      const pivot = new THREE.Group();
      pivot.position.set(0.91, 0.56, -0.68);

      // Sculpted painted outer door blade
      const doorOuter = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.42, 1.16), this.paintMaterial);
      doorOuter.position.set(0.01, -0.02, 0.58);
      doorOuter.castShadow = true;
      pivot.add(doorOuter);

      // Lower carbon-fiber aero sill trim
      const doorSill = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.08, 1.14), this.carbonMaterial);
      doorSill.position.set(0.015, -0.22, 0.58);
      pivot.add(doorSill);

      // Interior dark leather door card + subtle gold ambient accent strip
      const doorInner = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 1.04), darkRecessMat);
      doorInner.position.set(-0.035, -0.01, 0.56);
      pivot.add(doorInner);

      const doorAccent = new THREE.Mesh(
        new THREE.BoxGeometry(0.015, 0.025, 0.78),
        new THREE.MeshStandardMaterial({ color: 0xffd26a, emissive: 0xffb838, emissiveIntensity: 1.4 })
      );
      doorAccent.position.set(-0.056, 0.06, 0.56);
      pivot.add(doorAccent);

      // Frameless tinted side window glass
      const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.30, 0.88), this.glassMaterial);
      doorGlass.position.set(-0.08, 0.29, 0.52);
      doorGlass.rotation.z = 0.44;
      pivot.add(doorGlass);

      pivot.visible = false;
      this.chassis.add(pivot);
      this.passengerDoorPivot = pivot;
    }
  }

  _buildCockpitAndInterior() {
    // Smooth teardrop fighter-jet curved glass canopy loft
    const canopySections = [
      { z: -0.96, hw: 0.48, yBot: 0.70, yTop: 0.78, shoulder: 0.2, topPow: 2.0, botPow: 2.0, tumble: 0.82 },
      { z: -0.52, hw: 0.68, yBot: 0.74, yTop: 1.07, shoulder: 0.22, topPow: 2.1, botPow: 2.0, tumble: 0.74 },
      { z: -0.04, hw: 0.70, yBot: 0.76, yTop: 1.19, shoulder: 0.24, topPow: 2.1, botPow: 2.0, tumble: 0.72 },
      { z: 0.52, hw: 0.64, yBot: 0.78, yTop: 1.13, shoulder: 0.25, topPow: 2.1, botPow: 2.0, tumble: 0.74 },
      { z: 1.14, hw: 0.48, yBot: 0.80, yTop: 0.96, shoulder: 0.28, topPow: 2.1, botPow: 2.0, tumble: 0.80 },
      { z: 1.48, hw: 0.34, yBot: 0.80, yTop: 0.86, shoulder: 0.3, topPow: 2.0, botPow: 2.0, tumble: 0.84 },
    ];
    const canopyGeo = createLoftedBodyGeometry(canopySections, 4, 28);
    const canopy = new THREE.Mesh(canopyGeo, this.glassMaterial);
    this.chassis.add(canopy);

    // Sculpted carbon roof spine & dorsal aero scoop
    const roofSpineSections = [
      { z: -0.35, hw: 0.36, yBot: 1.11, yTop: 1.18, shoulder: 0.3, topPow: 2.1, tumble: 0.85 },
      { z: 0.10, hw: 0.42, yBot: 1.14, yTop: 1.22, shoulder: 0.3, topPow: 2.1, tumble: 0.85 },
      { z: 0.65, hw: 0.34, yBot: 1.04, yTop: 1.12, shoulder: 0.3, topPow: 2.1, tumble: 0.85 },
      { z: 1.18, hw: 0.20, yBot: 0.88, yTop: 0.95, shoulder: 0.3, topPow: 2.0, tumble: 0.85 },
    ];
    const roofCap = new THREE.Mesh(createLoftedBodyGeometry(roofSpineSections, 3, 18), this.carbonMaterial);
    this.chassis.add(roofCap);

    // Interior racing seats & glowing gold instrument cluster
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.85 });
    for (const sx of [-0.28, 0.28]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.38, 0.36), seatMat);
      seat.position.set(sx, 0.86, 0.12);
      seat.rotation.x = -0.24;
      this.chassis.add(seat);
    }
    const dashGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.07, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xffcf6a, emissive: 0xffb72b, emissiveIntensity: 1.8 })
    );
    dashGlow.position.set(-0.26, 0.89, -0.44);
    this.chassis.add(dashGlow);

    // Rear engine bay louvered glass + glowing twin-turbo V12 intake plenums
    const bayMat = new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.5, metalness: 0.6 });
    const bay = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.14, 0.96), bayMat);
    bay.position.set(0, 0.82, 1.38);
    this.chassis.add(bay);

    const engineGold = new THREE.MeshStandardMaterial({
      color: 0xdca83b,
      metalness: 0.9,
      roughness: 0.2,
      emissive: 0x552200,
      emissiveIntensity: 0.35,
    });
    for (const ex of [-0.19, 0.19]) {
      const manifold = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.74), engineGold);
      manifold.position.set(ex, 0.88, 1.36);
      this.chassis.add(manifold);
    }

    for (let z = 1.05; z <= 1.72; z += 0.17) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.024, 0.085), this.carbonMaterial);
      slat.position.set(0, 0.94 - (z - 1.05) * 0.12, z);
      slat.rotation.x = 0.22;
      this.chassis.add(slat);
    }
  }

  _buildCarbonAeroAndSpoiler() {
    // 1. Sleek Carbon-fiber Front Splitter + swept aero canards hugging curved nose
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.036, 0.36), this.carbonMaterial);
    splitter.position.set(0, 0.165, -2.08);
    this.chassis.add(splitter);

    const canardShape = new THREE.Shape();
    canardShape.moveTo(-0.16, -0.04);
    canardShape.lineTo(0.14, -0.04);
    canardShape.quadraticCurveTo(0.16, 0.08, 0.04, 0.11);
    canardShape.lineTo(-0.14, 0.05);
    canardShape.closePath();
    const canardGeo = new THREE.ExtrudeGeometry(canardShape, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
    canardGeo.rotateY(Math.PI * 0.5);
    for (const side of [-1, 1]) {
      const endplate = new THREE.Mesh(canardGeo, this.carbonMaterial);
      endplate.position.set(side * 0.93, 0.20, -2.02);
      this.chassis.add(endplate);
    }

    // 2. Sculpted Carbon-fiber Side Skirts + swept rear aero vortex strake
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.046, 2.12), this.carbonMaterial);
      skirt.position.set(side * 0.94, 0.17, 0.02);
      this.chassis.add(skirt);

      const rearFin = new THREE.Mesh(canardGeo, this.carbonMaterial);
      rearFin.position.set(side * 0.99, 0.23, 0.94);
      this.chassis.add(rearFin);
    }

    // 3. Sculpted Lofted Venturi Rear Diffuser + Swept Aero Strake Fins + Recessed Rear Grille (zero boxy slab!)
    const diffSections = [
      { z: 1.88, hw: 0.88, yBot: 0.16, yTop: 0.34, shoulder: 0.4, topPow: 2.2, botPow: 2.2, tumble: 0.90 },
      { z: 2.08, hw: 0.84, yBot: 0.19, yTop: 0.40, shoulder: 0.45, topPow: 2.2, botPow: 2.1, tumble: 0.88 },
      { z: 2.25, hw: 0.76, yBot: 0.23, yTop: 0.44, shoulder: 0.5, topPow: 2.1, botPow: 2.0, tumble: 0.86 },
    ];
    const diffLoft = new THREE.Mesh(createLoftedBodyGeometry(diffSections, 3, 22), this.carbonMaterial);
    this.chassis.add(diffLoft);

    // Swept beveled diffuser strake fins
    const finShape = new THREE.Shape();
    finShape.moveTo(0.0, 0.0);
    finShape.lineTo(0.38, 0.04);
    finShape.quadraticCurveTo(0.42, 0.14, 0.34, 0.21);
    finShape.lineTo(0.02, 0.16);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    finGeo.rotateY(-Math.PI * 0.5);
    for (const fx of [-0.56, -0.32, 0.32, 0.56]) {
      const fin = new THREE.Mesh(finGeo, this.carbonMaterial);
      fin.position.set(fx, 0.15, 1.92);
      this.chassis.add(fin);
    }

    // Recessed dark rear honeycomb fascia panel framing light bar & exhaust bezel
    const grilleMat = new THREE.MeshStandardMaterial({ color: 0x0b0e14, roughness: 0.65, metalness: 0.35 });
    const rearGrille = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.22, 0.05), grilleMat);
    rearGrille.position.set(0, 0.49, 2.23);
    this.chassis.add(rearGrille);

    // 4. Sculpted Active Rear Spoiler (cambered NACA airfoil + arched swan-neck pylons + teardrop endplates)
    this.spoilerBaseY = 0.84;
    this.spoilerGroup = new THREE.Group();
    this.spoilerGroup.position.set(0, this.spoilerBaseY, 1.98);

    // Cambered curved airfoil profile extruded cleanly across width
    const foilShape = new THREE.Shape();
    foilShape.moveTo(-0.17, 0.01);
    foilShape.quadraticCurveTo(-0.04, 0.052, 0.16, 0.036); // upturned Gurney trailing lip
    foilShape.lineTo(0.17, 0.016);
    foilShape.quadraticCurveTo(-0.02, 0.012, -0.17, -0.01);
    foilShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(foilShape, {
      depth: 1.84,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    wingGeo.rotateY(Math.PI * 0.5);
    wingGeo.translate(-0.92, 0.15, 0.07);
    const wing = new THREE.Mesh(wingGeo, this.carbonMaterial);
    wing.castShadow = true;
    this.spoilerGroup.add(wing);

    // Curved swan-neck pylons
    const pylonShape = new THREE.Shape();
    pylonShape.moveTo(-0.05, -0.04);
    pylonShape.lineTo(0.05, -0.04);
    pylonShape.quadraticCurveTo(0.09, 0.12, 0.01, 0.22);
    pylonShape.lineTo(-0.08, 0.20);
    pylonShape.quadraticCurveTo(-0.02, 0.11, -0.05, -0.04);
    const pylonGeo = new THREE.ExtrudeGeometry(pylonShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
    });
    pylonGeo.rotateY(Math.PI * 0.5);

    // Swept aerodynamic teardrop endplates (replaces boxy slabs!)
    const tipShape = new THREE.Shape();
    tipShape.moveTo(-0.20, -0.05);
    tipShape.quadraticCurveTo(-0.22, 0.07, -0.04, 0.10);
    tipShape.lineTo(0.20, 0.08);
    tipShape.quadraticCurveTo(0.24, 0.0, 0.16, -0.07);
    tipShape.quadraticCurveTo(0.0, -0.09, -0.20, -0.05);
    const tipGeo = new THREE.ExtrudeGeometry(tipShape, {
      depth: 0.024,
      bevelEnabled: true,
      bevelThickness: 0.007,
      bevelSize: 0.007,
      bevelSegments: 2,
    });
    tipGeo.rotateY(Math.PI * 0.5);

    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(pylonGeo, this.carbonMaterial);
      pylon.position.set(side * 0.44 - 0.014, 0.0, 0.02);
      this.spoilerGroup.add(pylon);

      const wingTip = new THREE.Mesh(tipGeo, this.paintMaterial);
      wingTip.position.set(side * 0.935 - 0.012, 0.16, 0.07);
      this.spoilerGroup.add(wingTip);
    }

    this.chassis.add(this.spoilerGroup);
  }

  _buildLightsAndExhausts() {
    // 1. Sleek Glowing LED Matrix Headlights
    for (const side of [-1, 1]) {
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.038, 0.15), this.headlightMat);
      drl.position.set(side * 0.64, 0.50, -2.06);
      drl.rotation.y = side * -0.34;
      drl.rotation.z = side * 0.14;
      this.chassis.add(drl);

      const proj = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.08), this.headlightMat);
      proj.position.set(side * 0.68, 0.44, -2.10);
      proj.rotation.y = side * -0.24;
      this.chassis.add(proj);
    }

    // Real Forward Headlight SpotLight + Target (player car only for constant light count & 60 FPS)
    this.headlightSpot = null;
    if (!this.isAI) {
      this.headlightSpot = new THREE.SpotLight(0xeef6ff, 0, 125, Math.PI * 0.28, 0.65, 1.28);
      this.headlightSpot.position.set(0, 0.64, -2.15);
      this.headlightTarget = new THREE.Object3D();
      this.headlightTarget.position.set(0, 0.0, -34);
      this.chassis.add(this.headlightSpot, this.headlightTarget);
      this.headlightSpot.target = this.headlightTarget;
    }

    // Soft Ground-Projected Headlight Pool Decal
    const poolMat = new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      color: 0xd8ecff,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    this.headlightBeamMat = poolMat;
    const poolGeo = new THREE.PlaneGeometry(7.8, 19.0);
    poolGeo.rotateX(-Math.PI * 0.5);
    const poolMesh = new THREE.Mesh(poolGeo, poolMat);
    poolMesh.position.set(0, 0.06, -12.0);
    poolMesh.renderOrder = 4;
    this.root.add(poolMesh);

    // Soft Volumetric Dual Headlight Cones (smooth Fresnel + axial fade shader, zero hard polygon edges!)
    this.headlightConeMat = null;
    if (!this.isAI) {
      this.headlightConeMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0xdcf0ff) },
          uOpacity: { value: 0.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vNormV;
          varying vec3 vViewDir;
          void main() {
            vUv = uv;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormV = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          precision mediump float;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vNormV;
          varying vec3 vViewDir;
          void main() {
            float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.65) * smoothstep(0.0, 0.14, 1.0 - vUv.y);
            float edge = pow(abs(dot(normalize(vNormV), normalize(vViewDir))), 1.75);
            gl_FragColor = vec4(uColor, axial * edge * uOpacity);
          }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const coneGeo = new THREE.CylinderGeometry(0.14, 1.65, 11.5, 16, 1, true);
      coneGeo.rotateX(Math.PI * 0.5);
      coneGeo.translate(0, 0, -5.75);
      for (const side of [-1, 1]) {
        const cone = new THREE.Mesh(coneGeo, this.headlightConeMat);
        cone.position.set(side * 0.68, 0.48, -2.14);
        cone.rotation.x = -0.055;
        cone.rotation.y = side * -0.04;
        cone.renderOrder = 5;
        this.chassis.add(cone);
      }
    }

    // 2. Crisp Sculpted Wrap-Around LED Taillight Light-Bar + Twin Lower Razor Blades + Soft Glow Halo
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.048, 0.07), this.taillightMat);
    tailBar.position.set(0, 0.61, 2.255);
    this.chassis.add(tailBar);

    for (const side of [-1, 1]) {
      const cornerWrap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.068, 0.34), this.taillightMat);
      cornerWrap.position.set(side * 0.83, 0.61, 2.11);
      this.chassis.add(cornerWrap);

      const lowerBlade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.028, 0.06), this.taillightMat);
      lowerBlade.position.set(side * 0.58, 0.535, 2.255);
      lowerBlade.rotation.z = side * 0.08;
      this.chassis.add(lowerBlade);
    }

    // Subtle additive ruby-red light-bar optical halation flare (crisp horizontal cinema lens glare)
    this.tailHaloMat = new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      color: 0xff1628,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tailHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.65, 0.26), this.tailHaloMat);
    tailHalo.position.set(0, 0.60, 2.30);
    this.chassis.add(tailHalo);

    // 3. Sculpted Recessed Burnt-Titanium Twin Exhaust Housing + Blue/Violet N2O Afterburner Cones
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0xaab6c8,
      metalness: 0.96,
      roughness: 0.16,
      envMapIntensity: 1.8,
    });
    const heatBluedMat = new THREE.MeshStandardMaterial({
      color: 0x3b4e7c,
      metalness: 0.92,
      roughness: 0.22,
      emissive: 0x331855,
      emissiveIntensity: 0.45,
    });

    // Sleek sculpted trapezoidal carbon exhaust surround bezel
    const bezelShape = new THREE.Shape();
    bezelShape.moveTo(-0.40, -0.10);
    bezelShape.lineTo(0.40, -0.10);
    bezelShape.quadraticCurveTo(0.46, 0.0, 0.36, 0.11);
    bezelShape.lineTo(-0.36, 0.11);
    bezelShape.quadraticCurveTo(-0.46, 0.0, -0.40, -0.10);
    const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
      depth: 0.10,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    const exhaustBezel = new THREE.Mesh(bezelGeo, this.carbonMaterial);
    exhaustBezel.position.set(0, 0.34, 2.15);
    this.chassis.add(exhaustBezel);

    this.flameCones = [];
    this.flameCoreCones = [];

    // Dynamic Blue/Violet N2O Outer Plasma Sheath + White-Cyan Supersonic Core
    const outerFlameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 0.55, 3.8),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerFlameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.55, 2.6, 5.0),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.outerFlameMat = outerFlameMat;
    this.innerFlameMat = innerFlameMat;

    const outerConeGeo = new THREE.ConeGeometry(0.135, 1.65, 12);
    outerConeGeo.rotateX(Math.PI * 0.5);
    outerConeGeo.translate(0, 0, 0.82);

    const innerConeGeo = new THREE.ConeGeometry(0.078, 1.12, 12);
    innerConeGeo.rotateX(Math.PI * 0.5);
    innerConeGeo.translate(0, 0, 0.56);

    const lipGeo = new THREE.TorusGeometry(0.082, 0.015, 10, 20);
    for (const ex of [-0.21, 0.21]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.092, 0.16, 16, 1, true), titaniumMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(ex, 0.34, 2.24);
      this.chassis.add(pipe);

      const lip = new THREE.Mesh(lipGeo, titaniumMat);
      lip.position.set(ex, 0.34, 2.31);
      this.chassis.add(lip);

      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.064, 0.16, 14), heatBluedMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(ex, 0.34, 2.23);
      this.chassis.add(bore);

      const outerFlame = new THREE.Mesh(outerConeGeo, outerFlameMat);
      outerFlame.position.set(ex, 0.34, 2.32);
      this.chassis.add(outerFlame);
      this.flameCones.push(outerFlame);

      const innerFlame = new THREE.Mesh(innerConeGeo, innerFlameMat);
      innerFlame.position.set(ex, 0.34, 2.32);
      this.chassis.add(innerFlame);
      this.flameCoreCones.push(innerFlame);
    }

    // Shared rear dynamic point light (player car only)
    this.exhaustLight = null;
    if (!this.isAI) {
      this.exhaustLight = new THREE.PointLight(0xff1822, 2.2, 15, 1.65);
      this.exhaustLight.position.set(0, 0.45, 2.75);
      this.chassis.add(this.exhaustLight);
    }
  }

  _buildWheels() {
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xd8dfe8,
      metalness: 0.94,
      roughness: 0.16,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: 0x16181c,
      roughness: 0.82,
      metalness: 0.06,
    });

    const wheelSpecs = [
      { x: -0.95, y: 0.36, z: -1.42, front: true },
      { x: 0.95, y: 0.36, z: -1.42, front: true },
      { x: -0.98, y: 0.385, z: 1.38, front: false },
      { x: 0.98, y: 0.385, z: 1.38, front: false },
    ];

    for (const spec of wheelSpecs) {
      const w = createMultiSpokeWheel(spec.front, rimMat, tireMat, this.brakeDiscMaterial, this.caliperMaterial);
      w.steerPivot.position.set(spec.x, spec.y, spec.z);
      w.baseY = spec.y;
      w.isFront = spec.front;
      this.root.add(w.steerPivot);
      this.wheels.push(w);
    }
  }

  setPaint(paintKey) {
    const spec = SUPERCAR_PAINTS[paintKey] || SUPERCAR_PAINTS.gold;
    this.currentPaint = paintKey;
    this.paintMaterial.color.setHex(spec.color);
    this.paintMaterial.metalness = spec.metalness;
    this.paintMaterial.roughness = spec.roughness;
    this.paintMaterial.iridescence = spec.iridescence;
    this.paintMaterial.map = spec.carbonBody ? this.carbonTex : null;
    this.paintMaterial.needsUpdate = true;
    this.caliperMaterial.color.setHex(spec.caliper);
  }

  triggerBackfire(strength = 1.0) {
    this.backfireTimer = Math.max(this.backfireTimer, 0.11 * strength);
  }

  setPassengerDoorOpen(openFrac = 0) {
    if (!this.passengerDoorPivot) return;
    const clamped = THREE.MathUtils.clamp(openFrac, 0, 1);
    const ease = clamped * clamped * (3 - 2 * clamped);
    const isVisible = ease > 0.004;
    this.passengerDoorPivot.visible = isVisible;
    if (this.doorRecessMesh) this.doorRecessMesh.visible = isVisible;
    if (isVisible) {
      // Smooth dihedral butterfly swing outward (+X) and upward (+Y)
      this.passengerDoorPivot.rotation.y = ease * 0.96;
      this.passengerDoorPivot.rotation.z = ease * 0.42;
      this.passengerDoorPivot.rotation.x = -ease * 0.14;
    }
  }

  updateVisuals(dt, state) {
    // 1. Chassis weight transfer (body roll, nose-dive/squat, suspension heave)
    this.chassis.position.y = state.suspensionHeave || 0;
    this.chassis.rotation.x = state.pitchAngle || 0;
    this.chassis.rotation.z = state.rollAngle || 0;

    // Contact shadow subtly fades when jumping off ramps
    if (this.contactShadow) {
      this.contactShadow.material.opacity = state.grounded ? 0.92 : 0.25;
    }

    // 2. Front wheel visible steering & wheel spin + airborne wheel droop
    const spinDelta = (state.forwardSpeed / 0.37) * dt;
    const droop = state.grounded ? 0 : -0.14;
    for (const w of this.wheels) {
      w.spinGroup.rotation.x -= spinDelta;
      if (w.isFront) {
        w.steerPivot.rotation.y = state.steerAngle * 0.52;
      }
      const targetY = w.baseY + droop;
      w.steerPivot.position.y += (targetY - w.steerPivot.position.y) * Math.min(1, dt * 14);
    }

    // 3. Active Rear Spoiler
    const speedLift = THREE.MathUtils.clamp((state.speedKmh - 95) / 140, 0, 1) * 0.19;
    const targetLift = state.braking && state.speedKmh > 60 ? 0.22 : speedLift;
    const targetPitch = state.braking && state.speedKmh > 60 ? -0.44 : -speedLift * 0.45;
    this.spoilerLift += (targetLift - this.spoilerLift) * Math.min(1, dt * 9);
    this.spoilerPitch += (targetPitch - this.spoilerPitch) * Math.min(1, dt * 12);
    this.spoilerGroup.position.y = this.spoilerBaseY + this.spoilerLift;
    this.spoilerGroup.rotation.x = this.spoilerPitch;

    // 4. Glowing Red-Hot Brake Discs (Braking & Drifting) + Intense Brake Taillights
    const driftHeat = (state.driftSlip || 0) > 0.22 && state.speedKmh > 60;
    if ((state.braking && state.speedKmh > 35) || driftHeat) {
      this.brakeGlowHeat = Math.min(1, this.brakeGlowHeat + dt * (state.braking ? 2.6 : 1.7));
    } else {
      this.brakeGlowHeat = Math.max(0, this.brakeGlowHeat - dt * 0.65);
    }
    this.brakeDiscMaterial.emissiveIntensity = this.brakeGlowHeat * 4.2;

    const brakeIntensity = state.braking ? 7.4 : 2.9;
    this.taillightMat.emissiveIntensity = brakeIntensity;
    if (this.tailHaloMat) {
      this.tailHaloMat.opacity = state.braking ? 0.34 : 0.16;
    }

    // 5. Headlights, Ground Pool & Soft Volumetric Headlight Cones (weather-reactive!)
    const lightNeed = Math.max(state.darkness || 0, state.inTunnel ? 1.0 : 0.0);
    if (this.headlightSpot) this.headlightSpot.intensity = lightNeed * 112;
    this.headlightBeamMat.opacity = lightNeed * (this.isAI ? 0.22 : 0.36);
    this.headlightMat.emissiveIntensity = 2.4 + lightNeed * 3.0;
    if (this.headlightConeMat) {
      const weatherScatter = state.weatherMode === 'rain' ? 1.38 : (state.weatherMode === 'snow' ? 1.30 : (state.weatherMode === 'volcano' ? 1.15 : 1.0));
      this.headlightConeMat.uniforms.uOpacity.value = lightNeed * 0.14 * weatherScatter;
      if (state.weatherMode === 'volcano') {
        this.headlightConeMat.uniforms.uColor.value.setHex(0xffd2a8);
      } else {
        this.headlightConeMat.uniforms.uColor.value.setHex(0xd8eeff);
      }
    }

    // 6. Dual-Exhaust Blue/Violet N2O Afterburner Cones & Gearshift Backfire Pops
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    const flicker = 0.84 + Math.random() * 0.38;
    if (state.nitroActive) {
      // Vivid electric blue/violet plasma outer sheath + cyan-white supersonic diamond core!
      this.outerFlameMat.color.setRGB(1.55, 0.56, 4.4);
      this.outerFlameMat.opacity = 0.62;
      this.innerFlameMat.color.setRGB(0.45, 2.55, 5.2);
      this.innerFlameMat.opacity = 0.98;
      for (let i = 0; i < this.flameCones.length; i++) {
        this.flameCones[i].visible = true;
        this.flameCoreCones[i].visible = true;
        this.flameCones[i].scale.set(1.12 + Math.random() * 0.14, 1.12 + Math.random() * 0.14, 1.12 * flicker);
        this.flameCoreCones[i].scale.set(1.10, 1.10, 1.32 * flicker);
      }
      if (this.exhaustLight) {
        this.exhaustLight.color.setHex(0x6e8cff);
        this.exhaustLight.intensity = 16 * flicker;
      }
    } else if (this.backfireTimer > 0) {
      const pop = this.backfireTimer / 0.11;
      this.outerFlameMat.color.setRGB(2.6, 0.72, 0.28);
      this.outerFlameMat.opacity = 0.72 * pop;
      this.innerFlameMat.color.setRGB(0.68, 1.45, 4.2);
      this.innerFlameMat.opacity = 0.82 * pop;
      for (let i = 0; i < this.flameCones.length; i++) {
        this.flameCones[i].visible = true;
        this.flameCoreCones[i].visible = true;
        const s = 0.26 + pop * 0.34;
        this.flameCones[i].scale.set(0.76, 0.76, s * flicker);
        this.flameCoreCones[i].scale.set(0.64, 0.64, s * 0.75);
      }
      if (this.exhaustLight) {
        this.exhaustLight.color.setHex(0xff7730);
        this.exhaustLight.intensity = 9 * pop;
      }
    } else {
      this.outerFlameMat.opacity = 0;
      this.innerFlameMat.opacity = 0;
      for (let i = 0; i < this.flameCones.length; i++) {
        this.flameCones[i].visible = false;
        this.flameCoreCones[i].visible = false;
      }
      if (this.exhaustLight) {
        this.exhaustLight.color.setHex(0xff1822);
        this.exhaustLight.intensity = (state.braking ? 7.0 : 1.8) * (0.35 + 0.65 * lightNeed);
      }
    }
  }
}

// Procedural High-Contrast Black & White Sport-Sedan Police Livery Texture ("POLICE" on Doors & Hood)
let cachedPoliceLiveryTex = null;
function getPoliceLiveryTexture() {
  if (cachedPoliceLiveryTex) return cachedPoliceLiveryTex;
  const W = 1024;
  const H = 1024;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');

  // Deep gloss jet-black base body
  ctx.fillStyle = '#0d1016';
  ctx.fillRect(0, 0, W, H);

  const doorX0 = W * 0.30;
  const doorW = W * 0.40;

  // Crisp White Pursuit Doors (both left & right sides) + White Roof Center
  ctx.fillStyle = '#f2f5fa';
  ctx.fillRect(doorX0, H * 0.62, doorW, H * 0.24);
  ctx.fillRect(doorX0, H * 0.14, doorW, H * 0.24);
  ctx.fillRect(W * 0.38, H * 0.41, W * 0.30, H * 0.18);

  // Subtle metallic silver-gold pursuit beltline pinstripes along both sides
  ctx.fillStyle = '#d4b362';
  ctx.fillRect(W * 0.08, H * 0.66, W * 0.84, 5);
  ctx.fillRect(W * 0.08, H * 0.34, W * 0.84, 5);

  const drawSideMarkings = (isRight) => {
    ctx.save();
    const cx = W * 0.50;
    const cy = isRight ? H * 0.75 : H * 0.25;
    if (isRight) {
      ctx.setTransform(-1, 0, 0, 1, cx, cy);
    } else {
      ctx.setTransform(1, 0, 0, -1, cx, cy);
    }

    ctx.fillStyle = '#182438';
    ctx.fillRect(-170, -48, 340, 12);
    ctx.fillStyle = '#cfa848';
    ctx.fillRect(-170, -34, 340, 5);

    ctx.fillStyle = '#101622';
    ctx.font = '900 72px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('POLICE', 0, 16);

    ctx.fillStyle = '#3b4a62';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.fillText('INTERCEPTOR • 911', 0, 62);
    ctx.restore();
  };

  drawSideMarkings(true);
  drawSideMarkings(false);

  // Subtle "POLICE" hood marking readable from the front
  ctx.save();
  ctx.setTransform(0, -1, -1, 0, W * 0.18, H * 0.50);
  ctx.fillStyle = '#e8edf5';
  ctx.font = '800 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', 0, 0);
  ctx.restore();

  // Rear deck "POLICE" subtle badge
  ctx.save();
  ctx.setTransform(0, 1, 1, 0, W * 0.86, H * 0.50);
  ctx.fillStyle = '#d4dde8';
  ctx.font = '700 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedPoliceLiveryTex = tex;
  return tex;
}

// Detailed Aggressive Sport-Sedan Police Interceptor
export class PoliceInterceptor {
  constructor(withPointLight = false) {
    this.root = new THREE.Group();
    this.chassis = new THREE.Group();
    this.root.add(this.chassis);

    const liveryTex = getPoliceLiveryTexture();

    this.bodyMaterial = new THREE.MeshPhysicalMaterial({
      map: liveryTex,
      color: 0xffffff,
      metalness: 0.72,
      roughness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.15,
    });

    const blackTrimMat = new THREE.MeshPhysicalMaterial({
      color: 0x0e1117,
      metalness: 0.85,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.9,
    });

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x070d15,
      roughness: 0.04,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.9,
      envMapIntensity: 2.5,
    });

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x262c36,
      metalness: 0.88,
      roughness: 0.28,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xaab4c4,
      metalness: 0.95,
      roughness: 0.16,
    });
    const darkRecessMat = new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.78 });

    // Grounded soft contact shadow
    this.contactShadow = createContactShadowMesh(2.75, 5.45);
    this.root.add(this.contactShadow);

    // 1. Curved Aggressive Sport-Sedan Lower Fuselage
    const sedanBodySections = [
      { z: -2.30, hw: 0.82, yBot: 0.24, yTop: 0.56, shoulder: 0.44, topPow: 2.3, botPow: 2.1, tumble: 0.90, crownBoost: 0.02, hoodDip: 0.02 },
      { z: -2.02, hw: 0.95, yBot: 0.22, yTop: 0.74, shoulder: 0.44, topPow: 2.4, botPow: 2.1, tumble: 0.90, crownBoost: 0.05, hoodDip: 0.03 },
      { z: -1.42, hw: 0.98, yBot: 0.25, yTop: 0.84, shoulder: 0.46, topPow: 2.4, botPow: 2.1, tumble: 0.89, crownBoost: 0.06, hoodDip: 0.01 },
      { z: -0.78, hw: 0.97, yBot: 0.22, yTop: 0.88, shoulder: 0.48, topPow: 2.5, botPow: 2.1, tumble: 0.91, crownBoost: 0.02, hoodDip: 0.0 },
      { z: 0.05, hw: 0.96, yBot: 0.22, yTop: 0.90, shoulder: 0.48, topPow: 2.5, botPow: 2.1, tumble: 0.92, crownBoost: 0.02, hoodDip: 0.0 },
      { z: 0.88, hw: 0.99, yBot: 0.23, yTop: 0.93, shoulder: 0.50, topPow: 2.4, botPow: 2.1, tumble: 0.90, crownBoost: 0.05, hoodDip: 0.0 },
      { z: 1.44, hw: 1.00, yBot: 0.26, yTop: 0.94, shoulder: 0.52, topPow: 2.4, botPow: 2.0, tumble: 0.89, crownBoost: 0.04, hoodDip: 0.0 },
      { z: 2.02, hw: 0.94, yBot: 0.28, yTop: 0.86, shoulder: 0.52, topPow: 2.4, botPow: 2.0, tumble: 0.91, crownBoost: 0.01, hoodDip: 0.0 },
      { z: 2.30, hw: 0.82, yBot: 0.34, yTop: 0.74, shoulder: 0.52, topPow: 2.3, botPow: 2.0, tumble: 0.92, crownBoost: 0.0, hoodDip: 0.0 },
    ];
    const bodyMesh = new THREE.Mesh(createLoftedBodyGeometry(sedanBodySections, 4, 36), this.bodyMaterial);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.chassis.add(bodyMesh);

    // 2. Smooth Curved Fastback Greenhouse (dark tinted wrap-around windows)
    const cabinSections = [
      { z: -0.96, hw: 0.72, yBot: 0.82, yTop: 0.90, shoulder: 0.22, topPow: 2.2, tumble: 0.84 },
      { z: -0.44, hw: 0.82, yBot: 0.85, yTop: 1.32, shoulder: 0.24, topPow: 2.2, tumble: 0.76 },
      { z: 0.22, hw: 0.82, yBot: 0.86, yTop: 1.36, shoulder: 0.24, topPow: 2.2, tumble: 0.76 },
      { z: 0.92, hw: 0.78, yBot: 0.88, yTop: 1.24, shoulder: 0.26, topPow: 2.2, tumble: 0.78 },
      { z: 1.56, hw: 0.66, yBot: 0.87, yTop: 0.98, shoulder: 0.30, topPow: 2.2, tumble: 0.84 },
    ];
    const cabinMesh = new THREE.Mesh(createLoftedBodyGeometry(cabinSections, 4, 28), glassMat);
    this.chassis.add(cabinMesh);

    // Sleek White Fastback Roof Cap
    const roofCapSections = [
      { z: -0.46, hw: 0.56, yBot: 1.26, yTop: 1.34, shoulder: 0.3, topPow: 2.2, tumble: 0.88 },
      { z: 0.16, hw: 0.62, yBot: 1.30, yTop: 1.38, shoulder: 0.3, topPow: 2.2, tumble: 0.88 },
      { z: 0.80, hw: 0.56, yBot: 1.21, yTop: 1.28, shoulder: 0.3, topPow: 2.2, tumble: 0.88 },
    ];
    const roofWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf2f5fa,
      metalness: 0.2,
      roughness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.8,
    });
    const roofCap = new THREE.Mesh(createLoftedBodyGeometry(roofCapSections, 3, 20), roofWhiteMat);
    this.chassis.add(roofCap);

    // Dark grille intake + sculpted aerodynamic side mirrors
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.22, 0.10), darkRecessMat);
    grille.position.set(0, 0.44, -2.29);
    this.chassis.add(grille);

    for (const side of [-1, 1]) {
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 0.06), blackTrimMat);
      stem.position.set(side * 0.93, 0.91, -0.52);
      this.chassis.add(stem);
      const mCap = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), blackTrimMat);
      mCap.scale.set(1.2, 0.7, 1.0);
      mCap.position.set(side * 1.03, 0.94, -0.50);
      this.chassis.add(mCap);
    }

    // 3. Heavy Tubular Steel Front Push-Bumper / Bullbar
    const bullGroup = new THREE.Group();
    bullGroup.position.set(0, 0.45, -2.36);
    for (const sx of [-0.46, 0.46]) {
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.46, 0.18), steelMat);
      upright.position.set(sx, 0, 0);
      bullGroup.add(upright);
    }
    const barTop = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.48, 10).rotateZ(Math.PI * 0.5), steelMat);
    barTop.position.set(0, 0.14, -0.04);
    const barBot = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.42, 10).rotateZ(Math.PI * 0.5), steelMat);
    barBot.position.set(0, -0.10, -0.04);
    bullGroup.add(barTop, barBot);
    for (const s of [-1, 1]) {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.44, 8).rotateZ(Math.PI * 0.5), steelMat);
      wrap.position.set(s * 0.78, 0.06, 0.08);
      wrap.rotation.y = s * -0.42;
      bullGroup.add(wrap);
    }
    this.chassis.add(bullGroup);

    // 4. Low Lip Pursuit Spoiler + Dual Chrome Exhaust Pipes
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.055, 0.24), blackTrimMat);
    wing.position.set(0, 0.93, 2.08);
    this.chassis.add(wing);
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.14), blackTrimMat);
      leg.position.set(s * 0.56, 0.87, 2.06);
      this.chassis.add(leg);

      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.066, 0.24, 12).rotateX(Math.PI * 0.5), chromeMat);
      pipe.position.set(s * 0.58, 0.30, 2.30);
      this.chassis.add(pipe);
    }

    // 5. Aggressive LED Headlights & Wrap-Around Taillights
    const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe6f4ff, emissiveIntensity: 3.6 });
    const tlMat = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1414, emissiveIntensity: 3.0 });
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.10, 0.10), hlMat);
      hl.position.set(s * 0.66, 0.56, -2.26);
      hl.rotation.y = s * -0.22;
      this.chassis.add(hl);

      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.11, 0.09), tlMat);
      tl.position.set(s * 0.58, 0.64, 2.29);
      this.chassis.add(tl);
    }
    const tailCenter = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.055, 0.07), tlMat);
    tailCenter.position.set(0, 0.64, 2.30);
    this.chassis.add(tailCenter);

    // 6. Sleek Transparent Aerodynamic Red/Blue LED Roof Lightbar + Soft Radial Additive Glow Sprites
    const barMount = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.045, 0.22), steelMat);
    barMount.position.set(0, 1.38, 0.08);
    this.chassis.add(barMount);

    const lensMat = new THREE.MeshPhysicalMaterial({
      color: 0xdce8f5,
      roughness: 0.06,
      metalness: 0.05,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const lensShell = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.125, 0.24), lensMat);
    lensShell.position.set(0, 1.44, 0.08);
    this.chassis.add(lensShell);

    this.redLedMat = new THREE.MeshStandardMaterial({
      color: 0xff1822,
      emissive: 0xff1020,
      emissiveIntensity: 7.5,
    });
    this.blueLedMat = new THREE.MeshStandardMaterial({
      color: 0x1680ff,
      emissive: 0x1078ff,
      emissiveIntensity: 7.5,
    });
    this.whiteStrobeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xeef8ff,
      emissiveIntensity: 4.5,
    });

    const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.18), this.redLedMat);
    redPod.position.set(-0.34, 1.44, 0.08);
    const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.18), this.blueLedMat);
    bluePod.position.set(0.34, 1.44, 0.08);
    const centerPod = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.18), this.whiteStrobeMat);
    centerPod.position.set(0, 1.44, 0.08);
    this.chassis.add(redPod, bluePod, centerPod);

    // Smooth Soft Radial Glow Sprites around LED pods (zero hard polygon edges!)
    this.redHaloMat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: 0xff2230,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.blueHaloMat = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: 0x1e8cff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const redHalo = new THREE.Sprite(this.redHaloMat);
    redHalo.position.set(-0.36, 1.46, 0.08);
    redHalo.scale.set(1.6, 1.6, 1);
    const blueHalo = new THREE.Sprite(this.blueHaloMat);
    blueHalo.position.set(0.36, 1.46, 0.08);
    blueHalo.scale.set(1.6, 1.6, 1);
    this.chassis.add(redHalo, blueHalo);

    // Wet-Road Red/Blue Strobe Ground Splash Decal
    const splashGeo = new THREE.PlaneGeometry(7.6, 7.6);
    splashGeo.rotateX(-Math.PI * 0.5);
    this.groundGlowMat = new THREE.MeshBasicMaterial({
      map: getGlowTexture(),
      color: 0xff1826,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    this.groundGlow = new THREE.Mesh(splashGeo, this.groundGlowMat);
    this.groundGlow.position.set(0, 0.05, 0.08);
    this.groundGlow.renderOrder = 4;
    this.root.add(this.groundGlow);

    this.sirenLight = null;
    if (withPointLight) {
      this.sirenLight = new THREE.PointLight(0xff1420, 26, 46, 1.6);
      this.sirenLight.position.set(0, 1.9, 0.1);
      this.chassis.add(this.sirenLight);
    }

    // 7. Realistic Multi-Spoke Spinning Pursuit Alloy Wheels (crisp visible spokes, rotors & red calipers)
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x5c6676, metalness: 0.92, roughness: 0.18 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.84, metalness: 0.05 });
    const discMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.88, roughness: 0.25 });
    const calMat = new THREE.MeshStandardMaterial({ color: 0xd01822, metalness: 0.4, roughness: 0.32 });

    this.wheels = [];
    for (const [wx, wz, isF] of [[-0.96, -1.42, true], [0.96, -1.42, true], [-0.97, 1.40, false], [0.97, 1.40, false]]) {
      const w = createMultiSpokeWheel(isF, rimMat, tireMat, discMat, calMat, 0xc2ccd8);
      w.steerPivot.position.set(wx, w.radius, wz);
      w.isFront = isF;
      this.root.add(w.steerPivot);
      this.wheels.push(w);
    }

    this.flashPhase = Math.random() * 10;
    this.currentSirenHex = 0xff1826;
    this.currentSirenStrength = 1.0;
  }

  updateSirens(dt, speed, enablePointLight = true, steerAngle = 0) {
    this.flashPhase += dt * 12.0;
    const redOn = Math.sin(this.flashPhase) > 0;
    const strobe = (Math.sin(this.flashPhase * 3.0) > -0.25) ? 1.0 : 0.16;

    this.redLedMat.emissiveIntensity = redOn ? 8.5 * strobe : 0.35;
    this.blueLedMat.emissiveIntensity = !redOn ? 8.5 * strobe : 0.35;
    this.whiteStrobeMat.emissiveIntensity = strobe > 0.5 ? 5.2 : 0.4;
    this.redHaloMat.opacity = redOn ? 0.72 * strobe : 0.04;
    this.blueHaloMat.opacity = !redOn ? 0.72 * strobe : 0.04;

    this.currentSirenHex = redOn ? 0xff1826 : 0x1888ff;
    this.currentSirenStrength = strobe;

    this.groundGlowMat.color.setHex(this.currentSirenHex);
    this.groundGlowMat.opacity = 0.48 * strobe;

    if (this.sirenLight) {
      if (enablePointLight) {
        this.sirenLight.color.setHex(this.currentSirenHex);
        this.sirenLight.intensity = 34 * strobe;
      } else {
        this.sirenLight.intensity = 0;
      }
    }

    const spin = (speed / 0.36) * dt;
    for (const w of this.wheels) {
      w.spinGroup.rotation.x -= spin;
      if (w.isFront) {
        w.steerPivot.rotation.y = steerAngle;
      }
    }
  }
}
