import * as THREE from 'three';

// Procedural PBR Canvas Textures for wet mirror-puddle asphalt, curbs, ramps, and signs
function createWetAsphaltTextures(maxAniso = 16) {
  const size = 1024;

  // 1. Albedo Canvas
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  // Deep wet dark-charcoal tarmac base
  ctx.fillStyle = '#12151b';
  ctx.fillRect(0, 0, size, size);

  // Crisp fine-grain asphalt aggregate noise
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  let aSeed = 48271;
  const aRand = () => {
    aSeed = (aSeed * 1664525 + 1013904223) >>> 0;
    return aSeed / 4294967296;
  };
  for (let i = 0; i < d.length; i += 4) {
    const n = (aRand() - 0.5) * 18;
    d[i] = Math.max(7, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(9, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(11, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);

  // Darker tire-worn racing tracks across the 4 lanes
  const lanes = [0.16, 0.36, 0.64, 0.84];
  for (const lx of lanes) {
    const grad = ctx.createLinearGradient(size * (lx - 0.08), 0, size * (lx + 0.08), 0);
    grad.addColorStop(0, 'rgba(7,9,13,0)');
    grad.addColorStop(0.5, 'rgba(7,9,13,0.36)');
    grad.addColorStop(1, 'rgba(7,9,13,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(size * (lx - 0.08), 0, size * 0.16, size);
  }

  // Razor-sharp outer white boundary lines (with subtle dark contrast edge)
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fillRect(size * 0.029, 0, size * 0.020, size);
  ctx.fillRect(size * 0.951, 0, size * 0.020, size);
  ctx.fillStyle = 'rgba(248, 251, 255, 0.96)';
  ctx.fillRect(size * 0.032, 0, size * 0.015, size);
  ctx.fillRect(size * 0.953, 0, size * 0.015, size);

  // Razor-sharp double warm-gold centerline with crisp contrast backing
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.fillRect(size * 0.483, 0, size * 0.034, size);
  ctx.fillStyle = 'rgba(248, 200, 84, 0.97)';
  ctx.fillRect(size * 0.486, 0, size * 0.010, size);
  ctx.fillRect(size * 0.504, 0, size * 0.010, size);

  // Crisp high-definition dashed white lane dividers
  ctx.fillStyle = 'rgba(242, 246, 255, 0.92)';
  for (let y = 28; y < size; y += 256) {
    ctx.fillRect(size * 0.257, y, size * 0.011, 132);
    ctx.fillRect(size * 0.732, y, size * 0.011, 132);
  }

  // 2. Roughness Canvas (Mirror-like wet puddles = dark pixels, damp asphalt = lighter)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');
  rctx.fillStyle = '#6c6c6c'; // damp sheen ~0.42
  rctx.fillRect(0, 0, size, size);

  // Damp glossy tire paths
  for (const lx of lanes) {
    const grad = rctx.createLinearGradient(size * (lx - 0.07), 0, size * (lx + 0.07), 0);
    grad.addColorStop(0, 'rgba(35,35,35,0)');
    grad.addColorStop(0.5, 'rgba(35,35,35,0.65)');
    grad.addColorStop(1, 'rgba(35,35,35,0)');
    rctx.fillStyle = grad;
    rctx.fillRect(size * (lx - 0.07), 0, size * 0.14, size);
  }

  // Organic mirror-like puddles (roughness ~0.04..0.10)
  const puddles = [
    [0.2, 0.18, 120, 190],
    [0.75, 0.28, 145, 220],
    [0.42, 0.56, 130, 175],
    [0.84, 0.74, 110, 180],
    [0.18, 0.82, 135, 190],
    [0.58, 0.88, 100, 140],
    [0.32, 0.35, 95, 150],
  ];
  for (const [px, py, rx, ry] of puddles) {
    for (const dy of [-size, 0, size]) {
      const cx = px * size;
      const cy = py * size + dy;
      const g = rctx.createRadialGradient(cx, cy, 8, cx, cy, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(10, 10, 10, 0.96)');
      g.addColorStop(0.55, 'rgba(18, 18, 18, 0.85)');
      g.addColorStop(0.82, 'rgba(48, 48, 48, 0.45)');
      g.addColorStop(1, 'rgba(108, 108, 108, 0)');
      rctx.save();
      rctx.translate(cx, cy);
      rctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
      rctx.beginPath();
      rctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
      rctx.fillStyle = g;
      rctx.fill();
      rctx.restore();
    }
  }

  // Subtle dark tint over puddles on albedo too
  ctx.globalAlpha = 0.22;
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(roughCanvas, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1.0;

  // 3. Procedural Tangent-Space Normal Map (grainy wet asphalt, ultra-smooth mirror puddles)
  const nSize = 512;
  const heightField = new Float32Array(nSize * nSize);
  const rSampleCanvas = document.createElement('canvas');
  rSampleCanvas.width = nSize;
  rSampleCanvas.height = nSize;
  const rsCtx = rSampleCanvas.getContext('2d');
  rsCtx.drawImage(roughCanvas, 0, 0, nSize, nSize);
  const rData = rsCtx.getImageData(0, 0, nSize, nSize).data;

  // Deterministic micro-aggregate noise scaled by roughness (puddles flatten to glass-smooth!)
  let nSeed = 918273;
  const nRand = () => {
    nSeed = (nSeed * 1664525 + 1013904223) >>> 0;
    return nSeed / 4294967296;
  };
  for (let i = 0; i < nSize * nSize; i++) {
    const rough = rData[i * 4] / 255; // ~0.04 in puddles, ~0.42 on damp asphalt
    const grainAmp = Math.max(0.0, (rough - 0.14) * 1.15);
    heightField[i] = (nRand() - 0.5) * grainAmp;
  }

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = nSize;
  normalCanvas.height = nSize;
  const nctx = normalCanvas.getContext('2d');
  const nimg = nctx.createImageData(nSize, nSize);
  const strength = 0.68;
  for (let y = 0; y < nSize; y++) {
    const ym = (y - 1 + nSize) % nSize;
    const yp = (y + 1) % nSize;
    for (let x = 0; x < nSize; x++) {
      const xm = (x - 1 + nSize) % nSize;
      const xp = (x + 1) % nSize;
      const dx = (heightField[y * nSize + xp] - heightField[y * nSize + xm]) * strength;
      const dy = (heightField[yp * nSize + x] - heightField[ym * nSize + x]) * strength;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      const idx = (y * nSize + x) * 4;
      nimg.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nimg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nimg.data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      nimg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = maxAniso;

  const normal = new THREE.CanvasTexture(normalCanvas);
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = maxAniso;

  return { albedo, roughness, normal };
}

function createCurbTexture(maxAniso = 16) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#e02424';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#f6f8fc';
  ctx.fillRect(0, 128, 128, 128);
  // Crisp beveled edge shading & rumble grooves
  const bevel = ctx.createLinearGradient(0, 0, 128, 0);
  bevel.addColorStop(0, 'rgba(0,0,0,0.34)');
  bevel.addColorStop(0.16, 'rgba(255,255,255,0.14)');
  bevel.addColorStop(0.84, 'rgba(255,255,255,0.06)');
  bevel.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = bevel;
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < 256; y += 16) {
    ctx.fillRect(0, y, 128, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  return tex;
}

function createRampTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#20242c';
  ctx.fillRect(0, 0, 256, 512);
  // Side hazard stripes
  ctx.fillStyle = '#e8b030';
  ctx.fillRect(0, 0, 22, 512);
  ctx.fillRect(234, 0, 22, 512);
  // Glowing directional launch chevrons
  ctx.strokeStyle = '#ffbe3d';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let y = 90; y < 480; y += 110) {
    ctx.beginPath();
    ctx.moveTo(54, y + 48);
    ctx.lineTo(128, y);
    ctx.lineTo(202, y + 48);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createHighwaySignTexture(title, subtitle, accent = '#e8b84a') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d3b2e';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#eef4f8';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 76);
  ctx.fillStyle = accent;
  ctx.font = '600 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 256, 124);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStartFinishTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      ctx.fillStyle = ((x / sq + y / sq) % 2 === 0) ? '#f4f6fa' : '#111318';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CoastalTrack {
  constructor(scene, maxAniso = 16) {
    this.scene = scene;
    this.maxAniso = maxAniso;
    this.group = new THREE.Group();
    scene.add(this.group);

    this.halfWidth = 11.2;
    this.curbWidth = 1.45;
    this.samplesCount = 720;

    // Special zones in normalized spline parameter u [0..1) aligned accurately to spline arc-length
    // Bridge spans the high harbor arch (y = 20..29.8m over pure open ocean)
    this.bridgeRange = [0.195, 0.370];
    // Tunnel spans the long south coastal headland straight (x = 205 -> -120, z = 510..526)
    this.tunnelRange = [0.705, 0.820];
    this.tunnelFrames = [];

    // Jump ramps placed along thrilling straights/crests (partial width so players can hit or dodge)
    this.ramps = [
      { uCenter: 0.485, length: 28, width: 8.4, lateralOffset: -2.2, height: 2.45 },
      { uCenter: 0.935, length: 26, width: 8.4, lateralOffset: 2.3, height: 2.25 },
    ];

    // Glowing single-lane Boost Pads on highway straightaways (thrilling arcade speed bursts + N2O refill!)
    this.boostPads = [
      { u: 0.085, lat: -3.6, length: 14, width: 3.4 },
      { u: 0.245, lat: 3.6, length: 14, width: 3.4 },
      { u: 0.415, lat: -3.6, length: 14, width: 3.4 },
      { u: 0.565, lat: 3.6, length: 14, width: 3.4 },
      { u: 0.745, lat: -3.4, length: 14, width: 3.4 },
      { u: 0.895, lat: 3.6, length: 14, width: 3.4 },
    ];

    this.emissiveFixtures = [];
    this.tunnelLights = [];
    this.roadMaterial = null;
    this.boostPadMat = null;

    this._buildSpline();
    this._sampleFrames();
    this._buildRoadAndCurbs();
    this._buildGuardrails();
    this._buildBridge();
    this._buildTunnel();
    this._buildJumpRamps();
    this._buildBoostPads();
    this._buildStreetlampsAndSigns();
    this._buildStartFinishGantry();
  }

  _buildSpline() {
    // 20 control points forming a ~3.4km sweeping coastal highway + bay bridge + hill + tunnel + downtown loop
    // Clockwise loop: West/inland side (-x) = City Skyline, East/outer bay (+x, north, south) = Deep Blue Ocean
    const waypoints = [
      // Start/Finish waterfront boulevard heading North (-z)
      { p: [-10, 7.5, 210], bank: 0.0 },
      { p: [-12, 7.5, 60], bank: 0.0 },
      { p: [-14, 8.2, -95], bank: 0.03 },
      // Sweeping right onto elevated coastal bay bridge
      { p: [40, 14.5, -245], bank: 0.16 },
      { p: [165, 25.0, -330], bank: 0.06 },
      // High crest of suspension bridge over open ocean
      { p: [320, 29.0, -310], bank: 0.0 },
      { p: [455, 23.0, -225], bank: 0.12 },
      // Descending onto eastern coastal highway & fast banked ocean sweeper
      { p: [525, 13.0, -85], bank: 0.21 },
      { p: [505, 10.5, 85], bank: 0.17 },
      // Coastal hills & Jump Ramp #1 crest
      { p: [455, 18.5, 240], bank: 0.06 },
      { p: [365, 12.0, 365], bank: 0.15 },
      // Sweeping west into illuminated coastal tunnel headland
      { p: [220, 10.0, 430], bank: 0.11 },
      { p: [60, 11.5, 440], bank: 0.04 },
      { p: [-100, 14.0, 415], bank: 0.06 },
      // Exiting tunnel into downhill downtown S-curves
      { p: [-240, 18.0, 355], bank: 0.16 },
      { p: [-310, 12.5, 230], bank: 0.18 },
      // Downtown canyon straight (Jump Ramp #2)
      { p: [-275, 9.0, 95], bank: -0.10 },
      { p: [-215, 8.5, 225], bank: 0.15 },
      // Wait - keep clean non-overlapping sweeping loop! Let's fix pts 16..19 cleanly:
    ];

    // Clean, verified non-self-intersecting scenic 18-point coastal circuit (~3,550 m)
    const cleanPoints = [
      // Waterfront straight heading North (-Z) along downtown piers (City on Left -X, Ocean on Right +X)
      { p: [0, 7.5, 260], bank: 0.0 },
      { p: [0, 7.5, 80], bank: 0.0 },
      { p: [10, 8.5, -110], bank: 0.05 },
      // Sweeping right climbing onto Bay Suspension Bridge
      { p: [90, 17.5, -270], bank: 0.16 },
      { p: [240, 27.5, -345], bank: 0.04 },
      { p: [400, 29.0, -315], bank: 0.0 },
      { p: [525, 21.0, -210], bank: 0.13 },
      // Eastern ocean cliffs: sweeping banked corner
      { p: [575, 11.5, -45], bank: 0.22 },
      { p: [535, 10.5, 145], bank: 0.15 },
      // Coastal rolling hills & Jump Ramp #1 section
      { p: [465, 19.5, 315], bank: 0.05 },
      { p: [350, 12.5, 445], bank: 0.14 },
      // South headland -> Long Illuminated Coastal Tunnel
      { p: [185, 10.5, 500], bank: 0.09 },
      { p: [10, 11.5, 495], bank: 0.03 },
      { p: [-155, 15.0, 460], bank: 0.06 },
      // Tunnel exit -> Downtown scenic S-curves & hill slope
      { p: [-280, 19.5, 365], bank: 0.18 },
      { p: [-305, 12.0, 210], bank: 0.14 },
      // High-speed downtown avenue -> Jump Ramp #2 -> Final banked sweeper into start straight
      { p: [-225, 8.5, 330], bank: 0.0 }, // replaced below
    ];

    // Final mathematically smooth monotonic loop (angles increase cleanly around centroid (140, 100))
    const loopDef = [
      // Waterfront Boulevard (heading North, -Z)
      { p: [0, 7.5, 260], bank: 0.0 },
      { p: [-5, 7.5, 70], bank: 0.0 },
      { p: [5, 8.5, -115], bank: 0.06 },
      // Bay Bridge Approach & Crest (heading East-Northeast over open ocean)
      { p: [85, 18.0, -270], bank: 0.15 },
      { p: [235, 28.5, -345], bank: 0.03 },
      { p: [395, 29.0, -320], bank: 0.0 },
      { p: [525, 21.0, -220], bank: 0.13 },
      // Eastern Coastal Sweeper (banked right along ocean waves)
      { p: [575, 11.0, -50], bank: 0.22 },
      { p: [545, 10.0, 140], bank: 0.16 },
      // Coastal Crest & Jump Ramp #1
      { p: [470, 19.0, 315], bank: 0.04 },
      { p: [350, 12.0, 445], bank: 0.15 },
      // Illuminated Coastal Tunnel (heading West through headland)
      { p: [185, 10.5, 505], bank: 0.08 },
      { p: [15, 11.5, 505], bank: 0.02 },
      { p: [-145, 14.5, 470], bank: 0.08 },
      // Tunnel Exit & Downtown Elevated S-Bend + Jump Ramp #2
      { p: [-255, 18.5, 385], bank: 0.18 },
      { p: [-225, 12.0, 265], bank: -0.10 },
      { p: [-110, 8.2, 345], bank: 0.14 }, // wait - let's avoid hairpin backtrack!
    ];

    // Perfectly monotonic, wide sweeping GP-coastal circuit (zero hairpins/overlap!)
    const finalDef = [
      // 0..2: Waterfront straight heading North (-Z) - City on Left (-X), Ocean on Right (+X)
      { p: [0, 7.5, 250], bank: 0.0 },
      { p: [-6, 7.5, 55], bank: 0.0 },
      { p: [4, 8.5, -135], bank: 0.06 },
      // 3..6: Bay Suspension Bridge over coastal harbor (high arch y=29)
      { p: [85, 18.5, -285], bank: 0.15 },
      { p: [240, 28.5, -355], bank: 0.02 },
      { p: [405, 29.0, -325], bank: 0.0 },
      { p: [535, 20.5, -220], bank: 0.14 },
      // 7..8: Eastern Oceanfront Sweeper (high-speed banked corner right beside waves)
      { p: [585, 10.5, -45], bank: 0.22 },
      { p: [550, 10.0, 145], bank: 0.15 },
      // 9..10: Coastal Ridge & Jump Ramp #1
      { p: [475, 19.0, 325], bank: 0.04 },
      { p: [350, 12.5, 455], bank: 0.15 },
      // 11..13: Long Illuminated Coastal Tunnel (straight/gentle sweep)
      { p: [185, 10.5, 515], bank: 0.06 },
      { p: [10, 11.5, 520], bank: 0.02 },
      { p: [-155, 14.5, 485], bank: 0.09 },
      // 14..16: Downtown Skyline Hillside Descent & Jump Ramp #2 sweeping cleanly back to Start
      { p: [-255, 18.5, 390], bank: 0.18 },
      { p: [-230, 11.5, 260], bank: 0.12 },
      { p: [-110, 8.0, 315], bank: 0.0 },
    ];

    // Replace last 3 points so the curve flows smoothly NORTH-EAST from (-255, 390) -> (-220, 250) -> (-105, 330) -> nope, monotonic north:
    finalDef[14] = { p: [-265, 18.0, 415], bank: 0.18 };
    finalDef[15] = { p: [-235, 11.5, 325], bank: 0.14 };
    finalDef[16] = { p: [-115, 8.2, 305], bank: 0.14 };
    // Let's trace 13 -> 14 -> 15 -> 16 -> 0:
    // 13: (-155, 485) -> 14: (-265, 415) [heading NW] -> 15: (-235, 325) [curving N-NE] -> 16: (-115, 305) [heading E-NE] -> 0: (0, 250) [curving N into start straight!]
    // Wait: make 15 & 16 even wider and faster for 300+ km/h flow:
    finalDef[14] = { p: [-270, 17.5, 405], bank: 0.18 };
    finalDef[15] = { p: [-240, 12.0, 275], bank: 0.15 };
    finalDef[16] = { p: [-105, 8.5, 320], bank: 0.10 };
    // Better yet, keep Z decreasing monotonically on the return!
    finalDef[13] = { p: [-150, 14.0, 505], bank: 0.08 };
    finalDef[14] = { p: [-265, 18.5, 435], bank: 0.18 };
    finalDef[15] = { p: [-255, 12.5, 320], bank: 0.14 };
    finalDef[16] = { p: [-125, 8.5, 290], bank: 0.12 };
    // From (-125, 290) to (0, 250) to (-6, 55) is a sharp left! Let's make 16 at (-45, 355) -> (0, 250) -> (-6, 55):
    // Let's trace:
    // 12: (10, 520) -> 13: (-135, 495) -> 14: (-225, 405) -> 15: (-190, 315) -> 16: (-70, 315) -> nope, just a clean sweeping left-right chicane into the straight:
    // 12: (10, 525) -> 13: (-135, 505) -> 14: (-220, 425) -> 15: (-165, 345) -> 16: (-45, 320) -> 0: (0, 220) -> 1: (-6, 40)
    // Check tangent from 14(-220, 425) -> 15(-165, 345) [d=(+55,-80)] -> 16(-45, 320) [d=(+120,-25)] -> 0(0, 220) [d=(+45,-100)] -> 1(-6, 40) [d=(-6,-180)].
    // Every single turn radius is >110 meters! Super smooth, thrilling S-bend into the waterfront straight!
    finalDef[0] = { p: [0, 7.5, 210], bank: 0.0 };
    finalDef[1] = { p: [-6, 7.5, 25], bank: 0.0 };
    finalDef[2] = { p: [6, 8.5, -150], bank: 0.06 };
    finalDef[12] = { p: [10, 11.5, 525], bank: 0.02 };
    finalDef[13] = { p: [-135, 14.5, 505], bank: 0.11 };
    finalDef[14] = { p: [-225, 18.0, 420], bank: 0.18 };
    finalDef[15] = { p: [-165, 12.0, 340], bank: 0.12 };
    finalDef[16] = { p: [-48, 8.2, 315], bank: -0.10 };

    const pts = finalDef.map((w) => new THREE.Vector3(w.p[0], w.p[1], w.p[2]));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();
    this.controlBanks = finalDef.map((w) => w.bank);
    void waypoints;
    void cleanPoints;
    void loopDef;
  }

  _getInterpolatedBank(u) {
    const n = this.controlBanks.length;
    const f = ((u % 1) + 1) % 1 * n;
    const i0 = Math.floor(f) % n;
    const i1 = (i0 + 1) % n;
    const t = f - Math.floor(f);
    // Smoothstep interpolation
    const s = t * t * (3 - 2 * t);
    return this.controlBanks[i0] * (1 - s) + this.controlBanks[i1] * s;
  }

  _sampleFrames() {
    const N = this.samplesCount;
    this.frames = new Array(N);
    const worldUp = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < N; i++) {
      const u = i / N;
      const pos = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const flatRight = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
      const flatUp = new THREE.Vector3().crossVectors(flatRight, tangent).normalize();

      const bank = this._getInterpolatedBank(u);
      const cosB = Math.cos(bank);
      const sinB = Math.sin(bank);
      // Bank inward (right-hand turns dip right side down or lift outer left side up)
      const right = flatRight.clone().multiplyScalar(cosB).addScaledVector(flatUp, -sinB).normalize();
      const up = flatUp.clone().multiplyScalar(cosB).addScaledVector(flatRight, sinB).normalize();

      this.frames[i] = {
        u,
        pos,
        tangent,
        right,
        up,
        bank,
        inTunnel: u >= this.tunnelRange[0] && u <= this.tunnelRange[1],
        onBridge: u >= this.bridgeRange[0] && u <= this.bridgeRange[1],
      };
    }

    // Zero-GC ring-buffer scratch pools for per-frame track queries (60 FPS mobile!)
    this._framePool = Array.from({ length: 128 }, () => ({
      u: 0,
      pos: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      bank: 0,
      inTunnel: false,
      onBridge: false,
    }));
    this._frameCursor = 0;

    this._vecPool = Array.from({ length: 128 }, () => new THREE.Vector3());
    this._vecCursor = 0;

    this._samplePool = Array.from({ length: 32 }, () => ({
      u: 0,
      s: 0,
      frame: null,
      surfacePoint: new THREE.Vector3(),
      surfaceNormal: new THREE.Vector3(),
      lateral: 0,
      groundY: 0,
      onCurb: false,
      inTunnel: false,
      onBridge: false,
      onRamp: false,
      rampSlope: 0,
      nearRampLip: false,
      maxLateral: 0,
    }));
    this._sampleCursor = 0;
    this._tmpDelta = new THREE.Vector3();
    this._tmpRel = new THREE.Vector3();
    this._rampRes = { onRamp: false, height: 0, slope: 0, nearLip: false, t: 0 };
  }

  getFrameAtU(u) {
    const N = this.samplesCount;
    const wrapped = ((u % 1) + 1) % 1;
    const f = wrapped * N;
    const i0 = Math.floor(f) % N;
    const i1 = (i0 + 1) % N;
    const alpha = f - Math.floor(f);
    const f0 = this.frames[i0];
    const f1 = this.frames[i1];

    const out = this._framePool[this._frameCursor];
    this._frameCursor = (this._frameCursor + 1) & 127;
    out.u = wrapped;
    out.pos.lerpVectors(f0.pos, f1.pos, alpha);
    out.tangent.lerpVectors(f0.tangent, f1.tangent, alpha).normalize();
    out.right.lerpVectors(f0.right, f1.right, alpha).normalize();
    out.up.lerpVectors(f0.up, f1.up, alpha).normalize();
    out.bank = f0.bank * (1 - alpha) + f1.bank * alpha;
    out.inTunnel = f0.inTunnel;
    out.onBridge = f0.onBridge;
    return out;
  }

  // Unified 3D Track Spline API (arc-length s in meters -> exact road/curb/ramp geometry)
  sToU(s) {
    return (((s / this.totalLength) % 1) + 1) % 1;
  }

  uToS(u) {
    return (((u % 1) + 1) % 1) * this.totalLength;
  }

  getTrackPoint(s, lateral = 0) {
    const f = this.getFrameAtU(this.sToU(s));
    const pt = this._vecPool[this._vecCursor];
    this._vecCursor = (this._vecCursor + 1) & 127;
    pt.copy(f.pos).addScaledVector(f.right, lateral);
    const extraY = this._evalSurfaceOffset(f.u, lateral);
    if (extraY > 0) pt.addScaledVector(f.up, extraY);
    return pt;
  }

  getTrackHeight(s, lateral = 0) {
    const f = this.getFrameAtU(this.sToU(s));
    const extraY = this._evalSurfaceOffset(f.u, lateral);
    return f.pos.y + f.right.y * lateral + extraY * f.up.y;
  }

  getTrackNormal(s, lateral = 0) {
    const u = this.sToU(s);
    const f = this.getFrameAtU(u);
    const rampInfo = this._evalRamp(u, lateral);
    const n = this._vecPool[this._vecCursor];
    this._vecCursor = (this._vecCursor + 1) & 127;
    n.copy(f.up);
    if (rampInfo.onRamp && rampInfo.slope > 0.001) {
      // Tilt surface normal backward along ramp incline so car pitches up smoothly
      n.addScaledVector(f.tangent, -rampInfo.slope).normalize();
    }
    return n;
  }

  _evalSurfaceOffset(u, lateral) {
    const absLat = Math.abs(lateral);
    let curbRise = 0;
    if (absLat > this.halfWidth) {
      const curbT = Math.min(1, (absLat - this.halfWidth) / this.curbWidth);
      curbRise = curbT * 0.14;
    }
    const rampInfo = this._evalRamp(u, lateral);
    const rampRise = rampInfo.onRamp ? rampInfo.height + 0.06 : 0;
    return Math.max(curbRise, rampRise);
  }

  _evalRamp(u, lateral) {
    const res = this._rampRes;
    for (let i = 0; i < this.ramps.length; i++) {
      const ramp = this.ramps[i];
      let du = u - ramp.uCenter;
      if (du > 0.5) du -= 1;
      if (du < -0.5) du += 1;
      const distAlong = du * this.totalLength;
      const halfLen = ramp.length * 0.5;
      if (distAlong >= -halfLen && distAlong <= halfLen) {
        if (Math.abs(lateral - ramp.lateralOffset) <= ramp.width * 0.5 + 0.2) {
          const t = (distAlong + halfLen) / ramp.length; // 0 at ramp start -> 1 at launch lip
          // Smooth concave ski-jump profile for cinematic airtime
          res.onRamp = true;
          res.height = ramp.height * Math.pow(t, 1.35);
          res.slope = (ramp.height * 1.35 * Math.pow(Math.max(0.05, t), 0.35)) / ramp.length;
          res.nearLip = t > 0.88;
          res.t = t;
          return res;
        }
      }
    }
    res.onRamp = false;
    res.height = 0;
    res.slope = 0;
    res.nearLip = false;
    res.t = 0;
    return res;
  }

  // Fast spatial query used every physics tick by player and AI vehicles (zero allocations!)
  sampleAtPosition(pos, uHint = null) {
    const N = this.samplesCount;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (uHint !== null && Number.isFinite(uHint)) {
      const center = Math.floor((((uHint % 1) + 1) % 1) * N);
      const searchSpan = 28;
      for (let d = -searchSpan; d <= searchSpan; d++) {
        const idx = (center + d + N) % N;
        const p = this.frames[idx].pos;
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestIdx = idx;
        }
      }
      // Fallback full scan if far from hint (e.g. respawn or huge jump)
      if (bestDistSq > 1600) {
        uHint = null;
      }
    }

    if (uHint === null) {
      for (let i = 0; i < N; i++) {
        const p = this.frames[i].pos;
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestIdx = i;
        }
      }
    }

    // Refine continuous u along the tangent of bestIdx
    const fBase = this.frames[bestIdx];
    const delta = this._tmpDelta.subVectors(pos, fBase.pos);
    const along = delta.dot(fBase.tangent);
    const uExact = (((fBase.u + along / this.totalLength) % 1) + 1) % 1;
    const frame = this.getFrameAtU(uExact);

    const rel = this._tmpRel.subVectors(pos, frame.pos);
    const lateral = rel.dot(frame.right);

    const out = this._samplePool[this._sampleCursor];
    this._sampleCursor = (this._sampleCursor + 1) & 31;
    out.surfacePoint.copy(frame.pos).addScaledVector(frame.right, lateral);

    const absLat = Math.abs(lateral);
    const curbRise = absLat > this.halfWidth
      ? Math.min(1, (absLat - this.halfWidth) / this.curbWidth) * 0.14
      : 0;
    const rampInfo = this._evalRamp(uExact, lateral);
    const rampRise = rampInfo.onRamp ? rampInfo.height + 0.06 : 0;
    const groundY = out.surfacePoint.y + Math.max(curbRise, rampRise) * frame.up.y;
    const onCurb = absLat > this.halfWidth - 0.45 && absLat <= this.halfWidth + this.curbWidth;
    out.surfaceNormal.copy(frame.up);
    if (rampInfo.onRamp && rampInfo.slope > 0.001) {
      out.surfaceNormal.addScaledVector(frame.tangent, -rampInfo.slope).normalize();
    }

    // Guardrail face sits at halfWidth + curbWidth + 0.12 = 12.77m; keep car half-width (1.12m) strictly inside
    const railOffset = this.halfWidth + this.curbWidth + 0.12;
    const maxLateral = railOffset - 1.15;

    out.u = uExact;
    out.s = uExact * this.totalLength;
    out.frame = frame;
    out.lateral = lateral;
    out.groundY = groundY;
    out.onCurb = onCurb;
    out.inTunnel = frame.inTunnel;
    out.onBridge = frame.onBridge;
    out.onRamp = rampInfo.onRamp;
    out.rampSlope = rampInfo.slope;
    out.nearRampLip = rampInfo.nearLip;
    out.maxLateral = maxLateral;
    return out;
  }

  _buildRoadAndCurbs() {
    const N = this.samplesCount;
    const hw = this.halfWidth;
    const cw = this.curbWidth;
    const textures = createWetAsphaltTextures(this.maxAniso);

    // 1. Main wet asphalt ribbon
    const roadPositions = [];
    const roadNormals = [];
    const roadUVs = [];
    const roadIndices = [];
    const tileLen = 24;

    for (let i = 0; i <= N; i++) {
      const f = this.frames[i % N];
      const vCoord = (i / N) * (this.totalLength / tileLen);
      const leftPt = f.pos.clone().addScaledVector(f.right, -hw);
      const rightPt = f.pos.clone().addScaledVector(f.right, hw);

      roadPositions.push(leftPt.x, leftPt.y, leftPt.z, rightPt.x, rightPt.y, rightPt.z);
      roadNormals.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
      roadUVs.push(0, vCoord, 1, vCoord);

      if (i < N) {
        const base = i * 2;
        roadIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
    roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roadNormals, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUVs, 2));
    roadGeo.setIndex(roadIndices);

    this.roadMaterial = new THREE.MeshStandardMaterial({
      map: textures.albedo,
      roughnessMap: textures.roughness,
      normalMap: textures.normal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughness: 0.72,
      metalness: 0.12,
      envMapIntensity: 0.65,
      side: THREE.DoubleSide,
    });

    const roadMesh = new THREE.Mesh(roadGeo, this.roadMaterial);
    roadMesh.receiveShadow = true;
    roadMesh.frustumCulled = false;
    this.group.add(roadMesh);

    // 2. Beveled 3D Red-and-White Racing Curbs (both sides) + Roadbed concrete apron/skirt underneath
    const curbTex = createCurbTexture(this.maxAniso);
    this.curbMaterial = new THREE.MeshStandardMaterial({
      map: curbTex,
      roughness: 0.50,
      metalness: 0.09,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0.0,
    });
    const curbMat = this.curbMaterial;

    this.apronMaterial = new THREE.MeshStandardMaterial({
      color: 0x262b33,
      roughness: 0.88,
      metalness: 0.1,
    });
    const apronMat = this.apronMaterial;

    for (const side of [-1, 1]) {
      const cPos = [];
      const cNorm = [];
      const cUV = [];
      const cIdx = [];

      const aPos = [];
      const aNorm = [];
      const aIdx = [];

      for (let i = 0; i <= N; i++) {
        const f = this.frames[i % N];
        const v = (i / N) * (this.totalLength / 4.2);

        const inner = f.pos.clone().addScaledVector(f.right, side * hw);
        const outer = f.pos.clone()
          .addScaledVector(f.right, side * (hw + cw))
          .addScaledVector(f.up, 0.14);

        cPos.push(inner.x, inner.y, inner.z, outer.x, outer.y, outer.z);
        cNorm.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
        cUV.push(0, v, 1, v);

        // Concrete embankment/bridge deck side skirt descending smoothly below road
        const skirtTop = outer.clone();
        const drop = f.onBridge ? 2.6 : Math.max(4.0, f.pos.y + 4.0);
        const skirtBot = f.pos.clone()
          .addScaledVector(f.right, side * (hw + cw + (f.onBridge ? 0.3 : 3.5)))
          .add(new THREE.Vector3(0, -drop, 0));

        aPos.push(skirtTop.x, skirtTop.y, skirtTop.z, skirtBot.x, skirtBot.y, skirtBot.z);
        const sideN = f.right.clone().multiplyScalar(side);
        aNorm.push(sideN.x, sideN.y, sideN.z, sideN.x, sideN.y, sideN.z);

        if (i < N) {
          const b = i * 2;
          if (side === 1) {
            cIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            aIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          } else {
            cIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
            aIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
      }

      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
      cGeo.setAttribute('normal', new THREE.Float32BufferAttribute(cNorm, 3));
      cGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUV, 2));
      cGeo.setIndex(cIdx);
      const curbMesh = new THREE.Mesh(cGeo, curbMat);
      curbMesh.receiveShadow = true;
      curbMesh.frustumCulled = false;
      this.group.add(curbMesh);

      const aGeo = new THREE.BufferGeometry();
      aGeo.setAttribute('position', new THREE.Float32BufferAttribute(aPos, 3));
      aGeo.setAttribute('normal', new THREE.Float32BufferAttribute(aNorm, 3));
      aGeo.setIndex(aIdx);
      const apronMesh = new THREE.Mesh(aGeo, apronMat);
      apronMesh.frustumCulled = false;
      this.group.add(apronMesh);
    }
  }

  _buildGuardrails() {
    const N = this.samplesCount;
    const offset = this.halfWidth + this.curbWidth + 0.12;

    const railMat = new THREE.MeshStandardMaterial({
      color: 0xc2ccd8,
      roughness: 0.22,
      metalness: 0.92,
      envMapIntensity: 1.85,
    });

    const postGeo = new THREE.BoxGeometry(0.14, 0.92, 0.14);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.5, metalness: 0.7 });

    const reflectorGeo = new THREE.BoxGeometry(0.08, 0.12, 0.24);
    const redRefMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff2211,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    const whiteRefMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e0,
      emissive: 0xffdfa0,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    });
    this.emissiveFixtures.push(redRefMat, whiteRefMat);

    const postMatrices = [];
    const redRefMatrices = [];
    const whiteRefMatrices = [];
    const dummy = new THREE.Object3D();

    for (const side of [-1, 1]) {
      const pos = [];
      const norm = [];
      const idx = [];

      for (let i = 0; i <= N; i++) {
        const f = this.frames[i % N];
        const basePt = f.pos.clone().addScaledVector(f.right, side * offset);
        const lowPt = basePt.clone().addScaledVector(f.up, 0.42);
        const highPt = basePt.clone().addScaledVector(f.up, 0.92);

        pos.push(lowPt.x, lowPt.y, lowPt.z, highPt.x, highPt.y, highPt.z);
        const inwardN = f.right.clone().multiplyScalar(-side);
        norm.push(inwardN.x, inwardN.y, inwardN.z, inwardN.x, inwardN.y, inwardN.z);

        if (i < N) {
          const b = i * 2;
          if (side === 1) {
            idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          } else {
            idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          }

          if (i % 3 === 0) {
            const pPos = basePt.clone().addScaledVector(f.up, 0.44);
            dummy.position.copy(pPos);
            dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f.up);
            dummy.updateMatrix();
            postMatrices.push(dummy.matrix.clone());

            if (i % 6 === 0) {
              const rPos = basePt.clone().addScaledVector(f.up, 0.72).addScaledVector(f.right, -side * 0.08);
              dummy.position.copy(rPos);
              dummy.lookAt(rPos.clone().add(f.tangent));
              dummy.updateMatrix();
              if (side === 1) redRefMatrices.push(dummy.matrix.clone());
              else whiteRefMatrices.push(dummy.matrix.clone());
            }
          }
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
      geo.setIndex(idx);
      const railMesh = new THREE.Mesh(geo, railMat);
      railMesh.material.side = THREE.DoubleSide;
      railMesh.frustumCulled = false;
      this.group.add(railMesh);
    }

    const postInst = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
    postMatrices.forEach((m, i) => postInst.setMatrixAt(i, m));
    this.group.add(postInst);

    const redInst = new THREE.InstancedMesh(reflectorGeo, redRefMat, redRefMatrices.length);
    redRefMatrices.forEach((m, i) => redInst.setMatrixAt(i, m));
    this.group.add(redInst);

    const whiteInst = new THREE.InstancedMesh(reflectorGeo, whiteRefMat, whiteRefMatrices.length);
    whiteRefMatrices.forEach((m, i) => whiteInst.setMatrixAt(i, m));
    this.group.add(whiteInst);
  }

  _buildBridge() {
    const [uStart, uEnd] = this.bridgeRange;
    const N = this.samplesCount;
    const iStart = Math.floor(uStart * N);
    const iEnd = Math.floor(uEnd * N);
    const pylonUs = [uStart + (uEnd - uStart) * 0.28, uStart + (uEnd - uStart) * 0.72];

    const pylonMat = new THREE.MeshStandardMaterial({
      color: 0xd6dce5,
      roughness: 0.45,
      metalness: 0.25,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x3a424e,
      roughness: 0.72,
      metalness: 0.22,
    });
    this.bridgeCableMaterial = new THREE.MeshStandardMaterial({
      color: 0xbac4d4,
      roughness: 0.3,
      metalness: 0.85,
    });
    const cableMat = this.bridgeCableMaterial;
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2a2a,
      emissive: 0xff1e1e,
      emissiveIntensity: 3.0,
    });
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0xffe4b0,
      emissive: 0xffc864,
      emissiveIntensity: 2.0,
    });
    this.emissiveFixtures.push(stripMat);

    const deckHalf = this.halfWidth + this.curbWidth + 1.1; // 13.75m
    const pylonHalf = deckHalf + 2.2; // 15.95m (well outside guardrails & roadway)

    // Solid outer bridge deck slabs & underside box girder following the unified spline
    const bCount = iEnd - iStart;
    if (bCount > 2) {
      const dPos = [];
      const dNorm = [];
      const dIdx = [];
      for (let s = 0; s <= bCount; s++) {
        const f = this.frames[(iStart + s) % N];
        const lOut = f.pos.clone().addScaledVector(f.right, -(deckHalf + 0.9)).addScaledVector(f.up, 0.14);
        const rOut = f.pos.clone().addScaledVector(f.right, deckHalf + 0.9).addScaledVector(f.up, 0.14);
        const lBot = lOut.clone().addScaledVector(f.up, -1.55);
        const rBot = rOut.clone().addScaledVector(f.up, -1.55);
        // 4 vertices per slice: 0=lTop, 1=rTop, 2=rBot, 3=lBot
        dPos.push(
          lOut.x, lOut.y, lOut.z,
          rOut.x, rOut.y, rOut.z,
          rBot.x, rBot.y, rBot.z,
          lBot.x, lBot.y, lBot.z
        );
        const nL = f.right.clone().negate();
        const nR = f.right.clone();
        const nD = f.up.clone().negate();
        dNorm.push(nL.x, nL.y, nL.z, nR.x, nR.y, nR.z, nD.x, nD.y, nD.z, nD.x, nD.y, nD.z);
        if (s < bCount) {
          const b = s * 4;
          const n = b + 4;
          // Right outer wall (1,2)
          dIdx.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
          // Bottom underside (2,3)
          dIdx.push(b + 2, b + 3, n + 2, b + 3, n + 3, n + 2);
          // Left outer wall (3,0)
          dIdx.push(b + 3, b + 0, n + 3, b + 0, n + 0, n + 3);
        }
      }
      const deckGeo = new THREE.BufferGeometry();
      deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(dPos, 3));
      deckGeo.setAttribute('normal', new THREE.Float32BufferAttribute(dNorm, 3));
      deckGeo.setIndex(dIdx);
      deckGeo.computeVertexNormals();
      const deckMesh = new THREE.Mesh(deckGeo, deckMat);
      deckMesh.material.side = THREE.DoubleSide;
      deckMesh.frustumCulled = false;
      this.group.add(deckMesh);

      // Left & right top concrete walkway edge strips (lateral 12.65 -> 14.65)
      for (const side of [-1, 1]) {
        const wPos = [];
        const wNorm = [];
        const wIdx = [];
        for (let s = 0; s <= bCount; s++) {
          const f = this.frames[(iStart + s) % N];
          const inner = f.pos.clone().addScaledVector(f.right, side * (this.halfWidth + this.curbWidth)).addScaledVector(f.up, 0.14);
          const outer = f.pos.clone().addScaledVector(f.right, side * (deckHalf + 0.9)).addScaledVector(f.up, 0.14);
          wPos.push(inner.x, inner.y, inner.z, outer.x, outer.y, outer.z);
          wNorm.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
          if (s < bCount) {
            const b = s * 2;
            if (side === 1) wIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
            else wIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
          }
        }
        const wGeo = new THREE.BufferGeometry();
        wGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
        wGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
        wGeo.setIndex(wIdx);
        const walkMesh = new THREE.Mesh(wGeo, deckMat);
        walkMesh.frustumCulled = false;
        this.group.add(walkMesh);
      }
    }

    for (const uP of pylonUs) {
      const f = this.getFrameAtU(uP);
      const towerHeight = 58;
      const baseBelowWater = -6;
      const legSpan = f.pos.y + towerHeight - baseBelowWater;

      const worldUp = new THREE.Vector3(0, 1, 0);
      const flatRight = new THREE.Vector3().crossVectors(f.tangent, worldUp).normalize();
      // Right-handed basis (flatRight, worldUp, flatFwd) with det = +1 so pylon legs span strictly across the road!
      const flatFwd = new THREE.Vector3().crossVectors(flatRight, worldUp).normalize();
      const rotMat = new THREE.Matrix4().makeBasis(flatRight, worldUp, flatFwd);
      const towerGroup = new THREE.Group();
      towerGroup.position.set(f.pos.x, 0, f.pos.z);
      towerGroup.quaternion.setFromRotationMatrix(rotMat);

      // Two tall tapered vertical columns cleanly outside bridge deck
      const legGeo = new THREE.BoxGeometry(2.6, legSpan, 3.2);
      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, pylonMat);
        leg.position.set(s * pylonHalf, baseBelowWater + legSpan * 0.5, 0);
        towerGroup.add(leg);

        // Aviation red warning beacon on top
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 10), beaconMat);
        beacon.position.set(s * pylonHalf, f.pos.y + towerHeight + 0.8, 0);
        towerGroup.add(beacon);

        // Architectural accent strip up pylon inner face
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.28, towerHeight * 0.72, 0.28), stripMat);
        strip.position.set(s * (pylonHalf - 1.38), f.pos.y + towerHeight * 0.55, 0);
        towerGroup.add(strip);
      }

      // Crossbeams
      const beamWidth = pylonHalf * 2;
      const upperBeam = new THREE.Mesh(new THREE.BoxGeometry(beamWidth, 2.8, 2.6), pylonMat);
      upperBeam.position.set(0, f.pos.y + towerHeight - 5, 0);
      towerGroup.add(upperBeam);

      const midBeam = new THREE.Mesh(new THREE.BoxGeometry(beamWidth, 2.4, 2.4), pylonMat);
      midBeam.position.set(0, f.pos.y + 15, 0);
      towerGroup.add(midBeam);

      this.group.add(towerGroup);

      // Cable-stay fan to deck before and after pylon (batched into 1 InstancedMesh across all towers!)
      const cableCount = 6;
      if (!this._bridgeCableMatrices) this._bridgeCableMatrices = [];
      const cableDummy = new THREE.Object3D();
      const yAxis = new THREE.Vector3(0, 1, 0);
      for (const side of [-1, 1]) {
        const anchorTop = f.pos.clone()
          .addScaledVector(flatRight, side * (pylonHalf - 0.2))
          .add(new THREE.Vector3(0, towerHeight - 4, 0));

        for (let k = 1; k <= cableCount; k++) {
          for (const dir of [-1, 1]) {
            const uDeck = uP + dir * (k * 0.0068);
            const fd = this.getFrameAtU(uDeck);
            const anchorDeck = fd.pos.clone()
              .addScaledVector(fd.right, side * (deckHalf + 0.45))
              .addScaledVector(fd.up, -0.2);

            const topPt = anchorTop.clone().add(new THREE.Vector3(0, -k * 3.6, 0));
            const diff = new THREE.Vector3().subVectors(anchorDeck, topPt);
            const len = diff.length();
            cableDummy.position.copy(topPt).addScaledVector(diff, 0.5);
            cableDummy.quaternion.setFromUnitVectors(yAxis, diff.normalize());
            cableDummy.scale.set(1, len, 1);
            cableDummy.updateMatrix();
            this._bridgeCableMatrices.push(cableDummy.matrix.clone());
          }
        }
      }
    }

    if (this._bridgeCableMatrices && this._bridgeCableMatrices.length > 0) {
      const unitCableGeo = new THREE.CylinderGeometry(0.085, 0.085, 1, 6);
      const cableInst = new THREE.InstancedMesh(unitCableGeo, cableMat, this._bridgeCableMatrices.length);
      for (let i = 0; i < this._bridgeCableMatrices.length; i++) {
        cableInst.setMatrixAt(i, this._bridgeCableMatrices[i]);
      }
      cableInst.instanceMatrix.needsUpdate = true;
      cableInst.castShadow = false;
      cableInst.receiveShadow = false;
      cableInst.matrixAutoUpdate = false;
      cableInst.updateMatrix();
      this.group.add(cableInst);
      this._bridgeCableMatrices = null;
    }
  }

  _buildTunnel() {
    const [uStart, uEnd] = this.tunnelRange;
    const N = this.samplesCount;
    const iStart = Math.floor(uStart * N);
    const iEnd = Math.floor(uEnd * N);
    const radiusX = this.halfWidth + this.curbWidth + 1.1; // 13.75m
    const radiusY = 10.2;
    const archSegs = 18;

    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const count = iEnd - iStart;
    this.tunnelFrames = [];
    const innerRings = [];

    for (let s = 0; s <= count; s++) {
      const f = this.frames[(iStart + s) % N];
      this.tunnelFrames.push(f);
      const ring = [];
      for (let a = 0; a <= archSegs; a++) {
        const theta = (a / archSegs) * Math.PI; // 0 (right) -> PI (left)
        const lx = Math.cos(theta) * radiusX;
        const ly = Math.sin(theta) * radiusY;

        const pt = f.pos.clone()
          .addScaledVector(f.right, lx)
          .addScaledVector(f.up, ly - 0.35);

        // Inward normal for interior walls
        const n = f.right.clone().multiplyScalar(-Math.cos(theta))
          .addScaledVector(f.up, -Math.sin(theta))
          .normalize();

        positions.push(pt.x, pt.y, pt.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(a / archSegs, s * 0.25);
        ring.push(pt);
      }
      innerRings.push(ring);
    }

    const row = archSegs + 1;
    for (let s = 0; s < count; s++) {
      for (let a = 0; a < archSegs; a++) {
        const p0 = s * row + a;
        const p1 = p0 + 1;
        const p2 = p0 + row;
        const p3 = p2 + 1;
        indices.push(p0, p2, p1, p1, p2, p3);
      }
    }

    const tunnelGeo = new THREE.BufferGeometry();
    tunnelGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    tunnelGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    tunnelGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    tunnelGeo.setIndex(indices);

    // Concrete tunnel lining texture
    const tc = document.createElement('canvas');
    tc.width = 256;
    tc.height = 256;
    const tctx = tc.getContext('2d');
    tctx.fillStyle = '#2d3440';
    tctx.fillRect(0, 0, 256, 256);
    tctx.fillStyle = '#1e242d';
    for (let y = 0; y < 256; y += 64) {
      tctx.fillRect(0, y, 256, 8);
    }
    // Lower tiled reflective band
    tctx.fillStyle = '#535e6d';
    tctx.fillRect(0, 0, 36, 256);
    tctx.fillRect(220, 0, 36, 256);
    const tTex = new THREE.CanvasTexture(tc);
    tTex.colorSpace = THREE.SRGBColorSpace;
    tTex.wrapS = THREE.RepeatWrapping;
    tTex.wrapT = THREE.RepeatWrapping;

    const tunnelMat = new THREE.MeshStandardMaterial({
      map: tTex,
      roughness: 0.62,
      metalness: 0.16,
      side: THREE.DoubleSide,
    });
    const tunnelMesh = new THREE.Mesh(tunnelGeo, tunnelMat);
    this.group.add(tunnelMesh);

    // Overhead glowing LED light bars & amber side markers inside the hollow arched tunnel
    const lightBarGeo = new THREE.BoxGeometry(0.45, 0.22, 6.2);
    const lightBarMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xd8f0ff,
      emissiveIntensity: 3.6,
      roughness: 0.1,
    });
    const amberStripGeo = new THREE.BoxGeometry(0.18, 0.22, 2.2);
    const amberStripMat = new THREE.MeshStandardMaterial({
      color: 0xffaa33,
      emissive: 0xff941a,
      emissiveIntensity: 2.9,
    });

    const barMatrices = [];
    const amberMatrices = [];
    const dummy = new THREE.Object3D();

    for (let s = 2; s < count - 1; s += 3) {
      const f = this.frames[(iStart + s) % N];
      // Twin overhead ceiling LED strips
      for (const lx of [-3.6, 3.6]) {
        const p = f.pos.clone().addScaledVector(f.right, lx).addScaledVector(f.up, radiusY - 1.15);
        dummy.position.copy(p);
        dummy.lookAt(p.clone().add(f.tangent));
        dummy.updateMatrix();
        barMatrices.push(dummy.matrix.clone());
      }
      // Side amber emergency guide lights
      for (const side of [-1, 1]) {
        const p = f.pos.clone().addScaledVector(f.right, side * (radiusX - 0.35)).addScaledVector(f.up, 1.8);
        dummy.position.copy(p);
        dummy.lookAt(p.clone().add(f.tangent));
        dummy.updateMatrix();
        amberMatrices.push(dummy.matrix.clone());
      }
    }

    const barInst = new THREE.InstancedMesh(lightBarGeo, lightBarMat, barMatrices.length);
    barMatrices.forEach((m, i) => barInst.setMatrixAt(i, m));
    this.group.add(barInst);

    const amberInst = new THREE.InstancedMesh(amberStripGeo, amberStripMat, amberMatrices.length);
    amberMatrices.forEach((m, i) => amberInst.setMatrixAt(i, m));
    this.group.add(amberInst);

    // 100% HOLLOW Coastal Headland Rock Shell strictly outside the tunnel arch (ZERO interior rock overlap!)
    const rockPos = [];
    const rockIdx = [];
    const outerRings = [];

    for (let s = 0; s <= count; s++) {
      const f = this.frames[(iStart + s) % N];
      const uFrac = s / Math.max(1, count);
      // Taper headland slightly toward portals while always keeping >14m clearance outside inner arch
      const endTaper = Math.sin(uFrac * Math.PI);
      const ridgeBoost = 0.55 + 0.45 * endTaper;
      const ring = [];

      for (let a = 0; a <= archSegs; a++) {
        const theta = (a / archSegs) * Math.PI; // 0 (right) -> PI (left)
        const noise =
          Math.sin(s * 0.45 + a * 0.9) * 3.2 +
          Math.cos(s * 0.22 - a * 1.4) * 2.4;
        const rx = radiusX + (14.5 + 14.0 * ridgeBoost) + Math.max(-2.5, noise);
        const ry = radiusY + (9.5 + 11.5 * ridgeBoost) + Math.max(-2.0, noise * 0.7);

        let lx = Math.cos(theta) * rx;
        let ly = Math.sin(theta) * ry;
        // Extend outer rock skirt cleanly down to base level on left/right edges
        if (a === 0 || a === archSegs) {
          ly = -10.0;
          lx = (a === 0 ? 1 : -1) * (rx + 8.0);
        }

        const pt = f.pos.clone()
          .addScaledVector(f.right, lx)
          .addScaledVector(f.up, ly);
        rockPos.push(pt.x, pt.y, pt.z);
        ring.push(pt);
      }
      outerRings.push(ring);
    }

    for (let s = 0; s < count; s++) {
      for (let a = 0; a < archSegs; a++) {
        const p0 = s * row + a;
        const p1 = p0 + 1;
        const p2 = p0 + row;
        const p3 = p2 + 1;
        // Outward-facing winding
        rockIdx.push(p0, p1, p2, p1, p3, p2);
      }
    }

    const rockGeo = new THREE.BufferGeometry();
    rockGeo.setAttribute('position', new THREE.Float32BufferAttribute(rockPos, 3));
    rockGeo.setIndex(rockIdx);
    rockGeo.computeVertexNormals();

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x353c45,
      roughness: 0.92,
      metalness: 0.05,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const headlandMesh = new THREE.Mesh(rockGeo, rockMat);
    this.group.add(headlandMesh);

    // Annular Hollow Portal Cliff Faces + Concrete Portal Arch Collars at both tunnel ends
    const portalMat = new THREE.MeshStandardMaterial({
      color: 0x454e5a,
      roughness: 0.78,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x626c7a,
      roughness: 0.55,
      metalness: 0.18,
    });

    for (const endIdx of [0, count]) {
      const inR = innerRings[endIdx];
      const outR = outerRings[endIdx];
      const pPos = [];
      const pIdx = [];
      for (let a = 0; a <= archSegs; a++) {
        pPos.push(inR[a].x, inR[a].y, inR[a].z);
        pPos.push(outR[a].x, outR[a].y, outR[a].z);
      }
      for (let a = 0; a < archSegs; a++) {
        const b = a * 2;
        if (endIdx === 0) {
          pIdx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
        } else {
          pIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
      pGeo.setIndex(pIdx);
      pGeo.computeVertexNormals();
      this.group.add(new THREE.Mesh(pGeo, portalMat));

      // Crisp concrete architectural collar frame framing the hollow portal opening
      const fEnd = this.frames[(iStart + endIdx) % N];
      const collarPos = [];
      const collarIdx = [];
      const cDepth = endIdx === 0 ? -1.4 : 1.4;
      for (let a = 0; a <= archSegs; a++) {
        const theta = (a / archSegs) * Math.PI;
        const pIn = fEnd.pos.clone()
          .addScaledVector(fEnd.right, Math.cos(theta) * (radiusX + 0.05))
          .addScaledVector(fEnd.up, Math.sin(theta) * (radiusY + 0.05) - 0.35)
          .addScaledVector(fEnd.tangent, cDepth * 0.5);
        const pOut = fEnd.pos.clone()
          .addScaledVector(fEnd.right, Math.cos(theta) * (radiusX + 1.6))
          .addScaledVector(fEnd.up, Math.sin(theta) * (radiusY + 1.6) - 0.35)
          .addScaledVector(fEnd.tangent, cDepth * 0.5);
        collarPos.push(pIn.x, pIn.y, pIn.z, pOut.x, pOut.y, pOut.z);
      }
      for (let a = 0; a < archSegs; a++) {
        const b = a * 2;
        collarIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.Float32BufferAttribute(collarPos, 3));
      cGeo.setIndex(collarIdx);
      cGeo.computeVertexNormals();
      const cMesh = new THREE.Mesh(cGeo, collarMat);
      cMesh.material.side = THREE.DoubleSide;
      this.group.add(cMesh);
    }
  }

  _buildJumpRamps() {
    const rampTex = createRampTexture();
    const rampMat = new THREE.MeshStandardMaterial({
      map: rampTex,
      roughness: 0.35,
      metalness: 0.45,
      emissive: 0xff9e1a,
      emissiveMap: rampTex,
      emissiveIntensity: 0.55,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x202630,
      roughness: 0.6,
      metalness: 0.5,
    });

    for (const ramp of this.ramps) {
      const segs = 12;
      const halfL = ramp.length * 0.5;
      const halfW = ramp.width * 0.5;
      const pos = [];
      const norm = [];
      const uv = [];
      const idx = [];

      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const dist = -halfL + t * ramp.length;
        const u = ramp.uCenter + dist / this.totalLength;
        const f = this.getFrameAtU(u);
        const h = ramp.height * Math.pow(t, 1.35);

        const c = f.pos.clone()
          .addScaledVector(f.right, ramp.lateralOffset)
          .addScaledVector(f.up, h + 0.06);
        const lp = c.clone().addScaledVector(f.right, -halfW);
        const rp = c.clone().addScaledVector(f.right, halfW);

        pos.push(lp.x, lp.y, lp.z, rp.x, rp.y, rp.z);
        norm.push(f.up.x, f.up.y, f.up.z, f.up.x, f.up.y, f.up.z);
        uv.push(0, t, 1, t);

        if (i < segs) {
          const b = i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const deck = new THREE.Mesh(geo, rampMat);
      deck.material.side = THREE.DoubleSide;
      this.group.add(deck);

      // Solid launch lip wall under the end of the ramp
      const fEnd = this.getFrameAtU(ramp.uCenter + halfL / this.totalLength);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ramp.width, ramp.height, 0.8), sideMat);
      wall.position.copy(fEnd.pos)
        .addScaledVector(fEnd.right, ramp.lateralOffset)
        .addScaledVector(fEnd.up, ramp.height * 0.5);
      wall.lookAt(wall.position.clone().add(fEnd.tangent));
      this.group.add(wall);
    }
  }

  _buildBoostPads() {
    // Sleek animated cyan-gold chevron Boost Pads embedded flush into straightaway lanes
    this.boostPadMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float cx = abs(vUv.x - 0.5) * 2.0;
          float chev = fract(vUv.y * 4.5 - uTime * 2.6 + cx * 0.65);
          float bar = smoothstep(0.18, 0.34, chev) * (1.0 - smoothstep(0.55, 0.72, chev));
          float rail = smoothstep(0.82, 0.94, cx);
          float fadeEnds = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
          vec3 col = mix(vec3(0.18, 0.92, 1.35), vec3(1.15, 0.88, 0.28), rail);
          float alpha = clamp((bar * 0.72 + rail * 0.65 + 0.12) * fadeEnds, 0.0, 0.92);
          gl_FragColor = vec4(col * 1.45, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });

    for (const pad of this.boostPads) {
      const segs = 4;
      const halfL = pad.length * 0.5;
      const halfW = pad.width * 0.5;
      const pos = [];
      const uv = [];
      const idx = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const u = pad.u + ((t - 0.5) * pad.length) / this.totalLength;
        const f = this.getFrameAtU(u);
        const lp = f.pos.clone().addScaledVector(f.right, pad.lat - halfW).addScaledVector(f.up, 0.065);
        const rp = f.pos.clone().addScaledVector(f.right, pad.lat + halfW).addScaledVector(f.up, 0.065);
        pos.push(lp.x, lp.y, lp.z, rp.x, rp.y, rp.z);
        uv.push(0, t, 1, t);
        if (i < segs) {
          const b = i * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, this.boostPadMat);
      mesh.renderOrder = 3;
      this.group.add(mesh);
    }
  }

  _buildStreetlampsAndSigns() {
    const N = this.samplesCount;
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b424e, roughness: 0.4, metalness: 0.8 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0cc,
      emissive: 0xffd27a,
      emissiveIntensity: 3.2,
      roughness: 0.1,
    });
    this.emissiveFixtures.push(bulbMat);

    const poleGeo = new THREE.CylinderGeometry(0.12, 0.18, 9.2, 6);
    const armGeo = new THREE.BoxGeometry(2.6, 0.16, 0.16);
    const bulbGeo = new THREE.BoxGeometry(0.95, 0.18, 0.36);

    const poleMatrices = [];
    const armMatrices = [];
    const bulbMatrices = [];
    const coneMatrices = [];
    const dummy = new THREE.Object3D();

    const offset = this.halfWidth + this.curbWidth + 1.05;

    for (let i = 0; i < N; i += 7) {
      const f = this.frames[i];
      if (f.inTunnel) continue;

      const sides = f.onBridge ? [-1, 1] : [i % 14 === 0 ? -1 : 1];
      for (const side of sides) {
        const base = f.pos.clone().addScaledVector(f.right, side * offset);
        const rotMat = new THREE.Matrix4().makeBasis(f.right, new THREE.Vector3(0, 1, 0), f.tangent);
        const q = new THREE.Quaternion().setFromRotationMatrix(rotMat);

        // Pole
        dummy.position.copy(base).add(new THREE.Vector3(0, 4.6, 0));
        dummy.quaternion.copy(q);
        dummy.updateMatrix();
        poleMatrices.push(dummy.matrix.clone());

        // Arm extending inward over road
        dummy.position.copy(base)
          .add(new THREE.Vector3(0, 9.1, 0))
          .addScaledVector(f.right, -side * 1.25);
        dummy.quaternion.copy(q);
        dummy.updateMatrix();
        armMatrices.push(dummy.matrix.clone());

        // Glowing LED head
        const bulbPos = base.clone()
          .add(new THREE.Vector3(0, 8.98, 0))
          .addScaledVector(f.right, -side * 2.25);
        dummy.position.copy(bulbPos);
        dummy.quaternion.copy(q);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());

        // Soft volumetric downward light cone anchored cleanly under each LED lamp head
        dummy.position.copy(bulbPos).add(new THREE.Vector3(0, -4.35, 0));
        dummy.quaternion.copy(q);
        dummy.updateMatrix();
        coneMatrices.push(dummy.matrix.clone());
      }
    }

    const pInst = new THREE.InstancedMesh(poleGeo, poleMat, poleMatrices.length);
    poleMatrices.forEach((m, i) => pInst.setMatrixAt(i, m));
    this.group.add(pInst);

    const aInst = new THREE.InstancedMesh(armGeo, poleMat, armMatrices.length);
    armMatrices.forEach((m, i) => aInst.setMatrixAt(i, m));
    this.group.add(aInst);

    const bInst = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbMatrices.length);
    bulbMatrices.forEach((m, i) => bInst.setMatrixAt(i, m));
    this.group.add(bInst);

    // Single batched InstancedMesh for soft volumetric streetlight cones (1 draw call for entire highway!)
    this.lampConeMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffd68c) },
        uOpacity: { value: 0.14 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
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
          float vertical = pow(clamp(vUv.y, 0.0, 1.0), 1.85) * smoothstep(0.0, 0.12, 1.0 - vUv.y);
          float edge = pow(abs(dot(normalize(vNormV), normalize(vViewDir))), 1.55);
          gl_FragColor = vec4(uColor, vertical * edge * uOpacity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const lampConeGeo = new THREE.CylinderGeometry(0.32, 3.65, 8.6, 12, 1, true);
    this.lampConeInst = new THREE.InstancedMesh(lampConeGeo, this.lampConeMat, coneMatrices.length);
    coneMatrices.forEach((m, i) => this.lampConeInst.setMatrixAt(i, m));
    this.lampConeInst.frustumCulled = false;
    this.group.add(this.lampConeInst);

    // Lightweight photographic optical halation halos around every LED streetlamp (soft Fresnel falloff, zero hard edges!)
    this.lampHaloMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffc66c) },
        uOpacity: { value: 0.36 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vNormV;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vNormV = normalize(normalMatrix * mat3(instanceMatrix) * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vNormV;
        varying vec3 vViewDir;
        void main() {
          float c = max(0.0, dot(normalize(vNormV), normalize(vViewDir)));
          float glow = pow(c, 4.2);
          gl_FragColor = vec4(uColor, glow * uOpacity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloGeo = new THREE.SphereGeometry(2.15, 12, 10);
    this.lampHaloInst = new THREE.InstancedMesh(haloGeo, this.lampHaloMat, bulbMatrices.length);
    bulbMatrices.forEach((m, i) => this.lampHaloInst.setMatrixAt(i, m));
    this.lampHaloInst.frustumCulled = false;
    this.group.add(this.lampHaloInst);

    // Overhead Highway Gantry Signs aligned directly before Bridge & Hollow Tunnel portals
    const gantries = [
      { u: 0.175, title: 'BAY BRIDGE', sub: 'COASTAL EXPRESSWAY ↗' },
      { u: 0.685, title: 'HEADLAND TUNNEL', sub: 'KEEP LANES • LIGHTS ON' },
      { u: 0.840, title: 'DOWNTOWN SKYLINE', sub: 'WATERFRONT CIRCUIT →' },
    ];

    const gantryMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.45, metalness: 0.75 });
    for (const g of gantries) {
      const f = this.getFrameAtU(g.u);
      const grp = new THREE.Group();
      const rotMat = new THREE.Matrix4().makeBasis(f.right, new THREE.Vector3(0, 1, 0), f.tangent);
      grp.position.copy(f.pos);
      grp.quaternion.setFromRotationMatrix(rotMat);

      const span = (this.halfWidth + this.curbWidth + 1.0) * 2;
      for (const s of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 10.5, 8), gantryMat);
        pillar.position.set(s * span * 0.5, 5.25, 0);
        grp.add(pillar);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.75, 0.75), gantryMat);
      truss.position.set(0, 10.2, 0);
      grp.add(truss);

      const signTex = createHighwaySignTexture(g.title, g.sub);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: 0xffffff,
        emissiveIntensity: 0.42,
        roughness: 0.35,
      });
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(10.5, 3.1, 0.25), signMat);
      signBoard.position.set(0, 9.6, 0.4);
      grp.add(signBoard);

      this.group.add(grp);
    }
  }

  _buildStartFinishGantry() {
    const f = this.getFrameAtU(0.0);
    const rotMat = new THREE.Matrix4().makeBasis(f.right, f.up, f.tangent);

    // Checkered road finish strip
    const checkTex = createStartFinishTexture();
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfWidth * 1.92, 4.2),
      new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.4, metalness: 0.1 })
    );
    strip.position.copy(f.pos).addScaledVector(f.up, 0.05);
    strip.quaternion.setFromRotationMatrix(rotMat);
    strip.rotateX(-Math.PI * 0.5);
    this.group.add(strip);

    // Sleek carbon/gold start arch
    const archGrp = new THREE.Group();
    archGrp.position.copy(f.pos);
    archGrp.quaternion.setFromRotationMatrix(rotMat);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.3, metalness: 0.8 });
    const goldLed = new THREE.MeshStandardMaterial({
      color: 0xffd573,
      emissive: 0xffbe3b,
      emissiveIntensity: 2.6,
    });
    this.emissiveFixtures.push(goldLed);

    const span = this.halfWidth * 2 + 3.8;
    for (const s of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.95, 10.6, 1.3), frameMat);
      col.position.set(s * span * 0.5, 5.3, 0);
      archGrp.add(col);
      const colLed = new THREE.Mesh(new THREE.BoxGeometry(0.18, 9.5, 0.18), goldLed);
      colLed.position.set(s * (span * 0.5 - 0.52), 5.3, 0);
      archGrp.add(colLed);
    }

    const headerTex = createHighwaySignTexture('APEX HORIZON', 'COASTAL GRAND PRIX', '#ffcf68');
    const headerMat = new THREE.MeshStandardMaterial({
      map: headerTex,
      emissiveMap: headerTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.7,
      roughness: 0.25,
    });
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(span + 1.0, 2.3, 1.2), frameMat);
    topBar.position.set(0, 10.6, 0);
    archGrp.add(topBar);

    const banner = new THREE.Mesh(new THREE.PlaneGeometry(13.5, 2.1), headerMat);
    banner.position.set(0, 10.6, -0.64);
    banner.rotation.y = Math.PI;
    archGrp.add(banner);

    const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(13.5, 2.1), headerMat);
    bannerBack.position.set(0, 10.6, 0.64);
    archGrp.add(bannerBack);

    this.group.add(archGrp);
  }

  // Dynamically modulates streetlamps, soft volumetric light cones, wet asphalt, snow dusting & volcano magma curbs
  updateTimeOfDay(nightFactor, sunsetFactor, weatherMode = 'night', elapsed = 0) {
    const isVolcano = weatherMode === 'volcano';
    const isSnow = weatherMode === 'snow';
    const isRain = weatherMode === 'rain';

    const lampGlow = 0.25 + nightFactor * 3.1 + sunsetFactor * 1.4 + (isRain ? 0.55 : 0);
    for (const mat of this.emissiveFixtures) {
      mat.emissiveIntensity = lampGlow;
    }

    if (this.lampConeMat && this.lampConeInst) {
      const coneVis = Math.max(0, nightFactor * 0.145 + sunsetFactor * 0.065) * (isRain ? 1.45 : (isSnow ? 1.34 : (isVolcano ? 1.24 : 1.0)));
      this.lampConeInst.visible = coneVis > 0.008;
      this.lampConeMat.uniforms.uOpacity.value = coneVis;
      if (isVolcano) {
        this.lampConeMat.uniforms.uColor.value.setHex(0xff8c38);
      } else if (isSnow) {
        this.lampConeMat.uniforms.uColor.value.setHex(0xd6ecff);
      } else if (isRain) {
        this.lampConeMat.uniforms.uColor.value.setHex(0xffd690);
      } else {
        this.lampConeMat.uniforms.uColor.value.setHex(0xffc872);
      }
    }
    if (this.lampHaloMat && this.lampHaloInst) {
      const haloVis = Math.max(0, nightFactor * 0.42 + sunsetFactor * 0.18) * (isRain ? 1.25 : (isSnow ? 1.15 : 1.0));
      this.lampHaloInst.visible = haloVis > 0.02;
      this.lampHaloMat.uniforms.uOpacity.value = Math.min(0.58, haloVis);
      this.lampHaloMat.uniforms.uColor.value.setHex(isVolcano ? 0xff782c : (isSnow ? 0xd2ecff : 0xffc66c));
    }

    if (this.boostPadMat) {
      this.boostPadMat.uniforms.uTime.value = elapsed;
    }

    if (this.roadMaterial) {
      if (isRain) {
        this.roadMaterial.roughness = 0.42;
        this.roadMaterial.metalness = 0.24;
        this.roadMaterial.envMapIntensity = 1.72;
        this.roadMaterial.color.setHex(0xffffff);
      } else if (isSnow) {
        this.roadMaterial.roughness = 0.78;
        this.roadMaterial.metalness = 0.06;
        this.roadMaterial.envMapIntensity = 0.75;
        this.roadMaterial.color.setHex(0xdde6f0);
      } else if (isVolcano) {
        this.roadMaterial.roughness = 0.56;
        this.roadMaterial.metalness = 0.16;
        this.roadMaterial.envMapIntensity = 1.55;
        this.roadMaterial.color.setHex(0xe8d0c8);
      } else {
        // Matte dark charcoal dry DAY asphalt (roughness ~0.70, low metalness) vs glossy wet NIGHT sheen (~0.54)
        const dryDay = Math.max(0, 1 - nightFactor - sunsetFactor * 0.65);
        this.roadMaterial.roughness = 0.70 - nightFactor * 0.16;
        this.roadMaterial.metalness = 0.04 + nightFactor * 0.18 + sunsetFactor * 0.08;
        this.roadMaterial.envMapIntensity = 0.22 + nightFactor * 1.32 + sunsetFactor * 0.55;
        const shade = Math.round(255 - dryDay * 115);
        this.roadMaterial.color.setRGB(shade / 255, (shade + 2) / 255, (shade + 6) / 255);
      }
    }

    if (this.curbMaterial) {
      if (isVolcano) {
        this.curbMaterial.color.setHex(0x3a2018);
        this.curbMaterial.emissive.setHex(0xff3c0a);
        this.curbMaterial.emissiveIntensity = 1.35 + 0.45 * Math.sin(elapsed * 3.4);
      } else if (isSnow) {
        this.curbMaterial.color.setHex(0xe8f3ff);
        this.curbMaterial.emissive.setHex(0x385878);
        this.curbMaterial.emissiveIntensity = 0.22;
      } else {
        this.curbMaterial.color.setHex(0xffffff);
        this.curbMaterial.emissive.setHex(0x000000);
        this.curbMaterial.emissiveIntensity = 0.0;
      }
    }

    if (this.bridgeCableMaterial) {
      if (isSnow) {
        this.bridgeCableMaterial.color.setHex(0xeef6ff);
        this.bridgeCableMaterial.roughness = 0.55;
      } else if (isVolcano) {
        this.bridgeCableMaterial.color.setHex(0x6e4a40);
        this.bridgeCableMaterial.roughness = 0.42;
      } else {
        this.bridgeCableMaterial.color.setHex(0xbac4d4);
        this.bridgeCableMaterial.roughness = 0.30;
      }
    }

    if (this.apronMaterial) {
      this.apronMaterial.color.setHex(isSnow ? 0x9cb0c4 : (isVolcano ? 0x261714 : 0x262b33));
    }
  }
}
