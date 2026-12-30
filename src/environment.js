import * as THREE from 'three';

// 1. High-Res 1024x1024 Interior-Mapped Glass Curtain-Wall Skyscraper Atlas
// Returns { dayTex, nightTex, roughTex, metalTex, cols, rows } with structural mullions, recessed reflective glass
// (metalness 0.88, roughness 0.08), perspective 3D room interiors (ceilings, walls, Venetian blinds, curtains,
// furniture silhouettes), warm amber apartments + cool cyan-white office floors + naturally dark unlit glass.
function createBuildingTextures(variant = 0, maxAniso = 16) {
  const w = 1024;
  const h = 1024;

  const dayCanvas = document.createElement('canvas');
  dayCanvas.width = w;
  dayCanvas.height = h;
  const dctx = dayCanvas.getContext('2d');

  const nightCanvas = document.createElement('canvas');
  nightCanvas.width = w;
  nightCanvas.height = h;
  const nctx = nightCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rctx = roughCanvas.getContext('2d');

  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = w;
  metalCanvas.height = h;
  const mctx = metalCanvas.getContext('2d');

  // Structural anodized aluminum & architectural concrete mullion frames
  const frameColors = ['#18202a', '#202630', '#16202d', '#242324'];
  const spandrelColors = ['#11161e', '#151a22', '#0f1620', '#18181a'];
  const glassTops = ['#22384f', '#1c3146', '#26425c', '#233444'];
  const glassBots = ['#0b1420', '#0a121c', '#0e1b29', '#0e1620'];

  dctx.fillStyle = frameColors[variant % frameColors.length];
  dctx.fillRect(0, 0, w, h);

  nctx.fillStyle = '#000000';
  nctx.fillRect(0, 0, w, h);

  // Structural concrete/anodized mullions (roughness ~0.76, metalness ~0.28)
  rctx.fillStyle = 'rgb(194,194,194)';
  rctx.fillRect(0, 0, w, h);
  mctx.fillStyle = 'rgb(72,72,72)';
  mctx.fillRect(0, 0, w, h);

  const cols = variant % 2 === 0 ? 8 : 6;
  const rows = 20;
  const cellW = w / cols;
  const cellH = h / rows;
  const padX = variant % 2 === 0 ? 8 : 11;
  const padY = 7;

  // Varied architectural interior lighting palettes (warm tungsten apartments, cool modern offices, dim twilight lounges)
  const warmCeil = ['#ffe8be', '#ffd898', '#ffcf82', '#ffdfab'];
  const warmWall = ['#c98842', '#b97736', '#d49a58', '#a96c34'];
  const warmBack = ['#784c24', '#693f1f', '#87582c', '#5e391c'];
  const coolCeil = ['#e6f4ff', '#cce8ff', '#d8f0ff', '#eef8ff'];
  const coolWall = ['#79aed6', '#6799c4', '#86b8dc', '#5f8cb5'];
  const coolBack = ['#32506e', '#2a4661', '#3b5d7d', '#243c54'];
  const dimWall  = ['#3d4a62', '#4a3d52', '#34475a', '#4d4138'];

  let seed = 3109 + variant * 9157;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    const isGroundFloor = r >= rows - 2;
    const isMechanicalFloor = r === 7 || r === 14;

    // Horizontal structural floor spandrel beam + beveled metallic drip edge
    dctx.fillStyle = spandrelColors[variant % spandrelColors.length];
    dctx.fillRect(0, y0, w, 6);
    dctx.fillStyle = 'rgba(205, 224, 245, 0.16)';
    dctx.fillRect(0, y0 + 6, w, 2);

    if (isMechanicalFloor) {
      dctx.fillStyle = '#131922';
      dctx.fillRect(0, y0 + 8, w, cellH - 9);
      for (let ly = y0 + 11; ly < y0 + cellH - 4; ly += 4) {
        dctx.fillStyle = 'rgba(0,0,0,0.48)';
        dctx.fillRect(0, ly, w, 2);
      }
      continue;
    }

    // Organic floor occupancy (~42% naturally dark reflective glass, clusters of offices & apartments)
    const floorCluster = rand();
    const floorLitProb = isGroundFloor ? 0.90 : (floorCluster > 0.66 ? 0.56 : (floorCluster > 0.34 ? 0.34 : 0.12));
    const isOfficeFloor = !isGroundFloor && rand() > 0.52;

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + padX;
      const y = y0 + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 2;

      // Recessed dark architectural window frame shadow
      dctx.fillStyle = '#070b11';
      dctx.fillRect(x - 3, y - 3, ww + 6, wh + 6);

      // Glossy curtain-wall glass pane (metalness 0.88 = 224, roughness 0.08 = 20)
      const gGrad = dctx.createLinearGradient(x, y, x, y + wh);
      gGrad.addColorStop(0, glassTops[variant % glassTops.length]);
      gGrad.addColorStop(0.55, '#132234');
      gGrad.addColorStop(1, glassBots[variant % glassBots.length]);
      dctx.fillStyle = gGrad;
      dctx.fillRect(x, y, ww, wh);

      // Subtle diagonal sky reflection sheen on glass
      dctx.fillStyle = 'rgba(185, 220, 255, 0.08)';
      dctx.beginPath();
      dctx.moveTo(x, y);
      dctx.lineTo(x + ww * 0.68, y);
      dctx.lineTo(x + ww * 0.25, y + wh * 0.52);
      dctx.lineTo(x, y + wh * 0.52);
      dctx.closePath();
      dctx.fill();

      // PBR Glass maps: roughness 0.08 (20/255), metalness 0.88 (224/255)
      rctx.fillStyle = 'rgb(20,20,20)';
      rctx.fillRect(x, y, ww, wh);
      mctx.fillStyle = 'rgb(224,224,224)';
      mctx.fillRect(x, y, ww, wh);

      // Subtle recessed interior depth even on unlit windows (daytime architectural realism)
      const insetX = ww * 0.14;
      const insetY = wh * 0.16;
      dctx.fillStyle = 'rgba(5, 9, 16, 0.42)';
      dctx.fillRect(x + insetX, y + insetY, ww - insetX * 2, wh - insetY * 1.8);

      // Illuminated 3D Perspective Interior Rooms (Night & Ground-Floor Storefronts)
      if (rand() < floorLitProb) {
        const roomRoll = rand();
        const isDimRoom = !isGroundFloor && roomRoll < 0.18;
        const useCool = !isGroundFloor && !isDimRoom && (isOfficeFloor ? roomRoll < 0.82 : roomRoll < 0.22);
        const palIdx = Math.floor(rand() * 4);
        const cCol = isDimRoom ? dimWall[palIdx] : (useCool ? coolCeil[palIdx] : warmCeil[palIdx]);
        const wCol = isDimRoom ? dimWall[palIdx] : (useCool ? coolWall[palIdx] : warmWall[palIdx]);
        const bCol = isDimRoom ? '#1b2230' : (useCool ? coolBack[palIdx] : warmBack[palIdx]);
        const intensity = isGroundFloor ? 0.94 : (isDimRoom ? 0.28 : (0.50 + rand() * 0.46));

        nctx.save();
        nctx.beginPath();
        nctx.rect(x + 1, y + 1, ww - 2, wh - 2);
        nctx.clip();
        nctx.globalAlpha = intensity;

        // 1. Perspective Back Wall (recessed room depth)
        const bx = x + insetX;
        const by = y + insetY;
        const bw = ww - insetX * 2;
        const bh = wh - insetY * 1.85;
        const backGrad = nctx.createLinearGradient(bx, by, bx, by + bh);
        backGrad.addColorStop(0, wCol);
        backGrad.addColorStop(0.65, bCol);
        backGrad.addColorStop(1, '#121012');
        nctx.fillStyle = backGrad;
        nctx.fillRect(x + 1, y + 1, ww - 2, wh - 2);

        // 2. Perspective Left & Right Side Walls (gives unmistakable 3D room box depth!)
        nctx.fillStyle = wCol;
        nctx.globalAlpha = intensity * 0.65;
        nctx.beginPath();
        nctx.moveTo(x, y);
        nctx.lineTo(bx, by);
        nctx.lineTo(bx, by + bh);
        nctx.lineTo(x, y + wh);
        nctx.closePath();
        nctx.fill();

        nctx.globalAlpha = intensity * 0.52;
        nctx.beginPath();
        nctx.moveTo(x + ww, y);
        nctx.lineTo(bx + bw, by);
        nctx.lineTo(bx + bw, by + bh);
        nctx.lineTo(x + ww, y + wh);
        nctx.closePath();
        nctx.fill();

        // 3. Perspective Ceiling Plane with recessed office LED troffers or apartment pendant light
        nctx.globalAlpha = intensity * 0.96;
        nctx.fillStyle = cCol;
        nctx.beginPath();
        nctx.moveTo(x, y);
        nctx.lineTo(x + ww, y);
        nctx.lineTo(bx + bw, by);
        nctx.lineTo(bx, by);
        nctx.closePath();
        nctx.fill();

        if (!isDimRoom) {
          nctx.fillStyle = '#ffffff';
          nctx.globalAlpha = intensity * (useCool ? 0.85 : 0.72);
          if (useCool) {
            // Crisp dual linear office ceiling LED panels
            nctx.fillRect(x + ww * 0.22, y + 2, ww * 0.22, Math.max(2, insetY * 0.45));
            nctx.fillRect(x + ww * 0.56, y + 2, ww * 0.22, Math.max(2, insetY * 0.45));
          } else {
            // Soft warm pendant / cove light glow
            nctx.fillRect(x + ww * 0.34, y + 2, ww * 0.32, Math.max(2, insetY * 0.48));
          }
        }

        // 4. Perspective Floor Plane (darker bounce light)
        nctx.globalAlpha = intensity * 0.35;
        nctx.fillStyle = '#181412';
        nctx.beginPath();
        nctx.moveTo(x, y + wh);
        nctx.lineTo(bx, by + bh);
        nctx.lineTo(bx + bw, by + bh);
        nctx.lineTo(x + ww, y + wh);
        nctx.closePath();
        nctx.fill();

        // 5. Interior Furniture / Desk / Plant / Floor-Lamp Silhouettes along lower windowsill
        nctx.fillStyle = '#090b10';
        if (!isGroundFloor) {
          const furnStyle = rand();
          nctx.globalAlpha = 0.74;
          if (furnStyle < 0.36) {
            // Office desk + dual monitor silhouette + subtle screen glow
            const dy = y + wh * 0.68;
            nctx.fillRect(x + ww * 0.14, dy, ww * 0.72, wh * 0.32);
            nctx.fillRect(x + ww * 0.28, dy - wh * 0.14, ww * 0.18, wh * 0.14);
            nctx.fillRect(x + ww * 0.52, dy - wh * 0.13, ww * 0.16, wh * 0.13);
            if (useCool) {
              nctx.fillStyle = '#7cd8ff';
              nctx.globalAlpha = 0.42;
              nctx.fillRect(x + ww * 0.30, dy - wh * 0.12, ww * 0.14, wh * 0.08);
            }
          } else if (furnStyle < 0.68) {
            // Apartment sofa / table + tall potted plant silhouette on one side
            nctx.fillRect(x + ww * 0.24, y + wh * 0.74, ww * 0.48, wh * 0.26);
            nctx.fillRect(x + ww * 0.76, y + wh * 0.58, ww * 0.11, wh * 0.42);
            nctx.beginPath();
            nctx.arc(x + ww * 0.81, y + wh * 0.56, ww * 0.08, 0, Math.PI * 2);
            nctx.fill();
          } else {
            // Shelving / partition silhouette
            nctx.fillRect(x + ww * 0.08, y + wh * 0.44, ww * 0.16, wh * 0.56);
            nctx.fillRect(x + ww * 0.66, y + wh * 0.76, ww * 0.24, wh * 0.24);
          }

          // 6. Venetian Blinds (fine horizontal slats) OR Draped Sheer Side Curtains
          const shadeRoll = rand();
          if (shadeRoll < 0.44) {
            const blindH = wh * (0.18 + rand() * 0.38);
            nctx.fillStyle = '#07090d';
            nctx.globalAlpha = 0.52;
            nctx.fillRect(x + 1, y + 1, ww - 2, blindH);
            nctx.globalAlpha = 0.76;
            for (let sy = y + 3; sy < y + blindH; sy += 3.5) {
              nctx.fillRect(x + 1, sy, ww - 2, 1.5);
            }
          } else if (shadeRoll < 0.72) {
            // Draped apartment curtains framing left/right window edges
            const cw = ww * (0.13 + rand() * 0.10);
            nctx.fillStyle = '#0a0b10';
            nctx.globalAlpha = 0.62;
            nctx.fillRect(x + 1, y + 1, cw, wh - 2);
            nctx.fillRect(x + ww - cw - 1, y + 1, cw, wh - 2);
          }
        } else {
          // Ground-floor café / luxury boutique storefront display interior
          nctx.globalAlpha = 0.58;
          nctx.fillRect(x + ww * 0.12, y + wh * 0.76, ww * 0.76, wh * 0.24);
          nctx.fillStyle = '#ffe5b0';
          nctx.globalAlpha = 0.82;
          nctx.fillRect(x + ww * 0.20, y + wh * 0.14, ww * 0.60, 3);
        }

        // Crisp center & secondary architectural window mullions over lit room
        nctx.fillStyle = '#000000';
        nctx.globalAlpha = 0.90;
        nctx.fillRect(x + ww * 0.5 - 1.6, y, 3.2, wh);
        nctx.fillRect(x, y + wh * 0.64, ww, 1.8);
        nctx.restore();
      }

      // Crisp metallic vertical & transom mullion bars on day/rough/metal maps
      dctx.fillStyle = frameColors[variant % frameColors.length];
      dctx.fillRect(x + ww * 0.5 - 1.6, y, 3.2, wh);
      dctx.fillRect(x, y + wh * 0.64, ww, 1.8);
      rctx.fillStyle = 'rgb(186,186,186)';
      rctx.fillRect(x + ww * 0.5 - 1.6, y, 3.2, wh);
      rctx.fillRect(x, y + wh * 0.64, ww, 1.8);
      mctx.fillStyle = 'rgb(88,88,88)';
      mctx.fillRect(x + ww * 0.5 - 1.6, y, 3.2, wh);
      mctx.fillRect(x, y + wh * 0.64, ww, 1.8);
    }
  }

  const wrapSetup = (tex, isSRGB = false) => {
    if (isSRGB) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = maxAniso;
    return tex;
  };

  return {
    dayTex: wrapSetup(new THREE.CanvasTexture(dayCanvas), true),
    nightTex: wrapSetup(new THREE.CanvasTexture(nightCanvas), true),
    roughTex: wrapSetup(new THREE.CanvasTexture(roughCanvas), false),
    metalTex: wrapSetup(new THREE.CanvasTexture(metalCanvas), false),
    cols,
    rows,
  };
}

// 2. High-Res Procedural Palm Bark Textures (albedoMap + normalMap + roughnessMap)
function createPalmBarkTextures(maxAniso = 16) {
  const w = 256;
  const h = 512;
  const aCan = document.createElement('canvas');
  aCan.width = w; aCan.height = h;
  const actx = aCan.getContext('2d');

  const rCan = document.createElement('canvas');
  rCan.width = w; rCan.height = h;
  const rctx = rCan.getContext('2d');

  const nCan = document.createElement('canvas');
  nCan.width = w; nCan.height = h;
  const nctx = nCan.getContext('2d');

  const hField = new Float32Array(w * h);
  const aimg = actx.createImageData(w, h);
  const rimg = rctx.createImageData(w, h);

  const rings = 22;
  const ringH = h / rings;
  for (let y = 0; y < h; y++) {
    const ringPhase = (y % ringH) / ringH;
    // Overlapping diamond leaf-scar ring profile
    const ridge = Math.pow(Math.sin(ringPhase * Math.PI), 0.7) * 0.65 + (ringPhase < 0.14 ? -0.45 : 0.1);
    for (let x = 0; x < w; x++) {
      const fiber = Math.sin(x * 0.35 + y * 0.08) * 0.18 + Math.sin(x * 0.9 - y * 0.04) * 0.1;
      const hv = ridge + fiber;
      hField[y * w + x] = hv;

      const shade = Math.max(0, Math.min(1, 0.55 + hv * 0.35));
      const idx = (y * w + x) * 4;
      aimg.data[idx] = Math.round(72 + shade * 46);
      aimg.data[idx + 1] = Math.round(58 + shade * 38);
      aimg.data[idx + 2] = Math.round(44 + shade * 28);
      aimg.data[idx + 3] = 255;

      const rough = Math.round(190 + (1 - shade) * 58);
      rimg.data[idx] = rough;
      rimg.data[idx + 1] = rough;
      rimg.data[idx + 2] = rough;
      rimg.data[idx + 3] = 255;
    }
  }
  actx.putImageData(aimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  // Sobel normal map from heightfield
  const nimg = nctx.createImageData(w, h);
  const strength = 2.4;
  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const dx = (hField[y * w + xp] - hField[y * w + xm]) * strength;
      const dy = (hField[yp * w + x] - hField[ym * w + x]) * strength;
      const inv = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      const idx = (y * w + x) * 4;
      nimg.data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      nimg.data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      nimg.data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      nimg.data[idx + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);

  const albedo = new THREE.CanvasTexture(aCan);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.anisotropy = maxAniso;

  const normal = new THREE.CanvasTexture(nCan);
  normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
  normal.anisotropy = maxAniso;

  const roughness = new THREE.CanvasTexture(rCan);
  roughness.wrapS = roughness.wrapT = THREE.RepeatWrapping;
  roughness.anisotropy = maxAniso;

  return { albedo, normal, roughness };
}

// 3. High-Res Procedural Feathered Palm Frond Alpha-Cutout Texture (256x512)
function createPalmFrondTexture(maxAniso = 16) {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);

  // Central woody rachis / midrib stem tapering from base (y=h) to tip (y=0)
  const stemGrad = ctx.createLinearGradient(0, h, 0, 0);
  stemGrad.addColorStop(0, '#6c7c3a');
  stemGrad.addColorStop(0.5, '#4c843c');
  stemGrad.addColorStop(1, '#3b7430');
  ctx.strokeStyle = stemGrad;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h - 4);
  ctx.lineTo(w * 0.5, 16);
  ctx.stroke();

  // 28 pairs of high-contrast arched feathered palm leaflets radiating along the rachis
  const pairs = 28;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1); // 0 = base, 1 = tip
    const y = h - 28 - t * (h - 46);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const len = 18 + env * 108;
    const sweepUp = 26 + (1 - t) * 28;
    const leafletW = 4.4 + env * 4.7;

    for (const side of [-1, 1]) {
      const tipX = w * 0.5 + side * len;
      const tipY = y - sweepUp;
      const ctrlX = w * 0.5 + side * (len * 0.56);
      const ctrlY = y - sweepUp * 0.72;

      // Rich emerald-to-sunlit-chartreuse depth contrast per leaflet
      const gShift = ((i * 19 + (side > 0 ? 7 : 0)) % 28) - 14;
      const rCol = Math.max(12, Math.min(98, 30 + Math.round(t * 22) + gShift * 0.35));
      const gCol = Math.max(54, Math.min(182, 108 + Math.round(env * 38) + gShift));
      const bCol = Math.max(14, Math.min(68, 32 + Math.round(t * 10)));

      const lfGrad = ctx.createLinearGradient(w * 0.5, y, tipX, tipY);
      lfGrad.addColorStop(0, `rgb(${Math.round(rCol * 0.58)},${Math.round(gCol * 0.65)},${Math.round(bCol * 0.62)})`);
      lfGrad.addColorStop(0.55, `rgb(${Math.round(rCol)},${Math.round(gCol)},${Math.round(bCol)})`);
      lfGrad.addColorStop(1, `rgb(${Math.round(Math.min(255, rCol * 1.38))},${Math.round(Math.min(255, gCol * 1.24))},${Math.round(bCol * 0.92)})`);

      ctx.fillStyle = lfGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y + leafletW * 0.45);
      ctx.quadraticCurveTo(ctrlX, ctrlY + leafletW * 0.42, tipX, tipY);
      ctx.quadraticCurveTo(ctrlX, ctrlY - leafletW * 0.55, w * 0.5, y - leafletW * 0.45);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Crisp sunlit midrib center highlight
  ctx.strokeStyle = 'rgba(182, 224, 118, 0.42)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h - 10);
  ctx.lineTo(w * 0.5, 22);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

// Curved multi-segment ringed palm trunk BufferGeometry (base at y=0, crown at y=9.4)
function createCurvedPalmTrunkGeo() {
  const segsY = 10;
  const segsR = 7;
  const height = 9.4;
  const pos = [];
  const norm = [];
  const uv = [];
  const idx = [];

  for (let iy = 0; iy <= segsY; iy++) {
    const t = iy / segsY;
    const y = t * height;
    // Graceful coastal lean S-curve
    const curveX = Math.sin(t * Math.PI * 0.82) * 0.85 + t * 0.35;
    const curveZ = Math.sin(t * Math.PI * 0.6) * 0.25;
    // Subtle ring flare + organic taper from flared root base to crownshaft
    const ringBump = 1.0 + Math.sin(t * Math.PI * 18) * 0.045;
    const radius = (0.36 * Math.pow(1 - t, 1.3) + 0.14 + (t < 0.12 ? (0.12 - t) * 0.9 : 0)) * ringBump;

    for (let ir = 0; ir <= segsR; ir++) {
      const a = (ir / segsR) * Math.PI * 2;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      pos.push(curveX + cx * radius, y, curveZ + cz * radius);
      norm.push(cx, 0.12, cz);
      uv.push(ir / segsR, t * 2.2);
    }
  }

  const stride = segsR + 1;
  for (let iy = 0; iy < segsY; iy++) {
    for (let ir = 0; ir < segsR; ir++) {
      const a = iy * stride + ir;
      const b = a + stride;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, crownOffset: new THREE.Vector3(Math.sin(Math.PI * 0.82) * 0.85 + 0.35, height - 0.15, Math.sin(Math.PI * 0.6) * 0.25) };
}

// Arched multi-segment feathered palm frond geometry (origin at stem attachment, arching outward +Z & drooping)
function createArchedFrondGeo() {
  const segsZ = 7;
  const length = 4.2;
  const halfW = 1.15;
  const pos = [];
  const uv = [];
  const idx = [];

  for (let iz = 0; iz <= segsZ; iz++) {
    const t = iz / segsZ;
    const z = t * length;
    // Graceful parabolic arch rising then drooping at tip
    const archY = Math.sin(t * Math.PI * 0.72) * 0.85 - t * t * 1.45;
    const v = 1.0 - t; // base at v=0 (bottom of canvas), tip at v=1 -> flip so tip is top (v=1)
    // 3 vertices across width (left edge, center midrib raised, right edge) for realistic 3D V-fold!
    const wHere = halfW * (0.65 + 0.35 * Math.sin(t * Math.PI));
    pos.push(-wHere, archY - 0.16, z);
    uv.push(0.0, 1.0 - v);

    pos.push(0.0, archY + 0.08, z);
    uv.push(0.5, 1.0 - v);

    pos.push(wHere, archY - 0.16, z);
    uv.push(1.0, 1.0 - v);
  }

  for (let iz = 0; iz < segsZ; iz++) {
    const b = iz * 3;
    const n = b + 3;
    idx.push(b, n, b + 1, b + 1, n, n + 1);
    idx.push(b + 1, n + 1, b + 2, b + 2, n + 1, n + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// Soft circular particle texture (snowflakes / embers / ash plumes)
function createSoftDiscTexture(innerCol = 'rgba(255,255,255,1)', outerCol = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, innerCol);
  g.addColorStop(0.5, innerCol.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, outerCol);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

// 4. Sky Dome GLSL Shader:
// - NIGHT (Default): Zero-Light-Pollution obsidian navy-black starry sky, sharp stars, Milky Way, glowing moon (NO green aurora!)
// - RAIN: Dark stormy clouds + distant lightning flashes
// - SNOW: Crisp icy starry sky + subtle realistic Aurora Borealis
// - VOLCANO: Fiery crimson-ash volcanic sky dome with glowing magma horizon & swirling ash clouds
// - AUTO 24H: Smooth Sunrise -> Day -> Sunset -> Starry Night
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
  uniform float uAuroraStrength;
  uniform float uRainFactor;
  uniform float uSnowFactor;
  uniform float uVolcanoFactor;
  uniform float uLightning;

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
    float twinkle = 0.68 + 0.32 * sin(t * (2.0 + mag * 5.2) + rnd * 94.2);

    float temp = fract(rnd * 71.37);
    vec3 col = temp < 0.35
      ? mix(vec3(0.68, 0.84, 1.0), vec3(0.95, 0.98, 1.0), temp / 0.35)
      : (temp < 0.78
        ? mix(vec3(0.95, 0.98, 1.0), vec3(1.0, 0.94, 0.80), (temp - 0.35) / 0.43)
        : mix(vec3(1.0, 0.92, 0.75), vec3(1.0, 0.76, 0.52), (temp - 0.78) / 0.22));

    float intensity = (core * 0.78 + pinpoint * 1.5) * (0.45 + 1.6 * pow(mag, 1.5)) * twinkle;
    return col * intensity;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, -0.2, 1.0);
    float horizonMix = pow(1.0 - max(elev, 0.0), 3.2);

    // Day sky
    vec3 dayZenith = vec3(0.07, 0.32, 0.78);
    vec3 dayHorizon = vec3(0.54, 0.80, 0.98);
    vec3 dayCol = mix(dayZenith, dayHorizon, horizonMix);

    // Sunset / Dawn sky
    vec3 sunZenith = vec3(0.09, 0.12, 0.30);
    vec3 sunMid = vec3(0.56, 0.26, 0.34);
    vec3 sunHorizon = vec3(1.05, 0.46, 0.16);
    vec3 sunsetCol = mix(sunZenith, sunMid, pow(1.0 - max(elev, 0.0), 1.6));
    sunsetCol = mix(sunsetCol, sunHorizon, pow(1.0 - max(elev, 0.0), 4.6));

    // Zero-Light-Pollution Deep Obsidian-Navy Starry Night Sky (strictly localized low street-level city glow)
    vec3 nightZenith = vec3(0.0010, 0.0020, 0.0095);
    vec3 nightHorizon = vec3(0.0038, 0.0082, 0.0235);
    vec3 nightCol = mix(nightZenith, nightHorizon, pow(1.0 - max(elev, 0.0), 4.8));
    // Strictly localized warm street-level glow hugging the low downtown horizon (-X side only, zero upper-sky washout)
    float citySide = smoothstep(0.10, -0.68, dir.x);
    float lowStreetGlow = exp(-max(elev, 0.0) * 32.0) * smoothstep(-0.02, 0.015, elev) * citySide;
    nightCol += vec3(0.036, 0.020, 0.009) * lowStreetGlow * (1.0 - uVolcanoFactor) * (1.0 - uRainFactor * 0.6);

    // Rainstorm moody dark slate sky
    vec3 rainCol = mix(vec3(0.009, 0.014, 0.024), vec3(0.028, 0.038, 0.056), pow(1.0 - max(elev, 0.0), 2.5));

    // Snow arctic icy deep-blue night sky
    vec3 snowCol = mix(vec3(0.005, 0.012, 0.028), vec3(0.038, 0.068, 0.105), pow(1.0 - max(elev, 0.0), 3.0));

    // Volcano fiery crimson-ash sky dome
    vec3 volcZenith = vec3(0.032, 0.009, 0.010);
    vec3 volcMid = vec3(0.24, 0.042, 0.024);
    vec3 volcHoriz = vec3(1.18, 0.26, 0.045);
    vec3 volcanoCol = mix(volcZenith, volcMid, pow(1.0 - max(elev, 0.0), 1.8));
    volcanoCol = mix(volcanoCol, volcHoriz, pow(1.0 - max(elev, 0.0), 4.2));

    vec3 sky = dayCol * uDayFactor + sunsetCol * uSunsetFactor + nightCol * uNightFactor;
    sky = mix(sky, rainCol, uRainFactor);
    sky = mix(sky, snowCol, uSnowFactor);
    sky = mix(sky, volcanoCol, uVolcanoFactor);

    // Sun & volumetric rays (Day / Sunset)
    float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunVis = clamp(uDayFactor + uSunsetFactor * 1.1, 0.0, 1.0) * smoothstep(-0.06, 0.08, uSunDir.y) * (1.0 - uVolcanoFactor) * (1.0 - uRainFactor);
    if (sunVis > 0.01) {
      vec3 sunTint = mix(vec3(1.0, 0.96, 0.88), vec3(1.18, 0.56, 0.22), uSunsetFactor);
      sky += sunTint * pow(sunAmt, 10.0) * 0.42 * sunVis;
      sky += sunTint * pow(sunAmt, 80.0) * 1.2 * sunVis;
      sky += sunTint * smoothstep(0.9985, 0.9994, sunAmt) * 5.2 * sunVis;
    }

    // Storm clouds in RAIN & fiery ash clouds in VOLCANO
    if (elev > 0.01 && (uRainFactor > 0.05 || uVolcanoFactor > 0.05 || (uDayFactor + uSunsetFactor) > 0.08)) {
      vec2 cloudUV = dir.xz / (elev + 0.18) * 0.65 + vec2(uTime * 0.012, uTime * 0.006);
      float c = fbm(cloudUV * 2.3);
      if ((uDayFactor + uSunsetFactor) > 0.08 && uRainFactor < 0.5 && uVolcanoFactor < 0.5) {
        float cloudMask = smoothstep(0.54, 0.84, c) * smoothstep(0.02, 0.22, elev);
        vec3 cloudCol = mix(vec3(0.96, 0.98, 1.0), vec3(1.08, 0.64, 0.36), uSunsetFactor);
        sky = mix(sky, cloudCol, cloudMask * 0.36 * (uDayFactor + uSunsetFactor));
      }
      if (uRainFactor > 0.05) {
        float stormMask = smoothstep(0.32, 0.78, c) * smoothstep(0.01, 0.18, elev);
        vec3 stormCol = vec3(0.045, 0.058, 0.082) + vec3(0.55, 0.70, 1.0) * uLightning * 0.85;
        sky = mix(sky, stormCol, stormMask * 0.72 * uRainFactor);
      }
      if (uVolcanoFactor > 0.05) {
        float ashMask = smoothstep(0.30, 0.80, c) * smoothstep(0.01, 0.20, elev);
        float underGlow = pow(1.0 - max(elev, 0.0), 2.2) * (0.65 + 0.35 * sin(uTime * 1.4 + dir.x * 4.0));
        vec3 ashCol = mix(vec3(0.05, 0.02, 0.018), vec3(0.95, 0.26, 0.04), underGlow * 0.75);
        sky = mix(sky, ashCol, ashMask * 0.78 * uVolcanoFactor);
      }
    }

    // Crystal-Clear Zero-Light-Pollution Milky Way + Multi-Magnitude Stars + Cratered Moon (NIGHT & SNOW)
    float starVis = uNightFactor * (1.0 - uVolcanoFactor) * (1.0 - uRainFactor * 0.84);
    if (starVis > 0.02 && elev > -0.02) {
      float horizonFade = smoothstep(-0.01, 0.09, elev);

      // 1. Realistic Arching Milky Way Galaxy Band sweeping across ocean & skyline (crisp core + cosmic clouds + Great Rift)
      vec3 mwNormal = normalize(vec3(0.49, 0.76, 0.43));
      vec3 mwU = normalize(cross(vec3(0.0, 1.0, 0.0), mwNormal));
      vec3 mwV = cross(mwNormal, mwU);
      float bandCoord = dot(dir, mwNormal);
      float bandWide = exp(-bandCoord * bandCoord * 30.0);
      float bandCore = exp(-bandCoord * bandCoord * 105.0);
      vec2 mwPlane = vec2(dot(dir, mwU), dot(dir, mwV));
      float mwAngle = atan(mwPlane.y, mwPlane.x);

      // Luminous Galactic Core positioned gracefully over the coastal ocean/bridge arch
      vec3 coreDir = normalize(vec3(0.20, 0.25, -0.94));
      float coreBulge = pow(max(dot(dir, coreDir), 0.0), 7.5);

      float mwCloud1 = fbm(vec2(mwAngle * 3.8, bandCoord * 11.5));
      float mwCloud2 = fbm(vec2(mwAngle * 9.2 + 1.9, bandCoord * 22.0 - mwCloud1 * 1.1));
      float fineDust = fbm(vec2(mwAngle * 18.0 - 2.3, bandCoord * 34.0));
      // Branching dark Great Rift dust lane bisecting the luminous galactic band
      float riftWave = sin(mwAngle * 4.5 + mwCloud1 * 3.0) * 0.024;
      float riftLine = exp(-pow((bandCoord - riftWave) * 26.0, 2.0));
      float dustRift = smoothstep(0.28, 0.68, fbm(vec2(mwAngle * 6.0 + 3.1, bandCoord * 19.0))) * (0.45 + 0.55 * riftLine);

      float cosmicDensity = (bandWide * smoothstep(0.26, 0.86, mwCloud1) * 0.65 + bandCore * smoothstep(0.22, 0.88, mwCloud2) * 0.85) * (1.0 + coreBulge * 1.15);
      float mwAlpha = cosmicDensity * (1.0 - dustRift * 0.86) * (0.65 + 0.35 * fineDust);

      vec3 outerArmCol = vec3(0.032, 0.058, 0.135);
      vec3 starCloudCol = vec3(0.110, 0.138, 0.215);
      vec3 galacticCoreCol = vec3(0.280, 0.225, 0.155);
      vec3 mwCol = mix(outerArmCol, starCloudCol, smoothstep(0.28, 0.78, mwCloud2));
      mwCol = mix(mwCol, galacticCoreCol, clamp(coreBulge * 0.90 + bandCore * 0.28, 0.0, 1.0));
      sky += mwCol * mwAlpha * 0.78 * starVis * horizonFade * (1.0 - uSnowFactor * 0.42);

      // 2. Thousands of Ultra-Sharp Pinpoint Multi-Magnitude Stars (blue-white, white, warm gold)
      float mwStarBoost = (bandWide * 0.030 + bandCore * 0.038) * (1.0 - dustRift * 0.72);
      vec3 stars = vec3(0.0);
      stars += starLayer(dir, 125.0, 0.950 - mwStarBoost * 0.5, 1.32, uTime) * 2.55;
      stars += starLayer(dir, 245.0, 0.940 - mwStarBoost * 0.85, 1.08, uTime) * 1.75;
      stars += starLayer(dir, 430.0, 0.928 - mwStarBoost * 1.25, 0.92, uTime) * 1.20;
      stars += starLayer(dir, 680.0, 0.918 - mwStarBoost * 1.65, 0.78, uTime) * 0.78;
      sky += stars * starVis * horizonFade;

      // 3. Crisp Subtly Cratered Moon Disc + Delicate Optical Lunar Halation Halo
      vec3 mDir = normalize(uMoonDir);
      float moonAmt = max(dot(dir, mDir), 0.0);
      // Soft atmospheric lunar optical glare/halation (strictly tight around moon so deep night stays obsidian)
      sky += vec3(0.18, 0.28, 0.52) * pow(moonAmt, 52.0) * 0.16 * starVis;
      sky += vec3(0.72, 0.84, 1.00) * pow(moonAmt, 360.0) * 0.36 * starVis;

      float moonCosEdge = 0.99902;
      if (moonAmt > 0.9985) {
        vec3 mU = normalize(cross(vec3(0.0, 1.0, 0.0), mDir));
        vec3 mV = cross(mDir, mU);
        float mAngRadius = acos(moonCosEdge);
        vec2 mDisk = vec2(dot(dir, mU), dot(dir, mV)) / max(0.0001, mAngRadius);
        float mR = length(mDisk);
        float discMask = smoothstep(1.03, 0.95, mR);
        if (discMask > 0.001) {
          float limb = sqrt(max(0.0, 1.0 - min(mR * mR, 0.99)));
          // Subtle lunar maria & fine crater texture
          float maria = fbm(mDisk * 2.5 + vec2(1.7, -0.9));
          float microCrater = fbm(mDisk * 8.0 + vec2(-3.2, 2.1));
          float craterMask = smoothstep(0.42, 0.72, maria) * 0.30 + smoothstep(0.52, 0.80, microCrater) * 0.14;
          float phaseShade = smoothstep(-0.82, 0.52, mDisk.x * 0.78 + mDisk.y * 0.24);
          vec3 moonBase = mix(vec3(0.68, 0.73, 0.82), vec3(1.0, 1.0, 1.0), 1.0 - craterMask);
          vec3 moonCol = moonBase * (0.52 + 0.48 * limb) * (0.62 + 0.38 * phaseShade) * 2.35;
          sky = mix(sky, moonCol, discMask * clamp(starVis * 1.15, 0.0, 1.0));
        }
      }

      // 4. Subtle Realistic Aurora Borealis ONLY when uAuroraStrength > 0 (SNOW mode! OFF in default NIGHT!)
      if (uAuroraStrength > 0.01) {
        float auroraMask = smoothstep(0.08, 0.24, elev) * smoothstep(0.84, 0.34, elev);
        if (auroraMask > 0.001) {
          vec2 aUV = dir.xz / (elev + 0.26);
          float wave1 = sin(aUV.x * 2.2 + uTime * 0.24 + sin(aUV.y * 1.6 - uTime * 0.15));
          float curtain1 = exp(-abs(aUV.y * 0.92 + wave1 * 0.42 + 0.26) * 5.6);
          float rays1 = 0.42 + 0.58 * pow(fbm(vec2(aUV.x * 6.0 + uTime * 0.18, elev * 2.2 - uTime * 0.12)), 1.3);

          float wave2 = cos(aUV.x * 1.8 - uTime * 0.19 + sin(aUV.y * 2.1 + uTime * 0.12));
          float curtain2 = exp(-abs(aUV.y * 0.88 - wave2 * 0.50 - 0.36) * 5.0);
          float rays2 = 0.40 + 0.60 * pow(fbm(vec2(aUV.x * 4.8 - uTime * 0.16, elev * 2.6 + uTime * 0.1)), 1.3);

          float verticalFade = smoothstep(0.08, 0.20, elev) * pow(1.0 - clamp((elev - 0.16) * 1.4, 0.0, 1.0), 1.6);
          float intensity = (curtain1 * rays1 * 0.82 + curtain2 * rays2 * 0.58) * verticalFade;

          vec3 auroraLow = vec3(0.05, 0.92, 0.58);
          vec3 auroraMid = vec3(0.08, 0.72, 0.96);
          vec3 auroraHigh = vec3(0.36, 0.20, 0.82);
          vec3 auroraCol = mix(auroraLow, auroraMid, smoothstep(0.16, 0.44, elev));
          auroraCol = mix(auroraCol, auroraHigh, smoothstep(0.44, 0.68, elev));
          sky += auroraCol * intensity * 0.68 * uAuroraStrength;
        }
      }
    }

    // Distant lightning sky flash in RAIN mode
    if (uLightning > 0.01) {
      float flashArc = smoothstep(0.0, 0.45, elev) * (0.45 + 0.55 * max(0.0, dot(dir.xz, normalize(vec2(0.7, -0.6)))));
      sky += vec3(0.55, 0.72, 1.05) * uLightning * flashArc * 1.35;
    }

    // Clean below-horizon blend
    if (dir.y < 0.0) {
      vec3 belowCol = mix(nightZenith * 0.8, dayHorizon * 0.22, uDayFactor);
      belowCol = mix(belowCol, vec3(0.18, 0.03, 0.01), uVolcanoFactor);
      sky = mix(sky, belowCol, clamp(-dir.y * 4.5, 0.0, 1.0));
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

// 5. Animated Normal-Wave Coastal Ocean / Molten Magma Lava Ocean GLSL Shader
const OCEAN_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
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
  uniform vec3 uMoonDir;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSkyZenith;
  uniform vec3 uSunColor;
  uniform float uDayFactor;
  uniform float uSunsetFactor;
  uniform float uNightFactor;
  uniform float uSnowFactor;
  uniform float uRainFactor;
  uniform float uVolcanoFactor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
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

  float fbmLava(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p = rot * p * 2.04;
      a *= 0.5;
    }
    return v;
  }

  float sdBox2D(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  float computeShoreDistance(vec2 p) {
    float dCity = sdBox2D(p - vec2(-235.0, 175.0), vec2(255.0, 405.0));
    vec2 ps = (p - vec2(220.0, 375.0)) / vec2(430.0, 225.0);
    float dSouth = (length(ps) - 1.0) * 265.0;
    vec2 pe = (p - vec2(530.0, 115.0)) / vec2(150.0, 305.0);
    float dEast = (length(pe) - 1.0) * 190.0;
    return min(dCity, min(dSouth, dEast));
  }

  float computeCaustics(vec2 p, float t) {
    vec2 uv1 = p * 0.24 + vec2(t * 0.28, -t * 0.21);
    vec2 uv2 = p * 0.37 + vec2(-t * 0.24, t * 0.31);
    float c1 = abs(sin(uv1.x + sin(uv1.y * 1.4 + t * 0.7)) * cos(uv1.y + cos(uv1.x * 1.3 - t * 0.6)));
    float c2 = abs(sin(uv2.x * 1.2 - cos(uv2.y + t * 0.8)) * cos(uv2.y * 1.1 + sin(uv2.x - t * 0.5)));
    return clamp(pow(1.0 - min(c1, c2), 4.5), 0.0, 1.0);
  }

  vec3 computeWaveNormal(vec2 p, float t, float detailFade) {
    float dx = 0.0;
    float dz = 0.0;
    float stormBoost = 1.0 + uRainFactor * 0.55;

    float ph1 = p.x * 0.075 + p.y * 0.048 + t * 1.35;
    dx += cos(ph1) * 0.075 * 0.38 * stormBoost;
    dz += cos(ph1) * 0.048 * 0.38 * stormBoost;

    float ph2 = p.x * -0.13 + p.y * 0.11 + t * 1.85;
    dx += cos(ph2) * -0.13 * 0.26 * stormBoost;
    dz += cos(ph2) * 0.11 * 0.26 * stormBoost;

    float ph3 = p.x * 0.27 + p.y * -0.21 + t * 2.45;
    dx += cos(ph3) * 0.27 * 0.15;
    dz += cos(ph3) * -0.21 * 0.15;

    float ph4 = p.x * 0.56 + p.y * 0.44 - t * 3.15;
    dx += cos(ph4) * 0.56 * 0.085 * (0.4 + 0.6 * detailFade);
    dz += cos(ph4) * 0.44 * 0.085 * (0.4 + 0.6 * detailFade);

    float ph5 = p.x * -1.05 + p.y * 0.82 + t * 3.95;
    dx += cos(ph5) * -1.05 * 0.052 * (0.35 + 0.65 * detailFade);
    dz += cos(ph5) * 0.82 * 0.052 * (0.35 + 0.65 * detailFade);

    float ph6 = p.x * 1.95 - p.y * 1.65 - t * 4.7;
    dx += cos(ph6) * 1.95 * 0.026 * (0.3 + 0.7 * detailFade);
    dz += cos(ph6) * -1.65 * 0.026 * (0.3 + 0.7 * detailFade);

    return normalize(vec3(-dx, 1.0, -dz));
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);

    // VOLCANO MODE: Full Animated Molten Lava Ocean with Pulsing Orange-Red Cracks!
    if (uVolcanoFactor > 0.5) {
      vec2 p = vWorldPos.xz * 0.022;
      vec2 flow = vec2(uTime * 0.055, -uTime * 0.038);
      float warp = fbmLava(p * 1.35 + flow);
      float n1 = fbmLava(p * 2.1 + vec2(warp * 1.6, -warp * 1.2) - flow * 0.7);
      float n2 = fbmLava(p * 4.2 - vec2(n1 * 1.4, warp * 1.3) + flow * 1.1);

      // Sharp molten magma cracks separating dark cooling basaltic crust plates
      float crackField = abs(n1 - 0.5) * 2.0;
      float crack1 = smoothstep(0.24, 0.015, crackField);
      float crack2 = smoothstep(0.18, 0.02, abs(n2 - 0.5) * 2.0) * 0.8;
      float pulse = 0.78 + 0.28 * sin(uTime * 2.8 + n1 * 9.0 + vWorldPos.x * 0.015);
      float heat = clamp((crack1 + crack2) * pulse, 0.0, 1.4);

      vec3 basaltCrust = vec3(0.055, 0.024, 0.022);
      vec3 deepMagma = vec3(0.95, 0.14, 0.015);
      vec3 brightLava = vec3(2.45, 0.86, 0.12);
      vec3 whiteHot = vec3(3.4, 2.2, 0.65);

      vec3 lavaCol = mix(basaltCrust, deepMagma, smoothstep(0.05, 0.42, heat));
      lavaCol = mix(lavaCol, brightLava, smoothstep(0.42, 0.88, heat));
      lavaCol = mix(lavaCol, whiteHot, smoothstep(0.92, 1.35, heat));

      // Fiery volcanic horizon fog
      float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
      lavaCol = mix(lavaCol, uFogColor, clamp(fogFactor, 0.0, 1.0));
      gl_FragColor = vec4(lavaCol, 1.0);
      return;
    }

    float detailFade = 1.0 - smoothstep(240.0, 1400.0, dist);
    vec3 N = computeWaveNormal(vWorldPos.xz, uTime, detailFade);

    float NdotV = max(dot(N, V), 0.001);
    float fresnel = 0.03 + 0.97 * pow(1.0 - NdotV, 4.6);

    float shoreDist = max(computeShoreDistance(vWorldPos.xz), 0.0);
    float shallow = exp(-shoreDist / 58.0);
    float veryShallow = exp(-shoreDist / 20.0);

    vec3 deepDay = vec3(0.006, 0.078, 0.255);
    vec3 midDay = vec3(0.012, 0.30, 0.55);
    vec3 turqDay = vec3(0.055, 0.70, 0.74);
    vec3 sandTint = vec3(0.76, 0.69, 0.50);

    vec3 waterDay = mix(deepDay, midDay, smoothstep(0.0, 0.55, shallow));
    waterDay = mix(waterDay, turqDay, smoothstep(0.28, 0.92, shallow));
    waterDay = mix(waterDay, sandTint * vec3(0.62, 0.95, 0.92), veryShallow * 0.44);

    float sunDayVis = clamp(uDayFactor + uSunsetFactor * 0.55, 0.0, 1.0);
    if (shallow > 0.04 && sunDayVis > 0.05) {
      float caust = computeCaustics(vWorldPos.xz, uTime);
      vec3 caustCol = mix(vec3(0.45, 1.0, 0.96), vec3(1.0, 0.78, 0.45), uSunsetFactor);
      waterDay += caustCol * caust * shallow * 0.44 * sunDayVis * (1.0 - smoothstep(140.0, 620.0, dist));
    }

    float waveLap = sin(shoreDist * 0.55 - uTime * 2.4 + sin(vWorldPos.z * 0.06) * 2.5);
    float foam = smoothstep(9.5, 0.5, shoreDist) * smoothstep(0.15, 0.85, waveLap * 0.5 + 0.5);
    waterDay = mix(waterDay, vec3(0.90, 0.96, 0.98), foam * 0.55 * (0.35 + 0.65 * sunDayVis));

    vec3 deepNight = vec3(0.002, 0.007, 0.022);
    vec3 shallowNight = vec3(0.005, 0.022, 0.046);
    vec3 waterNight = mix(deepNight, shallowNight, shallow * 0.75);

    vec3 waterBody = waterDay * uDayFactor
      + mix(waterDay * vec3(0.62, 0.52, 0.66), vec3(0.05, 0.08, 0.16), 0.38) * uSunsetFactor
      + waterNight * uNightFactor;

    vec3 R = reflect(-V, N);
    vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(pow(max(R.y, 0.0), 0.55), 0.0, 1.0));

    // Subtle Aurora reflection on ocean ONLY in SNOW mode (clean moonlit obsidian ocean in default NIGHT!)
    if (uSnowFactor > 0.05) {
      float auroraWave = 0.5 + 0.5 * sin(vWorldPos.x * 0.011 + uTime * 0.42 + N.x * 9.0);
      vec3 auroraRefl = mix(vec3(0.04, 0.62, 0.46), vec3(0.08, 0.48, 0.78), auroraWave);
      skyRefl += auroraRefl * 0.22 * uSnowFactor * smoothstep(0.0, 0.6, R.y + 0.15);
    }

    float reflMix = clamp(fresnel * (0.92 - shallow * 0.30 * uDayFactor), 0.06, 0.92);
    vec3 color = mix(waterBody, skyRefl, reflMix);

    // Golden Sun-Glitter Reflection Lines in Day / Sunset
    vec3 L = normalize(uSunDir);
    float sunUp = smoothstep(-0.04, 0.07, L.y);
    if (sunUp > 0.01 && (uDayFactor + uSunsetFactor) > 0.05) {
      vec3 H = normalize(L + V);
      float NdotH = max(dot(N, H), 0.0);
      float broadPath = pow(NdotH, 72.0) * 0.55;
      float glitterRibbons = pow(NdotH, 460.0) * 3.8;
      float razorDiamond = pow(NdotH, 1950.0) * 14.0;
      float sparkleMod = 0.75 + 0.25 * sin(vWorldPos.x * 0.85 + vWorldPos.z * 0.65 + uTime * 6.5);
      vec3 goldSparkle = mix(vec3(1.38, 1.04, 0.46), vec3(1.42, 0.70, 0.20), uSunsetFactor);
      color += goldSparkle * (broadPath + (glitterRibbons + razorDiamond) * sparkleMod) * sunUp * (uDayFactor * 1.15 + uSunsetFactor * 1.55);
    }

    // Crisp Silver-White Moon Specular Glitter Path on Animated Normal-Wave Ocean in NIGHT / SNOW
    if (uNightFactor > 0.1 && uRainFactor < 0.85) {
      vec3 Lm = normalize(uMoonDir);
      vec3 Hm = normalize(Lm + V);
      float mNdotH = max(dot(N, Hm), 0.0);
      float moonSparkle = 0.72 + 0.28 * sin(vWorldPos.x * 0.92 + vWorldPos.z * 0.74 - uTime * 5.8);
      float moonRibbon = pow(mNdotH, 110.0) * 0.62;
      float moonCrests = pow(mNdotH, 520.0) * 2.35 * moonSparkle;
      float moonDiamonds = pow(mNdotH, 1850.0) * 7.5 * moonSparkle;
      vec3 moonCol = mix(vec3(0.74, 0.86, 1.15), vec3(1.0, 1.02, 1.12), smoothstep(0.6, 1.0, mNdotH));
      color += moonCol * (moonRibbon + moonCrests + moonDiamonds) * uNightFactor * (1.0 - uRainFactor * 0.68);
    }

    float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
    color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(color, 1.0);
  }
`;

export class CoastalEnvironment {
  constructor(scene, track, maxAniso = 16) {
    this.scene = scene;
    this.track = track;
    this.maxAniso = maxAniso;
    this.group = new THREE.Group();
    scene.add(this.group);

    // Default launch directly in pure NIGHT (Zero-Light-Pollution Starry Night — NO green Aurora!)
    this.weatherMode = 'night'; // 'night' | 'rain' | 'snow' | 'volcano' | 'auto'
    this.cycleMode = 'night';   // kept in sync for UI & debug compatibility
    this.timeOfDay = 23.2;
    this.cycleSpeed = 0.095;

    this.sunDir = new THREE.Vector3(0.55, 0.55, -0.6).normalize();
    this.moonDir = new THREE.Vector3(0.42, 0.34, -0.84).normalize();
    this.dayFactor = 0;
    this.sunsetFactor = 0;
    this.nightFactor = 1;

    this.lightningTimer = 4.5;
    this.lightningFlash = 0;

    this.buildingNightMaterials = [];
    this.cityGlowMaterials = [];
    this.beaconMaterials = [];
    this.palmShaderUniforms = {
      uWindTime: { value: 0 },
      uSnowAmount: { value: 0 },
      uVolcanoAmount: { value: 0 },
      uRainAmount: { value: 0 },
    };

    this._buildLights();
    this._buildSkyDome();
    this._buildOcean();
    this._buildTerrainAndPromenade();
    this._buildCitySkyline();
    this._buildPalmsAndCoastalCliffs();
    this._buildCoastalYachts();
    this._buildVolcanoPeaks();
    this._buildWeatherParticles();
  }

  _buildLights() {
    this.hemiLight = new THREE.HemisphereLight(0x284068, 0x101420, 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0x88b4ff, 0.82);
    this.sunLight.position.set(110, 130, -95);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    // Tight shadow frustum centered strictly on player car & nearby rivals (zero distant skyscraper shadow cost + 2.5x sharper texels!)
    this.sunLight.shadow.camera.near = 35;
    this.sunLight.shadow.camera.far = 210;
    const d = 38;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.scene.fog = new THREE.FogExp2(0x030712, 0.00032);
  }

  _buildSkyDome() {
    this.skyUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir.clone() },
      uMoonDir: { value: this.moonDir.clone() },
      uDayFactor: { value: 0.0 },
      uSunsetFactor: { value: 0.0 },
      uNightFactor: { value: 1.0 },
      uAuroraStrength: { value: 0.0 },
      uRainFactor: { value: 0.0 },
      uSnowFactor: { value: 0.0 },
      uVolcanoFactor: { value: 0.0 },
      uLightning: { value: 0.0 },
    };

    const skyGeo = new THREE.SphereGeometry(2100, 40, 24);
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
      uMoonDir: { value: this.moonDir.clone() },
      uSkyHorizon: { value: new THREE.Color(0x040a18) },
      uSkyZenith: { value: new THREE.Color(0x01030a) },
      uSunColor: { value: new THREE.Color(0xfff1cc) },
      uDayFactor: { value: 0.0 },
      uSunsetFactor: { value: 0.0 },
      uNightFactor: { value: 1.0 },
      uSnowFactor: { value: 0.0 },
      uRainFactor: { value: 0.0 },
      uVolcanoFactor: { value: 0.0 },
      uFogColor: { value: new THREE.Color(0x030712) },
      uFogDensity: { value: 0.00032 },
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
    this.oceanMesh.frustumCulled = false;
    this.group.add(this.oceanMesh);
  }

  _buildTerrainAndPromenade() {
    this.landMaterial = new THREE.MeshStandardMaterial({
      color: 0x222a34,
      roughness: 0.9,
      metalness: 0.05,
    });
    this.sandMaterial = new THREE.MeshStandardMaterial({
      color: 0xcab68c,
      roughness: 0.92,
      metalness: 0.02,
    });

    const cityBase = new THREE.Mesh(new THREE.BoxGeometry(470, 9.0, 820), this.landMaterial);
    cityBase.position.set(-252, 2.2, 165);
    cityBase.receiveShadow = true;
    this.group.add(cityBase);

    const southLand = new THREE.Mesh(new THREE.CylinderGeometry(285, 325, 11.5, 28), this.landMaterial);
    southLand.scale.set(1.42, 1.0, 0.72);
    southLand.position.set(220, 3.8, 375);
    southLand.receiveShadow = true;
    this.group.add(southLand);

    const southBeach = new THREE.Mesh(new THREE.CylinderGeometry(312, 345, 2.4, 28), this.sandMaterial);
    southBeach.scale.set(1.42, 1.0, 0.72);
    southBeach.position.set(220, 0.25, 375);
    southBeach.receiveShadow = true;
    this.group.add(southBeach);

    const eastLand = new THREE.Mesh(new THREE.CylinderGeometry(165, 200, 10.0, 24), this.landMaterial);
    eastLand.scale.set(0.75, 1.0, 1.6);
    eastLand.position.set(530, 3.2, 115);
    this.group.add(eastLand);

    const eastBeach = new THREE.Mesh(new THREE.CylinderGeometry(188, 224, 2.2, 24), this.sandMaterial);
    eastBeach.scale.set(0.75, 1.0, 1.6);
    eastBeach.position.set(530, 0.25, 115);
    eastBeach.receiveShadow = true;
    this.group.add(eastBeach);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x454e59, roughness: 0.75, metalness: 0.1 });
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(4.5, 7.2, 420), wallMat);
    seawall.position.set(17.5, 3.6, 55);
    this.group.add(seawall);

    const waterfrontSand = new THREE.Mesh(new THREE.BoxGeometry(18.0, 1.8, 440), this.sandMaterial);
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

  _patchBuildingInteriorParallax(mat, cols, rows) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCellGrid = { value: new THREE.Vector2(cols, rows) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vBldWorldPos;\nvarying vec3 vBldWorldNorm;`)
        .replace('#include <worldpos_vertex>', `
          #include <worldpos_vertex>
          vec4 bldWp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            bldWp = instanceMatrix * bldWp;
            vBldWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
          #else
            vBldWorldNorm = normalize(mat3(modelMatrix) * objectNormal);
          #endif
          bldWp = modelMatrix * bldWp;
          vBldWorldPos = bldWp.xyz;
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform vec2 uCellGrid;\nvarying vec3 vBldWorldPos;\nvarying vec3 vBldWorldNorm;`)
        .replace('#include <emissivemap_fragment>', `
          #ifdef USE_EMISSIVEMAP
            vec3 bN = normalize(vBldWorldNorm);
            vec3 bV = normalize(vBldWorldPos - cameraPosition);
            vec3 bT = normalize(cross(vec3(0.0, 1.0, 0.0), bN + vec3(0.0001, 0.0, 0.0)));
            float parU = clamp(dot(bV, bT), -0.65, 0.65);
            float parV = clamp(bV.y, -0.55, 0.55);
            vec2 gridUv = vEmissiveMapUv * uCellGrid;
            vec2 cellId = floor(gridUv);
            vec2 cellLocal = fract(gridUv);
            // Parallax-shift only inside the recessed glass pane; keep structural mullions razor sharp
            float paneMask = step(0.09, cellLocal.x) * step(cellLocal.x, 0.91) * step(0.11, cellLocal.y) * step(cellLocal.y, 0.89);
            vec2 shiftedLocal = clamp(cellLocal + vec2(parU * 0.14, parV * 0.12) * paneMask, vec2(0.08), vec2(0.92));
            vec2 parallaxUv = (cellId + shiftedLocal) / uCellGrid;
            vec4 emissiveColor = texture2D(emissiveMap, mix(vEmissiveMapUv, parallaxUv, paneMask));
            totalEmissiveRadiance *= emissiveColor.rgb;
          #endif
        `);
    };
  }

  _createRadialGlowTexture() {
    if (this._softGlowTex) return this._softGlowTex;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32);
    g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.28, 'rgba(255,244,218,0.62)');
    g.addColorStop(0.65, 'rgba(255,210,145,0.16)');
    g.addColorStop(1.0, 'rgba(255,190,110,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this._softGlowTex = tex;
    return tex;
  }

  _createStorefrontTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#12151c';
    ctx.fillRect(0, 0, 256, 128);
    // 3 warm glowing ground-floor café & boutique display bays
    for (let i = 0; i < 3; i++) {
      const bx = 10 + i * 82;
      const bw = 72;
      const grad = ctx.createLinearGradient(bx, 14, bx, 118);
      grad.addColorStop(0.0, i === 1 ? '#ffe4b2' : '#ffcf86');
      grad.addColorStop(0.45, i === 1 ? '#f2a855' : '#de8f3e');
      grad.addColorStop(1.0, '#3a2212');
      ctx.fillStyle = grad;
      ctx.fillRect(bx, 14, bw, 102);
      // Warm overhead café pendant lamps
      ctx.fillStyle = '#fff8e8';
      ctx.fillRect(bx + 14, 18, 12, 5);
      ctx.fillRect(bx + 46, 18, 12, 5);
      // Subtle tables/shelves silhouette
      ctx.fillStyle = 'rgba(18, 12, 10, 0.62)';
      ctx.fillRect(bx + 4, 86, bw - 8, 30);
      ctx.fillRect(bx + 20, 68, 8, 18);
      ctx.fillRect(bx + 44, 66, 10, 20);
      // Mullion divider
      ctx.fillStyle = '#151922';
      ctx.fillRect(bx + bw * 0.5 - 1.5, 14, 3, 102);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  _buildCitySkyline() {
    // 4 architectural 1024x1024 Interior-Mapped Glass Curtain-Wall materials (metalness 0.88, roughness 0.08)
    const buildingMats = [];
    for (let v = 0; v < 4; v++) {
      const { dayTex, nightTex, roughTex, metalTex, cols, rows } = createBuildingTextures(v, this.maxAniso);
      const mat = new THREE.MeshStandardMaterial({
        map: dayTex,
        emissiveMap: nightTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.92,
        roughnessMap: roughTex,
        metalnessMap: metalTex,
        roughness: 1.0, // modulated by roughTex (0.08 glass / 0.76 mullions)
        metalness: 1.0, // modulated by metalTex (0.88 glass / 0.28 mullions)
        envMapIntensity: 2.45,
      });
      this._patchBuildingInteriorParallax(mat, cols, rows);
      buildingMats.push(mat);
      this.buildingNightMaterials.push(mat);
    }

    this.roofMaterial = new THREE.MeshStandardMaterial({ color: 0x202732, roughness: 0.72, metalness: 0.28 });
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.82, metalness: 0.14 });
    const neonTrimColors = [0xffcf6a, 0x38d8ff, 0xff6250, 0x78e8ff];
    const neonMats = neonTrimColors.map((c) => {
      const m = new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 1.8,
        roughness: 0.15,
      });
      this.cityGlowMaterials.push(m);
      return m;
    });

    // Blinking aviation red beacons on skyscraper antennas
    for (let b = 0; b < 3; b++) {
      const bm = new THREE.MeshStandardMaterial({
        color: 0xff2020,
        emissive: 0xff1414,
        emissiveIntensity: 3.5,
      });
      this.beaconMaterials.push(bm);
    }

    let seed = 4207;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const candidates = [];
    // 1. Prime waterfront front-row skyline along x = -44..-58
    for (let z = -195; z <= 310; z += 34) {
      candidates.push({
        x: -44 - rand() * 14,
        z: z + (rand() - 0.5) * 10,
        w: 22 + rand() * 12,
        d: 22 + rand() * 12,
        h: 64 + rand() * 102,
        hero: true,
        frontRow: true,
      });
    }
    // 2. Deep parallax skyscraper tiers behind waterfront
    for (let row = 0; row < 4; row++) {
      const bx = -95 - row * 56;
      for (let z = -230; z <= 410; z += 44) {
        candidates.push({
          x: bx + (rand() - 0.5) * 18,
          z: z + (rand() - 0.5) * 18,
          w: 26 + rand() * 18,
          d: 26 + rand() * 18,
          h: 68 + rand() * 150 + (row === 1 ? 35 : 0),
          hero: row === 0,
          frontRow: false,
        });
      }
    }
    // 3. Coastal resort towers along inner southern bay
    for (let i = 0; i < 24; i++) {
      candidates.push({
        x: 40 + rand() * 340,
        z: 180 + rand() * 220,
        w: 20 + rand() * 16,
        d: 20 + rand() * 16,
        h: 44 + rand() * 78,
        hero: false,
        frontRow: false,
      });
    }

    const baseY = 6.5;
    const dummy = new THREE.Object3D();
    const buildingBatches = buildingMats.map(() => []);
    const concreteMats = [];
    const roofMats = [];
    const neonBatches = neonMats.map(() => []);
    const spireMats = [];
    const beaconBatches = this.beaconMaterials.map(() => []);
    const placedFrontRow = [];

    const pushBox = (list, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(rx, ry, rz);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      list.push(dummy.matrix.clone());
    };

    for (let idx = 0; idx < candidates.length; idx++) {
      const b = candidates[idx];
      const clearance = Math.max(b.w, b.d) * 0.65 + 21;
      if (!this._isClearOfTrack(b.x, b.z, clearance)) continue;

      if (b.frontRow) placedFrontRow.push(b);

      const matBatch = buildingBatches[idx % buildingMats.length];

      // Podium ground-floor base with subtle setback
      const podiumH = 8.5;
      pushBox(matBatch, b.x, baseY + podiumH * 0.5, b.z, b.w + 1.8, podiumH, b.d + 1.8);
      pushBox(concreteMats, b.x, baseY + podiumH + 0.45, b.z, b.w + 2.4, 0.9, b.d + 2.4);

      // Main glass curtain-wall tower shaft
      const shaftH = b.h - podiumH;
      pushBox(matBatch, b.x, baseY + podiumH + shaftH * 0.5, b.z, b.w, shaftH, b.d);

      // Multi-tier architectural setbacks, rooftop HVAC penthouses, antennas & blinking red beacons
      let topY = b.h;
      if (b.h > 85) {
        const tier1H = b.h * 0.22;
        pushBox(matBatch, b.x, baseY + b.h + tier1H * 0.5, b.z, b.w * 0.74, tier1H, b.d * 0.74);
        pushBox(roofMats, b.x, baseY + b.h + tier1H + 0.5, b.z, b.w * 0.76, 1.0, b.d * 0.76);
        pushBox(neonBatches[idx % neonMats.length], b.x, baseY + b.h + tier1H - 1.1, b.z, b.w * 0.77, 0.75, b.d * 0.77);

        topY = b.h + tier1H + 1.0;

        if (b.h > 118) {
          const spireH = 22 + (idx % 3) * 8;
          pushBox(spireMats, b.x, baseY + topY + spireH * 0.5, b.z, 1, spireH, 1);
          pushBox(beaconBatches[idx % this.beaconMaterials.length], b.x, baseY + topY + spireH + 0.45, b.z, 1, 1, 1);
        }
      } else {
        pushBox(roofMats, b.x, baseY + b.h + 0.75, b.z, b.w + 0.8, 1.5, b.d + 0.8);
        pushBox(concreteMats, b.x + b.w * 0.12, baseY + b.h + 2.8, b.z, b.w * 0.42, 3.2, b.d * 0.36);
      }

      // Recessed architectural balcony slabs on waterfront hero towers
      if (b.hero) {
        for (let bh = 18; bh < b.h - 8; bh += 12) {
          pushBox(concreteMats, b.x + b.w * 0.5 + 0.55, baseY + bh, b.z, 1.3, 0.52, b.d * 0.88);
        }
      }
    }

    // 4. Real Illuminated City Alleys & Side-Streets Between Front-Row Downtown Towers (Lightweight InstancedMesh!)
    placedFrontRow.sort((a, b) => a.z - b.z);
    const alleyAsphaltMats = [];
    const storefrontMats = [];
    const awningMats = [];
    const alleyLampMats = [];
    const alleyHaloMats = [];
    const alleySignBatches = [[], [], []]; // warm amber, coral boutique, soft ice-cyan

    for (let i = 0; i < placedFrontRow.length; i++) {
      const b1 = placedFrontRow[i];
      // Street-facing glowing café/boutique storefront + awning on front-row tower podium
      const frontX = b1.x + (b1.w + 1.8) * 0.5 + 0.08;
      pushBox(storefrontMats, frontX, baseY + 2.6, b1.z, 0.25, 4.4, Math.min(b1.d * 0.78, 18.0));
      pushBox(awningMats, frontX + 1.05, baseY + 5.15, b1.z, 2.2, 0.24, Math.min(b1.d * 0.80, 18.4), 0, 0, -0.26);

      if (i >= placedFrontRow.length - 1) continue;
      const b2 = placedFrontRow[i + 1];
      const zMin = b1.z + b1.d * 0.5 + 1.0;
      const zMax = b2.z - b2.d * 0.5 - 1.0;
      const gapW = zMax - zMin;
      if (gapW < 3.5 || gapW > 36) continue;

      const alleyZ = (zMin + zMax) * 0.5;
      const entryX = Math.max(b1.x + b1.w * 0.5, b2.x + b2.w * 0.5) + 4.0;
      const deepX = -94;
      const alleyLen = Math.max(24, entryX - deepX);
      const alleyMidX = (entryX + deepX) * 0.5;

      // Wet reflective dark alley asphalt strip with glossy puddle sheen
      pushBox(alleyAsphaltMats, alleyMidX, baseY + 0.14, alleyZ, alleyLen, 0.18, gapW + 2.2);

      // Flanking glowing ground-floor café storefronts + awnings along both alley walls
      const shopLen = Math.min(18.0, b1.w * 0.72);
      pushBox(storefrontMats, b1.x + 1.5, baseY + 2.5, zMin + 0.12, shopLen, 4.2, 0.25);
      pushBox(awningMats, b1.x + 1.5, baseY + 4.95, zMin + 1.05, shopLen + 0.4, 0.22, 1.9, 0.26, 0, 0);

      const shopLen2 = Math.min(18.0, b2.w * 0.72);
      pushBox(storefrontMats, b2.x + 1.5, baseY + 2.5, zMax - 0.12, shopLen2, 4.2, 0.25);
      pushBox(awningMats, b2.x + 1.5, baseY + 4.95, zMax - 1.05, shopLen2 + 0.4, 0.22, 1.9, -0.26, 0, 0);

      // Compact vertical illuminated boutique signs projecting into the alley entrance
      const signH1 = 4.2 + (i % 3) * 1.1;
      pushBox(alleySignBatches[i % 3], b1.x + b1.w * 0.45, baseY + 7.2 + signH1 * 0.5, zMin + 1.15, 0.35, signH1, 1.55);
      const signH2 = 3.6 + ((i + 1) % 3) * 1.2;
      pushBox(alleySignBatches[(i + 1) % 3], b2.x + b2.w * 0.42, baseY + 6.8 + signH2 * 0.5, zMax - 1.15, 0.35, signH2, 1.45);

      // Warm wall-mounted alley sconce lamps + soft additive halation glow halos stepping deeper into the block
      for (let step = 0; step < 3; step++) {
        const lx = entryX - 8.5 - step * 16.5;
        const lz = step % 2 === 0 ? (zMin + 0.65) : (zMax - 0.65);
        pushBox(alleyLampMats, lx, baseY + 6.2, lz, 0.55, 0.42, 0.55);
        pushBox(alleyHaloMats, lx, baseY + 6.2, lz + (step % 2 === 0 ? 0.55 : -0.55), 5.6, 5.6, 5.6);
      }

      // Receding cross-street background facade deeper inside the block for true downtown depth
      const backH = 26 + ((i * 19) % 34);
      pushBox(buildingBatches[(i + 2) % buildingMats.length], deepX - 4.0, baseY + backH * 0.5, alleyZ, 12.0, backH, gapW + 10.0);
    }

    const addInstancedBatch = (geo, mat, matrices) => {
      if (matrices.length === 0) return null;
      const inst = new THREE.InstancedMesh(geo, mat, matrices.length);
      for (let i = 0; i < matrices.length; i++) inst.setMatrixAt(i, matrices[i]);
      inst.instanceMatrix.needsUpdate = true;
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      this.group.add(inst);
      return inst;
    };

    const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const unitSpireGeo = new THREE.CylinderGeometry(0.14, 0.48, 1, 6);
    const unitBeaconGeo = new THREE.SphereGeometry(0.62, 8, 8);

    for (let v = 0; v < buildingMats.length; v++) {
      addInstancedBatch(unitBoxGeo, buildingMats[v], buildingBatches[v]);
    }
    addInstancedBatch(unitBoxGeo, concreteMat, concreteMats);
    addInstancedBatch(unitBoxGeo, this.roofMaterial, roofMats);
    for (let n = 0; n < neonMats.length; n++) {
      addInstancedBatch(unitBoxGeo, neonMats[n], neonBatches[n]);
    }
    addInstancedBatch(unitSpireGeo, this.roofMaterial, spireMats);
    for (let b = 0; b < this.beaconMaterials.length; b++) {
      addInstancedBatch(unitBeaconGeo, this.beaconMaterials[b], beaconBatches[b]);
    }

    // Alley InstancedMesh batches (7 lightweight static draw calls total!)
    const alleyAsphaltMat = new THREE.MeshStandardMaterial({
      color: 0x0e131b,
      roughness: 0.14,
      metalness: 0.38,
      envMapIntensity: 2.3,
    });
    const storeTex = this._createStorefrontTexture();
    const storefrontMat = new THREE.MeshStandardMaterial({
      color: 0x263242,
      emissiveMap: storeTex,
      emissive: new THREE.Color(0xffdfa6),
      emissiveIntensity: 1.85,
      roughness: 0.14,
      metalness: 0.72,
    });
    this.buildingNightMaterials.push(storefrontMat);
    const awningMat = new THREE.MeshStandardMaterial({
      color: 0x1d2633,
      roughness: 0.78,
      metalness: 0.15,
    });
    const alleyLampMat = new THREE.MeshStandardMaterial({
      color: 0xffe2a8,
      emissive: new THREE.Color(0xffbe62),
      emissiveIntensity: 3.4,
      roughness: 0.12,
    });
    this.cityGlowMaterials.push(alleyLampMat);
    const alleySignCols = [0xffbf58, 0xff6b54, 0x58dcff];
    const alleySignMats = alleySignCols.map((col) => {
      const m = new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 2.1,
        roughness: 0.15,
      });
      this.cityGlowMaterials.push(m);
      return m;
    });
    const alleyHaloMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffb85c) },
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
    this.alleyHaloMat = alleyHaloMat;

    addInstancedBatch(unitBoxGeo, alleyAsphaltMat, alleyAsphaltMats);
    addInstancedBatch(unitBoxGeo, storefrontMat, storefrontMats);
    addInstancedBatch(unitBoxGeo, awningMat, awningMats);
    addInstancedBatch(unitBoxGeo, alleyLampMat, alleyLampMats);
    for (let s = 0; s < alleySignMats.length; s++) {
      addInstancedBatch(unitBoxGeo, alleySignMats[s], alleySignBatches[s]);
    }
    const haloSphereGeo = new THREE.SphereGeometry(0.55, 12, 10);
    addInstancedBatch(haloSphereGeo, alleyHaloMat, alleyHaloMats);
  }

  _patchPalmMaterial(mat, isFrond) {
    const uniforms = this.palmShaderUniforms;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = uniforms.uWindTime;
      shader.uniforms.uSnowAmount = uniforms.uSnowAmount;
      shader.uniforms.uVolcanoAmount = uniforms.uVolcanoAmount;
      shader.uniforms.uRainAmount = uniforms.uRainAmount;

      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uWindTime;\nvarying vec2 vPalmUv;\nvarying vec3 vPalmNormal;`)
        .replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vPalmUv = uv;
          vPalmNormal = normal;
          ${isFrond ? `
            float tipWeight = clamp(position.z / 4.2, 0.0, 1.0);
            float sway = sin(uWindTime * 1.9 + instanceMatrix[3][0] * 0.18 + instanceMatrix[3][2] * 0.14) * 0.24;
            transformed.y += sway * tipWeight * tipWeight;
            transformed.x += cos(uWindTime * 1.45 + instanceMatrix[3][2] * 0.2) * 0.14 * tipWeight;
          ` : `
            float hW = clamp(position.y / 9.4, 0.0, 1.0);
            transformed.x += sin(uWindTime * 1.1 + instanceMatrix[3][2] * 0.15) * 0.12 * hW * hW;
          `}
        `);

      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uSnowAmount;\nuniform float uVolcanoAmount;\nuniform float uRainAmount;\nvarying vec2 vPalmUv;\nvarying vec3 vPalmNormal;`)
        .replace('#include <color_fragment>', `
          #include <color_fragment>
          // Snow-capped frond tops & upper bark in SNOW mode
          if (uSnowAmount > 0.01) {
            float snowMask = ${isFrond ? 'smoothstep(0.15, 0.82, vPalmUv.y)' : 'smoothstep(0.55, 0.98, vPalmUv.y * 0.45)'};
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.95, 1.0), snowMask * 0.78 * uSnowAmount);
          }
          // Scorched dark wood/fronds in VOLCANO mode
          if (uVolcanoAmount > 0.01) {
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.28, 0.18, 0.14), uVolcanoAmount);
          }
        `)
        .replace('#include <emissivemap_fragment>', `
          #include <emissivemap_fragment>
          // Glowing ember edges on scorched palm fronds in VOLCANO mode
          if (uVolcanoAmount > 0.01) {
            float edgeGlow = ${isFrond ? 'smoothstep(0.55, 0.98, abs(vPalmUv.x - 0.5) * 2.0) + smoothstep(0.65, 1.0, vPalmUv.y) * 0.7' : 'smoothstep(0.65, 1.0, fract(vPalmUv.y * 5.0)) * 0.45'};
            totalEmissiveRadiance += vec3(2.2, 0.48, 0.06) * clamp(edgeGlow, 0.0, 1.2) * 0.75 * uVolcanoAmount;
          }
        `);
    };
  }

  _buildPalmsAndCoastalCliffs() {
    // Photorealistic Coastal Palms (InstancedMesh): curved multi-segment ringed bark trunks + 16 arched feathered fronds!
    const barkTex = createPalmBarkTextures(this.maxAniso);
    const frondTex = createPalmFrondTexture(this.maxAniso);
    const { geo: trunkGeo, crownOffset } = createCurvedPalmTrunkGeo();
    const frondGeo = createArchedFrondGeo();

    this.palmTrunkMat = new THREE.MeshStandardMaterial({
      map: barkTex.albedo,
      normalMap: barkTex.normal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: barkTex.roughness,
      roughness: 0.92,
      metalness: 0.04,
    });
    this._patchPalmMaterial(this.palmTrunkMat, false);

    this.palmFrondMat = new THREE.MeshStandardMaterial({
      map: frondTex,
      alphaTest: 0.36,
      side: THREE.DoubleSide,
      roughness: 0.58,
      metalness: 0.06,
    });
    this._patchPalmMaterial(this.palmFrondMat, true);

    const trunkMats = [];
    const frondMats = [];
    const dummy = new THREE.Object3D();
    const crownWorld = new THREE.Vector3();
    const frondsPerPalm = 16;

    for (let i = 0; i < this.track.frames.length; i += 14) {
      const f = this.track.frames[i];
      if (f.inTunnel || f.onBridge) continue;
      const side = (f.u < 0.16 || f.u > 0.86) ? -1 : 1;
      const p = f.pos.clone().addScaledVector(f.right, side * (this.track.halfWidth + 5.6));
      if (p.y < 6.0) continue;

      const scale = 0.88 + (i % 4) * 0.11;
      const yawBase = i * 1.37;
      dummy.position.set(p.x, p.y - 0.3, p.z);
      dummy.rotation.set(0, yawBase, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunkMats.push(dummy.matrix.clone());

      // Compute exact world crown position at the top of the curved trunk
      crownWorld.copy(crownOffset).multiplyScalar(scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), yawBase).add(dummy.position);

      // 16 arched feathered fronds arranged in 2 natural vertical tiers (upper crown + drooping lower ring)
      for (let k = 0; k < frondsPerPalm; k++) {
        const isUpper = k < 7;
        const ringIdx = isUpper ? k : (k - 7);
        const ringCount = isUpper ? 7 : 9;
        const yaw = (ringIdx / ringCount) * Math.PI * 2 + yawBase + (isUpper ? 0.3 : 0.0);
        const pitch = isUpper ? (-0.28 + (k % 2) * 0.12) : (0.14 + (k % 3) * 0.10);
        const fScale = scale * (isUpper ? 0.86 : 1.06);

        dummy.position.copy(crownWorld);
        dummy.rotation.set(pitch, yaw, (k % 2 === 0 ? 1 : -1) * 0.08, 'YXZ');
        dummy.scale.setScalar(fScale);
        dummy.updateMatrix();
        frondMats.push(dummy.matrix.clone());
      }
    }

    if (trunkMats.length > 0) {
      const tInst = new THREE.InstancedMesh(trunkGeo, this.palmTrunkMat, trunkMats.length);
      trunkMats.forEach((m, i) => tInst.setMatrixAt(i, m));
      tInst.frustumCulled = false;
      this.group.add(tInst);

      const fInst = new THREE.InstancedMesh(frondGeo, this.palmFrondMat, frondMats.length);
      frondMats.forEach((m, i) => fInst.setMatrixAt(i, m));
      fInst.frustumCulled = false;
      this.group.add(fInst);
    }
  }

  _createWakeTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 256);
    // Soft V-shaped frothy white foam wake fanning backward from stern (top = stern y=0, bottom = trailing y=256)
    for (let y = 0; y < 256; y++) {
      const t = y / 255;
      const spread = 10 + t * 48;
      const alpha = Math.pow(1 - t, 1.35) * (0.68 - t * 0.25);
      // Outer V-arms
      ctx.fillStyle = `rgba(225, 242, 255, ${(alpha * 0.85).toFixed(3)})`;
      ctx.fillRect(64 - spread - 4, y, 7 + t * 6, 1.5);
      ctx.fillRect(64 + spread - 3 - t * 6, y, 7 + t * 6, 1.5);
      // Central prop wash froth
      const washW = 8 + t * 18;
      ctx.fillStyle = `rgba(210, 236, 255, ${(alpha * 0.45).toFixed(3)})`;
      ctx.fillRect(64 - washW * 0.5, y, washW, 1.5);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  _buildCoastalYachts() {
    this.yachtGroup = new THREE.Group();
    this.group.add(this.yachtGroup);

    // 7 Luxury Superyachts in open bay water: 4 gracefully anchored + 3 slowly cruising with foam stern wakes
    this.yachts = [
      { baseX: 76,  baseZ: 82,   yaw: 0.38,  scale: 1.18, speed: 0,   range: 0,   phase: 0.2 },
      { baseX: 136, baseZ: -18,  yaw: -0.62, scale: 1.36, speed: 0,   range: 0,   phase: 1.4 },
      { baseX: 90,  baseZ: -128, yaw: 1.12,  scale: 1.08, speed: 0,   range: 0,   phase: 2.7 },
      { baseX: 238, baseZ: -74,  yaw: -1.28, scale: 1.28, speed: 0,   range: 0,   phase: 4.1 },
      { baseX: 112, baseZ: 12,   yaw: 0.04,  scale: 1.12, speed: 3.6, range: 115, phase: 0.8 },
      { baseX: 192, baseZ: -162, yaw: 1.35,  scale: 1.24, speed: 4.2, range: 125, phase: 2.1 },
      { baseX: 276, baseZ: 34,   yaw: -0.22, scale: 1.15, speed: 3.3, range: 118, phase: 3.6 },
    ];
    const N = this.yachts.length;
    const cruisingCount = this.yachts.filter((y) => y.speed > 0).length;

    // Helper: merge local BufferGeometries cleanly into 1 static yacht part geometry (indexed or non-indexed)
    const mergeParts = (parts) => {
      const nonIdx = parts.map((g) => (g.index ? g.toNonIndexed() : g));
      let totalV = 0;
      for (const g of nonIdx) totalV += g.attributes.position.count;
      const pos = new Float32Array(totalV * 3);
      const norm = new Float32Array(totalV * 3);
      let off = 0;
      for (const g of nonIdx) {
        pos.set(g.attributes.position.array, off * 3);
        if (!g.attributes.normal) g.computeVertexNormals();
        norm.set(g.attributes.normal.array, off * 3);
        off += g.attributes.position.count;
        g.dispose();
      }
      const out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      return out;
    };

    const makeBox = (sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      if (rx || ry || rz) {
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
        g.applyMatrix4(m);
      }
      g.translate(x, y, z);
      return g;
    };

    // 1. Sculpted Tapered Superyacht Hull (bow points toward -Z, stern at +Z, length ~26m)
    const hullShape = new THREE.Shape();
    hullShape.moveTo(0, -13.5);
    hullShape.quadraticCurveTo(3.2, -7.2, 3.6, 2.5);
    hullShape.quadraticCurveTo(3.5, 9.5, 2.8, 12.2);
    hullShape.lineTo(-2.8, 12.2);
    hullShape.quadraticCurveTo(-3.5, 9.5, -3.6, 2.5);
    hullShape.quadraticCurveTo(-3.2, -7.2, 0, -13.5);
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 2.35,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.28,
      bevelSegments: 2,
    });
    hullGeo.rotateX(Math.PI * 0.5);
    hullGeo.translate(0, 2.05, 0);

    // 2. Terraced Pearl-White Multi-Deck Superstructure + Sun Deck + Radar Arch
    const deckParts = [
      // Main saloon deckhouse
      makeBox(5.6, 1.95, 13.8, 0, 3.15, 1.6),
      // Raked forward helm brow
      makeBox(4.8, 1.35, 3.2, 0, 2.95, -5.8, 0.28, 0, 0),
      // Upper sky-lounge deck
      makeBox(4.5, 1.65, 9.6, 0, 4.85, 2.2),
      // Flybridge canopy overhang & aft sun deck
      makeBox(4.8, 0.32, 8.2, 0, 5.82, 2.9),
      // Sleek swept radar arch + satellite dome
      makeBox(0.36, 2.1, 1.1, -1.75, 6.75, 1.2, 0.22, 0, -0.18),
      makeBox(0.36, 2.1, 1.1,  1.75, 6.75, 1.2, 0.22, 0,  0.18),
      makeBox(3.8, 0.34, 0.95, 0, 7.65, 1.45),
      // Stern swim platform steps
      makeBox(4.9, 0.55, 2.0, 0, 0.55, 12.6),
    ];
    const deckGeo = mergeParts(deckParts);

    // 3. Tinted Panoramic Bridge & Saloon Wrap-Around Glass
    const glassParts = [
      makeBox(5.76, 0.88, 11.4, 0, 3.35, 1.1),
      makeBox(4.66, 0.78, 7.8, 0, 4.95, 1.7),
      makeBox(4.45, 0.82, 1.2, 0, 3.38, -5.05, 0.26, 0, 0),
    ];
    const glassGeo = mergeParts(glassParts);

    // 4. Warm Golden Illuminated Cabin Windows, Deck Strips & Hull Portholes
    const cabinParts = [
      // Lower hull illuminated stateroom portholes (port & starboard)
      makeBox(0.14, 0.42, 1.4,  3.52, 1.25, -2.5),
      makeBox(0.14, 0.42, 1.4,  3.62, 1.25,  1.2),
      makeBox(0.14, 0.42, 1.4,  3.48, 1.25,  5.0),
      makeBox(0.14, 0.42, 1.4, -3.52, 1.25, -2.5),
      makeBox(0.14, 0.42, 1.4, -3.62, 1.25,  1.2),
      makeBox(0.14, 0.42, 1.4, -3.48, 1.25,  5.0),
      // Main & upper deck warm golden interior illumination bands
      makeBox(5.84, 0.44, 9.6, 0, 3.18, 1.5),
      makeBox(4.74, 0.36, 6.4, 0, 4.78, 2.0),
      // Aft deck cove ceiling warm light
      makeBox(4.2, 0.16, 3.2, 0, 4.02, 9.2),
    ];
    const cabinGeo = mergeParts(cabinParts);

    // 5. Fine Stainless-Steel Bow & Upper-Deck Railings
    const railParts = [
      makeBox(0.08, 0.08, 9.2,  2.7, 2.88, -7.2, 0, 0.25, 0),
      makeBox(0.08, 0.08, 9.2, -2.7, 2.88, -7.2, 0, -0.25, 0),
      makeBox(0.08, 0.08, 7.6,  2.4, 6.38,  3.2),
      makeBox(0.08, 0.08, 7.6, -2.4, 6.38,  3.2),
      makeBox(4.8,  0.08, 0.08, 0,   6.38,  7.0),
    ];
    for (let p = -10; p <= 8; p += 3.6) {
      const rx = p < -3 ? Math.max(0.55, 2.65 + (p + 3) * 0.26) : 2.9;
      railParts.push(makeBox(0.06, 0.72, 0.06,  rx, 2.52, p));
      railParts.push(makeBox(0.06, 0.72, 0.06, -rx, 2.52, p));
    }
    const railGeo = mergeParts(railParts);

    // 6. Masthead Anchor Light
    const mastGeo = new THREE.SphereGeometry(0.28, 8, 8);
    mastGeo.translate(0, 8.65, 1.45);

    // 7. Underwater Aqua-Blue / White Transom LED Glow Reflection Plane (floating just above sea surface)
    const underGlowGeo = new THREE.PlaneGeometry(14.5, 24.0);
    underGlowGeo.rotateX(-Math.PI * 0.5);
    underGlowGeo.translate(0, 0.22, 4.2);

    // 8. Soft White Foam Stern Wake (for cruising yachts)
    const wakeGeo = new THREE.PlaneGeometry(13.5, 42.0);
    wakeGeo.rotateX(-Math.PI * 0.5);
    wakeGeo.translate(0, 0.26, 33.5);

    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x0f1a2a,
      roughness: 0.16,
      metalness: 0.58,
      envMapIntensity: 2.2,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0xeef3f8,
      roughness: 0.18,
      metalness: 0.16,
      envMapIntensity: 1.6,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x09131e,
      roughness: 0.06,
      metalness: 0.92,
      envMapIntensity: 2.5,
    });
    this.yachtCabinMat = new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: new THREE.Color(0xffc668),
      emissiveIntensity: 2.6,
      roughness: 0.2,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xdce6f0,
      roughness: 0.16,
      metalness: 0.92,
    });
    this.yachtMastMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 2.2, 1.85),
    });
    this.yachtUnderGlowMat = new THREE.MeshBasicMaterial({
      map: this._createRadialGlowTexture(),
      color: 0x45d8ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.yachtWakeMat = new THREE.MeshBasicMaterial({
      map: this._createWakeTexture(),
      color: 0xdceeff,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });

    const mkInst = (geo, mat, count) => {
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.frustumCulled = false;
      this.yachtGroup.add(inst);
      return inst;
    };

    this.yachtInsts = [
      mkInst(hullGeo, hullMat, N),
      mkInst(deckGeo, deckMat, N),
      mkInst(glassGeo, glassMat, N),
      mkInst(cabinGeo, this.yachtCabinMat, N),
      mkInst(railGeo, railMat, N),
      mkInst(mastGeo, this.yachtMastMat, N),
      mkInst(underGlowGeo, this.yachtUnderGlowMat, N),
    ];
    this.yachtWakeInst = mkInst(wakeGeo, this.yachtWakeMat, Math.max(1, cruisingCount));
    this._yachtDummy = new THREE.Object3D();
    this._updateCoastalYachts(0, false);
  }

  _updateCoastalYachts(elapsed, isVolcano) {
    if (!this.yachtGroup || !this.yachts) return;
    if (isVolcano) return;

    const nightGlow = this.nightFactor + this.sunsetFactor * 0.65;
    if (this.yachtCabinMat) {
      this.yachtCabinMat.emissiveIntensity = 0.25 + nightGlow * 2.55;
    }
    if (this.yachtUnderGlowMat) {
      this.yachtUnderGlowMat.opacity = 0.04 + nightGlow * 0.44;
    }
    if (this.yachtWakeMat) {
      this.yachtWakeMat.opacity = 0.34 + this.dayFactor * 0.28 + nightGlow * 0.14;
    }

    const d = this._yachtDummy;
    let wakeIdx = 0;
    for (let i = 0; i < this.yachts.length; i++) {
      const y = this.yachts[i];
      let px = y.baseX;
      let pz = y.baseZ;
      let yaw = y.yaw;
      if (y.speed > 0 && y.range > 0) {
        // Graceful smooth back-and-forth coastal bay cruise (turns gently at ends of bay corridor)
        const ang = elapsed * (y.speed / y.range) + y.phase;
        const travel = Math.sin(ang) * y.range;
        const dirSign = Math.cos(ang) >= 0 ? 1 : -1;
        const fwdX = -Math.sin(y.yaw);
        const fwdZ = -Math.cos(y.yaw);
        px = y.baseX + fwdX * travel;
        pz = y.baseZ + fwdZ * travel;
        if (dirSign < 0) yaw += Math.PI;
      }
      const bobY = Math.sin(elapsed * 1.15 + y.phase * 2.1) * 0.22;
      const roll = Math.sin(elapsed * 0.92 + y.phase * 1.7) * 0.032;
      const pitch = Math.cos(elapsed * 1.25 + y.phase * 1.3) * 0.018;

      d.position.set(px, bobY, pz);
      d.rotation.set(pitch, yaw, roll);
      d.scale.setScalar(y.scale);
      d.updateMatrix();
      for (let b = 0; b < this.yachtInsts.length; b++) {
        this.yachtInsts[b].setMatrixAt(i, d.matrix);
      }
      if (y.speed > 0) {
        this.yachtWakeInst.setMatrixAt(wakeIdx++, d.matrix);
      }
    }
    for (let b = 0; b < this.yachtInsts.length; b++) {
      this.yachtInsts[b].instanceMatrix.needsUpdate = true;
    }
    if (wakeIdx > 0) this.yachtWakeInst.instanceMatrix.needsUpdate = true;
  }

  _buildVolcanoPeaks() {
    // Dramatic smoking/erupting volcanic peaks on the distant ocean horizon (visible in VOLCANO mode)
    this.volcanoGroup = new THREE.Group();
    this.volcanoGroup.visible = false;

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x1a1110,
      roughness: 0.94,
      metalness: 0.06,
      emissive: 0x3b0c04,
      emissiveIntensity: 0.55,
    });
    this.volcanoLavaMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.2, 0.95, 0.15),
    });
    const smokeTex = createSoftDiscTexture('rgba(95, 42, 32, 0.65)', 'rgba(30, 12, 10, 0.0)');
    this.volcanoPlumes = [];

    const peaks = [
      { x: 920, z: -680, r: 290, h: 310 },
      { x: 1180, z: 80, r: 340, h: 380 },
      { x: 860, z: 740, r: 260, h: 270 },
      { x: -640, z: -860, r: 310, h: 340 },
      { x: 240, z: -1020, r: 320, h: 350 },
    ];

    for (let i = 0; i < peaks.length; i++) {
      const pk = peaks[i];
      // Jagged volcanic cone with open caldera top
      const coneGeo = new THREE.CylinderGeometry(pk.r * 0.14, pk.r, pk.h, 14, 4, false);
      const pos = coneGeo.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const vx = pos.getX(v);
        const vy = pos.getY(v);
        const vz = pos.getZ(v);
        const ang = Math.atan2(vz, vx);
        const ridg = 1.0 + 0.14 * Math.sin(ang * 5.0 + i * 2.1) + 0.08 * Math.cos(ang * 9.0 + vy * 0.03);
        pos.setX(v, vx * ridg);
        pos.setZ(v, vz * ridg);
      }
      coneGeo.computeVertexNormals();
      const cone = new THREE.Mesh(coneGeo, rockMat);
      cone.position.set(pk.x, pk.h * 0.45 - 12, pk.z);
      this.volcanoGroup.add(cone);

      // Glowing molten lava caldera rim & crater pool
      const crater = new THREE.Mesh(new THREE.CircleGeometry(pk.r * 0.15, 14), this.volcanoLavaMat);
      crater.rotation.x = -Math.PI * 0.5;
      crater.position.set(pk.x, pk.h * 0.95 - 11, pk.z);
      this.volcanoGroup.add(crater);

      // Rising smoking ash plumes above each caldera
      for (let p = 0; p < 4; p++) {
        const spMat = new THREE.SpriteMaterial({
          map: smokeTex,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(spMat);
        sp.position.set(pk.x, pk.h * 0.98 + p * 46, pk.z);
        sp.scale.set(95 + p * 38, 85 + p * 32, 1);
        this.volcanoGroup.add(sp);
        this.volcanoPlumes.push({
          sprite: sp,
          baseX: pk.x,
          baseY: pk.h * 0.95,
          baseZ: pk.z,
          phase: (p / 4) + i * 0.19,
        });
      }
    }

    this.group.add(this.volcanoGroup);
  }

  _buildWeatherParticles() {
    // Pre-allocated scratch colors for zero-GC-churn 60 FPS updates
    this._c = {
      fogDay: new THREE.Color(0x90c4f0),
      fogSunset: new THREE.Color(0xdd8252),
      fogNight: new THREE.Color(0x030712),
      fogOut: new THREE.Color(),
      skyHorizDay: new THREE.Color(0x8ecaff),
      skyHorizSunset: new THREE.Color(0xf58442),
      skyHorizNight: new THREE.Color(0x040a18),
      skyZenDay: new THREE.Color(0x1656c6),
      skyZenSunset: new THREE.Color(0x28275c),
      skyZenNight: new THREE.Color(0x01030a),
      sunDay: new THREE.Color(0xfff5e2),
      sunSunset: new THREE.Color(0xff9248),
      sunNight: new THREE.Color(0x88b4ff),
      hemiDay: new THREE.Color(0x98ceff),
      hemiSunset: new THREE.Color(0xff9b6a),
      hemiNight: new THREE.Color(0x263c60),
      gndDay: new THREE.Color(0x2a3340),
      gndSunset: new THREE.Color(0x241c24),
      gndNight: new THREE.Color(0x101622),
    };

    // 1. RAIN: 720 angled 3D raindrop streaks (lush mobile-friendly density)
    const rainCount = 720;
    const rainPos = new Float32Array(rainCount * 6);
    this.rainSeeds = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 78;
      const ry = Math.random() * 34;
      const rz = (Math.random() - 0.5) * 78;
      this.rainSeeds[i * 3] = rx;
      this.rainSeeds[i * 3 + 1] = ry;
      this.rainSeeds[i * 3 + 2] = rz;
      rainPos[i * 6] = rx;
      rainPos[i * 6 + 1] = ry;
      rainPos[i * 6 + 2] = rz;
      rainPos[i * 6 + 3] = rx - 0.35;
      rainPos[i * 6 + 4] = ry - 2.3;
      rainPos[i * 6 + 5] = rz + 0.55;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xc2dfff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);

    // 2. SNOW: 760 swirling 3D snowflakes
    const snowCount = 760;
    const snowPos = new Float32Array(snowCount * 3);
    this.snowSeeds = new Float32Array(snowCount * 3);
    for (let i = 0; i < snowCount; i++) {
      const sx = (Math.random() - 0.5) * 82;
      const sy = Math.random() * 34;
      const sz = (Math.random() - 0.5) * 82;
      this.snowSeeds[i * 3] = sx;
      this.snowSeeds[i * 3 + 1] = sy;
      this.snowSeeds[i * 3 + 2] = sz;
      snowPos[i * 3] = sx;
      snowPos[i * 3 + 1] = sy;
      snowPos[i * 3 + 2] = sz;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      map: createSoftDiscTexture('rgba(240,248,255,0.95)', 'rgba(220,238,255,0)'),
      size: 0.56,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.scene.add(this.snowPoints);

    // 3. VOLCANO: 480 glowing falling/drifting embers & fiery ash
    const emberCount = 480;
    const emberPos = new Float32Array(emberCount * 3);
    this.emberSeeds = new Float32Array(emberCount * 3);
    for (let i = 0; i < emberCount; i++) {
      const ex = (Math.random() - 0.5) * 88;
      const ey = Math.random() * 34;
      const ez = (Math.random() - 0.5) * 88;
      this.emberSeeds[i * 3] = ex;
      this.emberSeeds[i * 3 + 1] = ey;
      this.emberSeeds[i * 3 + 2] = ez;
      emberPos[i * 3] = ex;
      emberPos[i * 3 + 1] = ey;
      emberPos[i * 3 + 2] = ez;
    }
    const emberGeo = new THREE.BufferGeometry();
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      map: createSoftDiscTexture('rgba(255,165,45,1.0)', 'rgba(255,40,0,0)'),
      color: new THREE.Color(2.4, 0.78, 0.16),
      size: 0.65,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.emberPoints = new THREE.Points(emberGeo, emberMat);
    this.emberPoints.frustumCulled = false;
    this.emberPoints.visible = false;
    this.scene.add(this.emberPoints);
  }

  setWeatherMode(mode) {
    const valid = ['night', 'rain', 'snow', 'volcano', 'auto', 'day', 'sunset', 'clock'];
    const m = valid.includes(mode) ? mode : 'night';
    this.weatherMode = m;
    this.cycleMode = m;
    if (m === 'day') this.timeOfDay = 10.2;
    else if (m === 'sunset') this.timeOfDay = 18.2;
    else if (m === 'night' || m === 'rain' || m === 'snow' || m === 'volcano') this.timeOfDay = 23.2;
    else if (m === 'auto') this.timeOfDay = 8.8;
  }

  setCycleMode(mode) {
    this.setWeatherMode(mode);
  }

  getTimeLabel() {
    if (this.weatherMode === 'night') return 'NIGHT';
    if (this.weatherMode === 'rain') return 'RAIN';
    if (this.weatherMode === 'snow') return 'SNOW';
    if (this.weatherMode === 'volcano') return 'VOLCANO';
    if (this.weatherMode === 'day') return 'DAY';
    if (this.weatherMode === 'sunset') return 'SUNSET';
    if (this.weatherMode === 'clock') {
      const h = Math.floor(this.timeOfDay);
      const m = Math.floor((this.timeOfDay - h) * 60);
      return `CLK ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    if (this.nightFactor > 0.55) return 'AUTO • NIGHT';
    if (this.sunsetFactor > 0.45) return this.timeOfDay < 12 ? 'AUTO • DAWN' : 'AUTO • SUNSET';
    return 'AUTO • DAY';
  }

  getEnvMapKey() {
    if (this.weatherMode === 'volcano') return 'volcano';
    if (this.weatherMode === 'snow') return 'snow';
    if (this.weatherMode === 'rain') return 'rain';
    if (this.nightFactor > 0.5) return 'night';
    if (this.sunsetFactor > 0.4) return 'sunset';
    return 'day';
  }

  setQualityPreset(preset) {
    const isMax = preset === 'ultra_max';
    const isLow = preset === 'lite';
    // Sweet-spot crisp 2048 PCFSoftShadowMap on ULTRA MAX, 1024 on ULTRA, 512 on HIGH/LITE
    const shadowSize = isMax ? 2048 : (preset === 'ultra' ? 1024 : 512);
    if (this.sunLight && this.sunLight.shadow && this.sunLight.shadow.mapSize.x !== shadowSize) {
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    // Scale weather particle density cleanly by tier
    if (this.rainLines) {
      const maxVerts = this.rainLines.geometry.attributes.position.count;
      const frac = isMax ? 1.0 : (isLow ? 0.40 : 0.75);
      this.rainLines.geometry.setDrawRange(0, Math.floor(maxVerts * frac));
    }
    if (this.snowPoints) {
      const maxVerts = this.snowPoints.geometry.attributes.position.count;
      const frac = isMax ? 1.0 : (isLow ? 0.40 : 0.75);
      this.snowPoints.geometry.setDrawRange(0, Math.floor(maxVerts * frac));
    }
    if (this.emberPoints) {
      const maxVerts = this.emberPoints.geometry.attributes.position.count;
      const frac = isMax ? 1.0 : (isLow ? 0.40 : 0.75);
      this.emberPoints.geometry.setDrawRange(0, Math.floor(maxVerts * frac));
    }
  }

  _blendRGB(out, c1, w1, c2, w2, c3, w3) {
    out.setRGB(
      c1.r * w1 + c2.r * w2 + c3.r * w3,
      c1.g * w1 + c2.g * w2 + c3.g * w3,
      c1.b * w1 + c2.b * w2 + c3.b * w3
    );
    return out;
  }

  update(dt, elapsed, cameraPos, playerPos) {
    const mode = this.weatherMode;
    const isRain = mode === 'rain';
    const isSnow = mode === 'snow';
    const isVolcano = mode === 'volcano';
    const weatherChanged = this._lastAppliedWeather !== mode;
    this._lastAppliedWeather = mode;
    const c = this._c;

    if (mode === 'auto') {
      this.timeOfDay = (this.timeOfDay + dt * this.cycleSpeed) % 24;
    } else if (mode === 'clock') {
      const now = new Date();
      this.timeOfDay = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
    }

    const sunAngle = ((this.timeOfDay - 6.0) / 24.0) * Math.PI * 2;
    const sunY = Math.sin(sunAngle) * 0.72;
    const sunX = Math.cos(sunAngle) * 0.85;
    const sunZ = -0.52;
    this.sunDir.set(sunX, sunY, sunZ).normalize();

    const dayRaw = THREE.MathUtils.smoothstep(sunY, 0.08, 0.34);
    const nightRaw = 1.0 - THREE.MathUtils.smoothstep(sunY, -0.18, 0.04);
    const sunsetRaw = Math.max(0, 1.0 - dayRaw - nightRaw);
    const sum = dayRaw + sunsetRaw + nightRaw || 1;
    this.dayFactor = (isRain || isSnow || isVolcano) ? 0 : (dayRaw / sum);
    this.sunsetFactor = (isRain || isSnow || isVolcano) ? 0 : (sunsetRaw / sum);
    this.nightFactor = (isRain || isSnow || isVolcano) ? 1 : (nightRaw / sum);

    // Occasional distant lightning flashes in RAIN storm mode
    if (isRain) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 0.85 + Math.random() * 0.35;
        this.lightningTimer = 4.2 + Math.random() * 5.8;
      }
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
    } else {
      this.lightningFlash = 0;
    }

    // 1. Update Sky Dome
    this.skyMesh.position.copy(cameraPos);
    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uSunDir.value.copy(this.sunDir);
    this.skyUniforms.uDayFactor.value = this.dayFactor;
    this.skyUniforms.uSunsetFactor.value = this.sunsetFactor;
    this.skyUniforms.uNightFactor.value = this.nightFactor;
    this.skyUniforms.uAuroraStrength.value = isSnow ? 1.0 : 0.0;
    this.skyUniforms.uRainFactor.value = isRain ? 1.0 : 0.0;
    this.skyUniforms.uSnowFactor.value = isSnow ? 1.0 : 0.0;
    this.skyUniforms.uVolcanoFactor.value = isVolcano ? 1.0 : 0.0;
    this.skyUniforms.uLightning.value = this.lightningFlash;

    // 2. Cohesive Fog & Atmosphere Colors (zero allocations!)
    const fogColor = this._blendRGB(c.fogOut, c.fogDay, this.dayFactor, c.fogSunset, this.sunsetFactor, c.fogNight, this.nightFactor);
    let fogDensity = 0.00054 * this.dayFactor + 0.00080 * this.sunsetFactor + 0.00032 * this.nightFactor;

    if (isRain) {
      fogColor.setHex(0x0d1522);
      fogDensity = 0.00115;
    } else if (isSnow) {
      fogColor.setHex(0x162436);
      fogDensity = 0.00125;
    } else if (isVolcano) {
      fogColor.setHex(0x3a1208);
      fogDensity = 0.00092;
    }

    this.scene.fog.color.copy(fogColor);
    this.scene.fog.density = fogDensity;

    // 3. Update Ocean / Molten Lava Ocean
    this.oceanUniforms.uTime.value = elapsed;
    this.oceanUniforms.uSunDir.value.copy(this.sunDir);
    this.oceanUniforms.uDayFactor.value = this.dayFactor;
    this.oceanUniforms.uSunsetFactor.value = this.sunsetFactor;
    this.oceanUniforms.uNightFactor.value = this.nightFactor;
    this.oceanUniforms.uSnowFactor.value = isSnow ? 1.0 : 0.0;
    this.oceanUniforms.uRainFactor.value = isRain ? 1.0 : 0.0;
    this.oceanUniforms.uVolcanoFactor.value = isVolcano ? 1.0 : 0.0;
    this.oceanUniforms.uFogColor.value.copy(fogColor);
    this.oceanUniforms.uFogDensity.value = fogDensity;

    c.skyHorizNight.setHex(isSnow ? 0x162c42 : (isRain ? 0x101a28 : 0x040a18));
    c.skyZenNight.setHex(isSnow ? 0x061022 : 0x01030a);
    this._blendRGB(this.oceanUniforms.uSkyHorizon.value, c.skyHorizDay, this.dayFactor, c.skyHorizSunset, this.sunsetFactor, c.skyHorizNight, this.nightFactor);
    this._blendRGB(this.oceanUniforms.uSkyZenith.value, c.skyZenDay, this.dayFactor, c.skyZenSunset, this.sunsetFactor, c.skyZenNight, this.nightFactor);

    // 4. Tight Directional Shadow Tracking & Hemisphere Lighting
    const activeDir = this.nightFactor > 0.65 ? this.moonDir : this.sunDir;
    this.sunLight.position.copy(playerPos).addScaledVector(activeDir, 110);
    this.sunLight.target.position.copy(playerPos);
    this.sunLight.target.updateMatrixWorld();

    if (isVolcano) {
      this.sunLight.color.setHex(0xff6b26);
      this.sunLight.intensity = 2.1 + Math.sin(elapsed * 3.1) * 0.25;
      this.hemiLight.color.setHex(0xff521c);
      this.hemiLight.groundColor.setHex(0x4a1208);
      this.hemiLight.intensity = 0.95;
    } else if (isSnow) {
      this.sunLight.color.setHex(0xb6dcff);
      this.sunLight.intensity = 1.15;
      this.hemiLight.color.setHex(0x5288b0);
      this.hemiLight.groundColor.setHex(0x3a4d62);
      this.hemiLight.intensity = 0.85;
    } else if (isRain) {
      this.sunLight.color.setHex(this.lightningFlash > 0.15 ? 0xd8ecff : 0x6288bc);
      this.sunLight.intensity = 0.72 + this.lightningFlash * 3.4;
      this.hemiLight.color.setHex(0x2c4466);
      this.hemiLight.groundColor.setHex(0x101824);
      this.hemiLight.intensity = 0.65 + this.lightningFlash * 1.1;
    } else {
      this._blendRGB(this.sunLight.color, c.sunDay, this.dayFactor, c.sunSunset, this.sunsetFactor, c.sunNight, this.nightFactor);
      this.sunLight.intensity = 2.9 * this.dayFactor + 2.2 * this.sunsetFactor + 0.84 * this.nightFactor;

      this._blendRGB(this.hemiLight.color, c.hemiDay, this.dayFactor, c.hemiSunset, this.sunsetFactor, c.hemiNight, this.nightFactor);
      this._blendRGB(this.hemiLight.groundColor, c.gndDay, this.dayFactor, c.gndSunset, this.sunsetFactor, c.gndNight, this.nightFactor);
      this.hemiLight.intensity = 0.85 * this.dayFactor + 0.65 * this.sunsetFactor + 0.56 * this.nightFactor;
    }

    // 5. Skyscrapers, Rooftop Beacons, Terrain & Palms Weather Reactivity
    const cityWindowGlow = this.nightFactor * 1.95 + this.sunsetFactor * 0.95;
    const envBoost = isVolcano ? 2.2 : (isRain ? 2.0 : 1.75);
    for (let i = 0; i < this.buildingNightMaterials.length; i++) {
      this.buildingNightMaterials[i].emissiveIntensity = cityWindowGlow;
      this.buildingNightMaterials[i].envMapIntensity = envBoost;
    }
    const neonGlow = 0.14 + this.nightFactor * 2.4 + this.sunsetFactor * 1.25;
    for (let i = 0; i < this.cityGlowMaterials.length; i++) {
      this.cityGlowMaterials[i].emissiveIntensity = neonGlow;
    }
    if (this.alleyHaloMat) {
      this.alleyHaloMat.uniforms.uOpacity.value = (this.nightFactor * 0.36 + this.sunsetFactor * 0.16) * (isVolcano ? 0.5 : 1.0);
    }
    // Blinking red aviation beacons on tower antennas
    for (let i = 0; i < this.beaconMaterials.length; i++) {
      const blink = Math.sin(elapsed * 3.4 + i * 2.1) > 0.15 ? 4.2 : 0.35;
      this.beaconMaterials[i].emissiveIntensity = blink;
    }

    // Bake static weather-reactive prop colors & visibility once per weather switch!
    if (weatherChanged) {
      if (this.roofMaterial) {
        this.roofMaterial.color.setHex(isSnow ? 0xdce9f7 : (isVolcano ? 0x261410 : 0x202732));
      }
      if (this.landMaterial) {
        this.landMaterial.color.setHex(isSnow ? 0xb4c8dc : (isVolcano ? 0x1d110e : 0x222a34));
      }
      if (this.sandMaterial) {
        this.sandMaterial.color.setHex(isSnow ? 0xd8e8f8 : (isVolcano ? 0x2e1712 : 0xcab68c));
      }
      this.palmShaderUniforms.uSnowAmount.value = isSnow ? 1.0 : 0.0;
      this.palmShaderUniforms.uVolcanoAmount.value = isVolcano ? 1.0 : 0.0;
      this.palmShaderUniforms.uRainAmount.value = isRain ? 1.0 : 0.0;
      if (this.palmFrondMat) {
        this.palmFrondMat.roughness = isRain ? 0.24 : (isSnow ? 0.72 : 0.58);
      }
      if (this.yachtGroup) this.yachtGroup.visible = !isVolcano;
      this.volcanoGroup.visible = isVolcano;
      this.rainLines.visible = isRain;
      this.snowPoints.visible = isSnow;
      this.emberPoints.visible = isVolcano;
    }

    // Luxury illuminated coastal yachts & animated stern wakes (hidden automatically in VOLCANO mode)
    this._updateCoastalYachts(elapsed, isVolcano);

    // Palm sway wind clock
    this.palmShaderUniforms.uWindTime.value = elapsed * (isRain ? 1.75 : (isSnow ? 1.45 : 1.0));

    // 6. Volcanic Horizon Peaks & Rising Plumes
    if (isVolcano) {
      const pulse = 0.85 + 0.22 * Math.sin(elapsed * 3.8);
      this.volcanoLavaMat.color.setRGB(3.2 * pulse, 0.95 * pulse, 0.15 * pulse);
      for (let i = 0; i < this.volcanoPlumes.length; i++) {
        const pl = this.volcanoPlumes[i];
        const cycle = (elapsed * 0.07 + pl.phase) % 1.0;
        pl.sprite.position.set(
          pl.baseX + Math.sin(elapsed * 0.4 + pl.phase * 6.0) * 28 + cycle * 45,
          pl.baseY + cycle * 210,
          pl.baseZ - cycle * 30
        );
        const s = 90 + cycle * 150;
        pl.sprite.scale.set(s, s * 0.85, 1);
        pl.sprite.material.opacity = Math.sin(cycle * Math.PI) * 0.52;
      }
    }

    if (isRain) {
      const posAttr = this.rainLines.geometry.attributes.position;
      const arr = posAttr.array;
      const fall = (elapsed * 52.0) % 38.0;
      const cx = cameraPos.x;
      const cy = cameraPos.y - 6.0;
      const cz = cameraPos.z;
      const count = this.rainSeeds.length / 3;
      for (let i = 0; i < count; i++) {
        const sx = this.rainSeeds[i * 3];
        const sy = ((this.rainSeeds[i * 3 + 1] - fall) % 38.0 + 38.0) % 38.0;
        const sz = this.rainSeeds[i * 3 + 2];
        const px = cx + sx;
        const py = cy + sy;
        const pz = cz + sz;
        const b = i * 6;
        arr[b] = px;
        arr[b + 1] = py;
        arr[b + 2] = pz;
        arr[b + 3] = px - 0.38;
        arr[b + 4] = py - 2.35;
        arr[b + 5] = pz + 0.62;
      }
      posAttr.needsUpdate = true;
    } else if (isSnow) {
      const posAttr = this.snowPoints.geometry.attributes.position;
      const arr = posAttr.array;
      const fall = (elapsed * 7.5) % 38.0;
      const cx = cameraPos.x;
      const cy = cameraPos.y - 5.0;
      const cz = cameraPos.z;
      const count = this.snowSeeds.length / 3;
      for (let i = 0; i < count; i++) {
        const sx = this.snowSeeds[i * 3] + Math.sin(elapsed * 1.6 + i) * 1.8;
        const sy = ((this.snowSeeds[i * 3 + 1] - fall) % 38.0 + 38.0) % 38.0;
        const sz = this.snowSeeds[i * 3 + 2] + Math.cos(elapsed * 1.3 + i * 0.7) * 1.8;
        arr[i * 3] = cx + sx;
        arr[i * 3 + 1] = cy + sy;
        arr[i * 3 + 2] = cz + sz;
      }
      posAttr.needsUpdate = true;
    } else if (isVolcano) {
      const posAttr = this.emberPoints.geometry.attributes.position;
      const arr = posAttr.array;
      const drift = (elapsed * 5.2) % 36.0;
      const cx = cameraPos.x;
      const cy = cameraPos.y - 5.0;
      const cz = cameraPos.z;
      const count = this.emberSeeds.length / 3;
      for (let i = 0; i < count; i++) {
        const sx = this.emberSeeds[i * 3] + Math.sin(elapsed * 1.8 + i * 1.3) * 2.4;
        const sy = ((this.emberSeeds[i * 3 + 1] - drift) % 36.0 + 36.0) % 36.0;
        const sz = this.emberSeeds[i * 3 + 2] + Math.cos(elapsed * 1.5 + i) * 2.4;
        arr[i * 3] = cx + sx;
        arr[i * 3 + 1] = cy + sy;
        arr[i * 3 + 2] = cz + sz;
      }
      posAttr.needsUpdate = true;
    }

    // 8. Update track streetlamps, curbs, bridge cables & wet asphalt
    this.track.updateTimeOfDay(this.nightFactor, this.sunsetFactor, mode, elapsed);
  }
}
