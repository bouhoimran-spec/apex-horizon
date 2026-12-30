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

function createMultiSpokeWheel(isFront, rimMat, tireMat, discMat, caliperMat, hubColor = 0xdca83b) {
  const wheelRadius = isFront ? 0.36 : 0.385;
  const tireWidth = isFront ? 0.29 : 0.35;

  const steerPivot = new THREE.Group();
  const spinGroup = new THREE.Group();
  steerPivot.add(spinGroup);

  // Outer rubber tire
  const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, tireWidth, 24);
  tireGeo.rotateZ(Math.PI * 0.5);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  spinGroup.add(tire);

  // Outer metallic barrel rim lip
  const barrelGeo = new THREE.CylinderGeometry(wheelRadius * 0.72, wheelRadius * 0.72, tireWidth + 0.015, 22, 1, true);
  barrelGeo.rotateZ(Math.PI * 0.5);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  spinGroup.add(barrel);

  // Dark inner rim drum
  const drumMat = new THREE.MeshStandardMaterial({ color: 0x0c0e12, roughness: 0.6, metalness: 0.5 });
  const drumGeo = new THREE.CylinderGeometry(wheelRadius * 0.67, wheelRadius * 0.67, tireWidth * 0.88, 18);
  drumGeo.rotateZ(Math.PI * 0.5);
  spinGroup.add(new THREE.Mesh(drumGeo, drumMat));

  // Forged 5-twin-Y-spoke alloy wheel face (10 crisp spokes)
  const spokeCount = 5;
  const spokeLen = wheelRadius * 0.67;
  const spokeGeo = new THREE.BoxGeometry(0.032, spokeLen, 0.028);
  for (let i = 0; i < spokeCount; i++) {
    const baseAngle = (i / spokeCount) * Math.PI * 2;
    for (const sgn of [-1, 1]) {
      const ang = baseAngle + sgn * 0.17;
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      const rMid = spokeLen * 0.52;
      spoke.position.set(0, Math.cos(ang) * rMid, Math.sin(ang) * rMid);
      spoke.rotation.x = -ang - sgn * 0.16;
      const spokeL = spoke.clone();
      spokeL.position.x = tireWidth * 0.44;
      const spokeR = spoke.clone();
      spokeR.position.x = -tireWidth * 0.44;
      spinGroup.add(spokeL, spokeR);
    }
  }

  // Center lock hub nut
  const hubMat = new THREE.MeshStandardMaterial({ color: hubColor, metalness: 0.92, roughness: 0.18 });
  const hubGeo = new THREE.CylinderGeometry(0.055, 0.068, tireWidth + 0.04, 8);
  hubGeo.rotateZ(Math.PI * 0.5);
  spinGroup.add(new THREE.Mesh(hubGeo, hubMat));

  // Visible slotted Brake Disc Rotor (spins with wheel, glows red-orange under heavy braking)
  const discGeo = new THREE.CylinderGeometry(wheelRadius * 0.54, wheelRadius * 0.54, 0.045, 20);
  discGeo.rotateZ(Math.PI * 0.5);
  const disc = new THREE.Mesh(discGeo, discMat);
  spinGroup.add(disc);

  // Visible stationary Brake Caliper (mounted to steerPivot so it does NOT spin)
  const calGeo = new THREE.BoxGeometry(0.11, wheelRadius * 0.34, 0.15);
  const caliper = new THREE.Mesh(calGeo, caliperMat);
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

    // Materials (clearcoat: 1.0, metalness: 0.9 for gleaming PMREM reflections)
    this.paintMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xdba334,
      metalness: 0.9,
      roughness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 0.45,
      iridescenceIOR: 1.38,
      envMapIntensity: 2.25,
    });

    this.carbonMaterial = new THREE.MeshPhysicalMaterial({
      map: this.carbonTex,
      color: 0x565e6b,
      roughness: 0.28,
      metalness: 0.42,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.2,
    });

    this.glassMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x070d16,
      metalness: 0.35,
      roughness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 2.6,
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
    // 1. Sleek Carbon-fiber Front Splitter + aero endplates hugging curved nose
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.042, 0.38), this.carbonMaterial);
    splitter.position.set(0, 0.17, -2.09);
    this.chassis.add(splitter);

    for (const side of [-1, 1]) {
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.32), this.carbonMaterial);
      endplate.position.set(side * 0.95, 0.23, -2.02);
      this.chassis.add(endplate);
    }

    // 2. Carbon-fiber Side Skirts + rear aero strake
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 2.15), this.carbonMaterial);
      skirt.position.set(side * 0.94, 0.17, 0.02);
      this.chassis.add(skirt);

      const rearFin = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.19, 0.24), this.carbonMaterial);
      rearFin.position.set(side * 1.01, 0.25, 0.94);
      this.chassis.add(rearFin);
    }

    // 3. Multi-Fin Carbon-Fiber Rear Diffuser
    const diffBase = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.22, 0.38), this.carbonMaterial);
    diffBase.position.set(0, 0.24, 2.12);
    diffBase.rotation.x = -0.18;
    this.chassis.add(diffBase);

    for (const fx of [-0.66, -0.40, -0.14, 0.14, 0.40, 0.66]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.22, 0.44), this.carbonMaterial);
      fin.position.set(fx, 0.21, 2.16);
      this.chassis.add(fin);
    }

    // 4. Active Rear Spoiler (swan-neck pylons + contoured carbon airfoil + endplates)
    this.spoilerBaseY = 0.84;
    this.spoilerGroup = new THREE.Group();
    this.spoilerGroup.position.set(0, this.spoilerBaseY, 1.98);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.90, 0.048, 0.32), this.carbonMaterial);
    wing.position.set(0, 0.16, 0.06);
    wing.castShadow = true;
    this.spoilerGroup.add(wing);

    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.24, 0.13), this.carbonMaterial);
      pylon.position.set(side * 0.46, 0.06, 0.02);
      pylon.rotation.x = -0.22;
      this.spoilerGroup.add(pylon);

      const wingTip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.17, 0.38), this.paintMaterial);
      wingTip.position.set(side * 0.96, 0.16, 0.06);
      this.spoilerGroup.add(wingTip);
    }

    this.chassis.add(this.spoilerGroup);
  }

  _buildLightsAndExhausts() {
    // 1. Sleek Glowing LED Matrix Headlights
    for (const side of [-1, 1]) {
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.16), this.headlightMat);
      drl.position.set(side * 0.64, 0.50, -2.06);
      drl.rotation.y = side * -0.34;
      drl.rotation.z = side * 0.14;
      this.chassis.add(drl);

      const proj = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.075, 0.08), this.headlightMat);
      proj.position.set(side * 0.68, 0.44, -2.10);
      proj.rotation.y = side * -0.24;
      this.chassis.add(proj);
    }

    // Real Forward Headlight SpotLight + Target (player car only for constant light count & 60 FPS)
    this.headlightSpot = null;
    if (!this.isAI) {
      this.headlightSpot = new THREE.SpotLight(0xeef6ff, 0, 120, Math.PI * 0.28, 0.65, 1.3);
      this.headlightSpot.position.set(0, 0.64, -2.15);
      this.headlightTarget = new THREE.Object3D();
      this.headlightTarget.position.set(0, 0.0, -34);
      this.chassis.add(this.headlightSpot, this.headlightTarget);
      this.headlightSpot.target = this.headlightTarget;
    }

    // Soft Ground-Projected Headlight Pool Decal (clean, zero ugly polygonal cones!)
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
    const poolGeo = new THREE.PlaneGeometry(7.5, 18.0);
    poolGeo.rotateX(-Math.PI * 0.5);
    const poolMesh = new THREE.Mesh(poolGeo, poolMat);
    poolMesh.position.set(0, 0.06, -11.8);
    poolMesh.renderOrder = 4;
    this.root.add(poolMesh);

    // 2. Wrap-Around LED Taillight Bar + Corner Blades
    const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.08), this.taillightMat);
    tailBar.position.set(0, 0.60, 2.25);
    this.chassis.add(tailBar);

    for (const side of [-1, 1]) {
      const sideBlade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.34), this.taillightMat);
      sideBlade.position.set(side * 0.84, 0.60, 2.11);
      this.chassis.add(sideBlade);
    }

    // 3. Twin Center Titanium Exhaust Pipes + Animated Blue/Orange N2O Afterburner Flames & Backfire Pops
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4b4,
      metalness: 0.94,
      roughness: 0.2,
    });
    const innerPipeMat = new THREE.MeshStandardMaterial({
      color: 0x1a1210,
      emissive: 0xff5511,
      emissiveIntensity: 0.35,
    });

    this.flameCones = [];
    this.flameCoreCones = [];

    const outerFlameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 0.92, 0.22),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerFlameMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.35, 2.1, 3.8),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.outerFlameMat = outerFlameMat;
    this.innerFlameMat = innerFlameMat;

    const outerConeGeo = new THREE.ConeGeometry(0.145, 1.55, 10);
    outerConeGeo.rotateX(Math.PI * 0.5);
    outerConeGeo.translate(0, 0, 0.78);

    const innerConeGeo = new THREE.ConeGeometry(0.088, 1.05, 10);
    innerConeGeo.rotateX(Math.PI * 0.5);
    innerConeGeo.translate(0, 0, 0.52);

    for (const ex of [-0.24, 0.24]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.088, 0.28, 14), titaniumMat);
      pipe.rotation.x = Math.PI * 0.5;
      pipe.position.set(ex, 0.34, 2.25);
      this.chassis.add(pipe);

      const bore = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.29, 12), innerPipeMat);
      bore.rotation.x = Math.PI * 0.5;
      bore.position.set(ex, 0.34, 2.26);
      this.chassis.add(bore);

      const outerFlame = new THREE.Mesh(outerConeGeo, outerFlameMat);
      outerFlame.position.set(ex, 0.34, 2.34);
      this.chassis.add(outerFlame);
      this.flameCones.push(outerFlame);

      const innerFlame = new THREE.Mesh(innerConeGeo, innerFlameMat);
      innerFlame.position.set(ex, 0.34, 2.34);
      this.chassis.add(innerFlame);
      this.flameCoreCones.push(innerFlame);
    }

    // Shared rear dynamic point light (player car only)
    this.exhaustLight = null;
    if (!this.isAI) {
      this.exhaustLight = new THREE.PointLight(0xff1822, 2.0, 14, 1.7);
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

    const brakeIntensity = state.braking ? 6.8 : 2.6;
    this.taillightMat.emissiveIntensity = brakeIntensity;

    // 5. Headlights & Road Pool Glow
    const lightNeed = Math.max(state.darkness || 0, state.inTunnel ? 1.0 : 0.0);
    if (this.headlightSpot) this.headlightSpot.intensity = lightNeed * 105;
    this.headlightBeamMat.opacity = lightNeed * (this.isAI ? 0.22 : 0.34);
    this.headlightMat.emissiveIntensity = 2.2 + lightNeed * 2.8;

    // 6. Dual-Exhaust Blue/Orange N2O Afterburner Flames & Backfire Pops
    this.backfireTimer = Math.max(0, this.backfireTimer - dt);
    const flicker = 0.82 + Math.random() * 0.42;
    if (state.nitroActive) {
      // Intense electric-blue supersonic core + translucent golden-orange outer plasma sheath!
      this.outerFlameMat.color.setRGB(2.4, 0.72, 0.12);
      this.outerFlameMat.opacity = 0.50;
      this.innerFlameMat.color.setRGB(0.24, 2.35, 4.8);
      this.innerFlameMat.opacity = 0.96;
      for (let i = 0; i < this.flameCones.length; i++) {
        this.flameCones[i].visible = true;
        this.flameCoreCones[i].visible = true;
        this.flameCones[i].scale.set(1.12 + Math.random() * 0.14, 1.12 + Math.random() * 0.14, 1.08 * flicker);
        this.flameCoreCones[i].scale.set(1.12, 1.12, 1.28 * flicker);
      }
      if (this.exhaustLight) {
        this.exhaustLight.color.setHex(0x45c8ff);
        this.exhaustLight.intensity = 14 * flicker;
      }
    } else if (this.backfireTimer > 0) {
      const pop = this.backfireTimer / 0.11;
      this.outerFlameMat.color.setRGB(2.6, 0.78, 0.16);
      this.outerFlameMat.opacity = 0.68 * pop;
      this.innerFlameMat.color.setRGB(0.42, 1.9, 3.4);
      this.innerFlameMat.opacity = 0.75 * pop;
      for (let i = 0; i < this.flameCones.length; i++) {
        this.flameCones[i].visible = true;
        this.flameCoreCones[i].visible = true;
        const s = 0.25 + pop * 0.32;
        this.flameCones[i].scale.set(0.75, 0.75, s * flicker);
        this.flameCoreCones[i].scale.set(0.65, 0.65, s * 0.7);
      }
      if (this.exhaustLight) {
        this.exhaustLight.color.setHex(0xff7722);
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
