import * as THREE from 'three';
import { CoastalTrack } from './track.js';
import { MirrorPuddleSystem } from './puddles.js';
import { CoastalEnvironment } from './environment.js';
import { HyperSupercar, SUPERCAR_PAINTS } from './car.js';
import { VehiclePhysics, PoliceChaseManager, RaceManager, TaxiModeManager, TrafficManager } from './physics.js';
import { CinematicPostPipeline, RacingVFXSystem } from './vfx.js';
import { RacingAudioEngine } from './audio.js';
import { installNAPMultiplayerBridge } from './bridge.js';

class ApexHorizonGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.started = false;
    this.paused = false;
    this.gameMode = 'race'; // 'race' | 'chase' | 'taxi'
    this.cameraMode = 'chase'; // 'chase' | 'hood' | 'cinematic'
    this.graphicsPreset = 'ultra_max'; // 'lite' | 'high' | 'ultra' | 'ultra_max'
    this.tiltEnabled = false;
    this.tiltSteer = 0;

    // Input state (simultaneous multi-touch + keyboard + optional tilt)
    this.keys = new Set();
    this.touchInput = { left: false, right: false, gas: false, brake: false, nitro: false };

    // Camera physics state & reusable scratch vectors (zero per-frame GC allocations)
    this.camPos = new THREE.Vector3(0, 12, 265);
    this.camLookAt = new THREE.Vector3(0, 8, 240);
    this.camShake = 0;
    this.camRoll = 0;
    this.camFov = 60;
    this.showcaseAngle = 0;
    this._camV1 = new THREE.Vector3();
    this._camV2 = new THREE.Vector3();
    this._camV3 = new THREE.Vector3();
    this._camSafePt = new THREE.Vector3();
    this._sunV3 = new THREE.Vector3();
    this._sunV2 = new THREE.Vector2();
    this._sunParams = { sunScreen: this._sunV2, sunFlareVis: 0, godRayStrength: 0 };
    this._inputBuf = { steer: 0, gas: false, brake: false, nitro: false };
    this._zeroInput = { steer: 0, gas: false, brake: false, nitro: false };
    this._bridgePacket = {
      x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1,
      speedKmh: 0, steer: 0, braking: false, nitro: false, sirens: false, trackS: 0,
    };
    this._carVisParams = {
      forwardSpeed: 0, speedKmh: 0, steerAngle: 0, braking: false, driftSlip: 0,
      nitroActive: false, grounded: true, suspensionHeave: 0, pitchAngle: 0,
      rollAngle: 0, inTunnel: false, darkness: 1, weatherMode: 'night',
    };
    this._audioParams = {
      rpmNorm: 0, gear: 1, speedKmh: 0, throttle: 0, nitroActive: false,
      driftSlip: 0, grounded: true, inTunnel: false, onCurb: false,
      policeActive: false, nearestCopDist: 999, nearestCopApproachSpeed: 0,
      wantedLevel: 0, bustProgress: 0, paused: true,
    };
    this._postParams = {
      elapsed: 0, bloomThreshold: 0.85, bloomStrength: 0.5, godRayStrength: 0,
      motionBlur: 0, speedLines: 0, heatShimmer: 0, exposure: 1.08,
      sunScreen: this._sunV2, sunFlareVis: 0, sunsetFactor: 0, bustRed: 0,
    };

    // Remote multiplayer cars rendered when NAPMultiplayerBridge connects peers
    this.remoteCars = new Map();

    // Environment reflection update cadence
    this.envUpdateTimer = 0;
    this.envUpdateInterval = 0.8;

    // Optional debug freeze state (only active when ?freeze=1 is explicitly supplied in URL)
    this._debugFrozen = false;
    this._debugFreezeFramesLeft = 0;
    this._debugCamOverride = null;

    this._initRenderer();
    this._initWorld();
    this._initMinimap();
    this._initBridge();
    this._bindControls();
    this._bindUI();
    this.setGraphicsPreset('ultra_max');
    this.env.update(0, 0, this.camera.position, this.physics.pos);
    this._updateEnvironmentMap();
    this._applyDebugParams();

    this.lastTime = performance.now();
    this.elapsed = 0;
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.isSoftwareRenderer = false;
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        const rend = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
        this.isSoftwareRenderer = /swiftshader|llvmpipe|software|mesa offscreen/i.test(rend);
      }
    } catch {}
    this.needsPausedRender = true;
    this.renderer.setPixelRatio(this.isSoftwareRenderer ? 0.85 : Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy() || 4);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / Math.max(1, window.innerHeight), 0.25, 2500);

    // High-Res Pre-filtered PMREM Environment Reflection Maps (Night / Rain / Snow / Volcano / Day / Sunset)
    const pmremGen = new THREE.PMREMGenerator(this.renderer);
    pmremGen.compileEquirectangularShader();
    this.envMaps = {};
    for (const mood of ['night', 'rain', 'snow', 'volcano', 'day', 'sunset']) {
      const equirect = this._createProceduralEnvMap(mood);
      const pmremRT = pmremGen.fromEquirectangular(equirect);
      this.envMaps[mood] = pmremRT.texture;
      equirect.dispose();
    }
    pmremGen.dispose();
    this.activeEnvKey = null;

    // Cinematic HDR Selective Bloom + Volumetric God Rays + ACES + Radial Motion Blur + Heat Shimmer + Lens Flare
    const rw = Math.floor(window.innerWidth * this.renderer.getPixelRatio());
    const rh = Math.floor(window.innerHeight * this.renderer.getPixelRatio());
    this.post = new CinematicPostPipeline(this.renderer, rw, rh);

    window.addEventListener('resize', () => this._onResize());
  }

  _createProceduralEnvMap(mood) {
    const w = this.isSoftwareRenderer ? 512 : 1024;
    const h = this.isSoftwareRenderer ? 256 : 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (mood === 'day') {
      grad.addColorStop(0.0, '#0a44b8');
      grad.addColorStop(0.28, '#429ef5');
      grad.addColorStop(0.47, '#daf2ff');
      grad.addColorStop(0.51, '#125a72');
      grad.addColorStop(0.74, '#18202c');
      grad.addColorStop(1.0, '#090c12');
    } else if (mood === 'sunset') {
      grad.addColorStop(0.0, '#181c4e');
      grad.addColorStop(0.28, '#963b56');
      grad.addColorStop(0.47, '#ffa44a');
      grad.addColorStop(0.51, '#583032');
      grad.addColorStop(0.75, '#181620');
      grad.addColorStop(1.0, '#0a0910');
    } else if (mood === 'volcano') {
      grad.addColorStop(0.0, '#140404');
      grad.addColorStop(0.26, '#641408');
      grad.addColorStop(0.47, '#ff6218');
      grad.addColorStop(0.52, '#ff982c');
      grad.addColorStop(0.72, '#4e1206');
      grad.addColorStop(1.0, '#120403');
    } else if (mood === 'snow') {
      grad.addColorStop(0.0, '#030918');
      grad.addColorStop(0.24, '#0f3650');
      grad.addColorStop(0.46, '#386c92');
      grad.addColorStop(0.52, '#4d6a84');
      grad.addColorStop(0.76, '#1a2430');
      grad.addColorStop(1.0, '#0b1018');
    } else if (mood === 'rain') {
      grad.addColorStop(0.0, '#050a14');
      grad.addColorStop(0.28, '#122036');
      grad.addColorStop(0.47, '#2a405c');
      grad.addColorStop(0.52, '#182438');
      grad.addColorStop(0.76, '#0a0f18');
      grad.addColorStop(1.0, '#04060a');
    } else {
      // High-contrast crisp starry night reflections for clearcoat paint & skyscraper curtain walls
      grad.addColorStop(0.0, '#02050e');
      grad.addColorStop(0.26, '#071128');
      grad.addColorStop(0.46, '#162a4c');
      grad.addColorStop(0.51, '#121d30');
      grad.addColorStop(0.75, '#080b12');
      grad.addColorStop(1.0, '#04060a');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (mood === 'day' || mood === 'sunset') {
      const sx = mood === 'day' ? w * 0.65 : w * 0.72;
      const sy = mood === 'day' ? h * 0.28 : h * 0.43;
      const sunGrad = ctx.createRadialGradient(sx, sy, 3, sx, sy, 74);
      sunGrad.addColorStop(0, mood === 'day' ? 'rgba(255,255,248,1.0)' : 'rgba(255,242,190,1.0)');
      sunGrad.addColorStop(0.28, mood === 'day' ? 'rgba(255,244,210,0.74)' : 'rgba(255,158,68,0.76)');
      sunGrad.addColorStop(1, 'rgba(255,220,160,0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, h * 0.62);

      ctx.fillStyle = mood === 'day' ? 'rgba(255,255,255,0.44)' : 'rgba(255,204,138,0.44)';
      ctx.fillRect(0, h * 0.465, w, 10);
    } else if (mood === 'volcano') {
      ctx.fillStyle = 'rgba(255, 146, 40, 0.88)';
      ctx.fillRect(0, h * 0.468, w, 16);
      for (let x = 0; x < w; x += 12) {
        const bh = 10 + ((x * 23) % 28);
        ctx.fillStyle = x % 24 === 0 ? 'rgba(255, 205, 82, 0.92)' : 'rgba(255, 84, 24, 0.78)';
        ctx.fillRect(x, h * 0.49 - bh, 6, bh);
      }
    } else {
      if (mood === 'snow') {
        const aurGrad = ctx.createLinearGradient(0, h * 0.14, w, h * 0.34);
        aurGrad.addColorStop(0, 'rgba(38, 228, 158, 0.56)');
        aurGrad.addColorStop(0.5, 'rgba(54, 204, 255, 0.62)');
        aurGrad.addColorStop(1, 'rgba(124, 96, 242, 0.46)');
        ctx.fillStyle = aurGrad;
        ctx.fillRect(0, h * 0.19, w, 24);
      } else {
        // Bright crisp silver moonlight hotspot + specular sky sheen for clearcoat car curves
        const moonGrad = ctx.createRadialGradient(w * 0.68, h * 0.24, 2, w * 0.68, h * 0.24, 52);
        moonGrad.addColorStop(0, 'rgba(246, 250, 255, 1.0)');
        moonGrad.addColorStop(0.32, 'rgba(166, 208, 255, 0.62)');
        moonGrad.addColorStop(1, 'rgba(100, 140, 220, 0)');
        ctx.fillStyle = moonGrad;
        ctx.fillRect(0, 0, w, h * 0.55);
      }

      // Crisp pinpoint stars + subtle overhead studio-like specular catchlight band for curved bodywork
      ctx.fillStyle = 'rgba(240, 248, 255, 0.95)';
      for (let i = 0; i < 180; i++) {
        const px = ((i * 197) % w);
        const py = ((i * 89) % Math.floor(h * 0.44));
        ctx.fillRect(px, py, 1.6, 1.6);
      }

      // High-contrast waterfront city skyscraper window & highway LED reflection strips along horizon
      ctx.fillStyle = 'rgba(195, 224, 255, 0.18)';
      ctx.fillRect(0, h * 0.468, w, 6);
      for (let x = 0; x < w; x += 8) {
        const bh = 9 + ((x * 17) % 26);
        ctx.fillStyle = x % 16 === 0 ? 'rgba(255, 220, 138, 0.92)' : 'rgba(160, 224, 255, 0.72)';
        ctx.fillRect(x, h * 0.486 - bh, 4, bh);
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.needsUpdate = true;
    return tex;
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    this.post.resize(Math.floor(w * pr), Math.floor(h * pr));
    if (this.puddles) this.puddles.setQuality(this.graphicsPreset, this.isSoftwareRenderer, w, h);
  }

  _initWorld() {
    this.audio = new RacingAudioEngine();
    this.track = new CoastalTrack(this.scene, this.maxAniso);
    this.puddles = new MirrorPuddleSystem(this.scene, this.track);
    this.env = new CoastalEnvironment(this.scene, this.track, this.maxAniso);
    this.supercar = new HyperSupercar('obsidian');
    this.scene.add(this.supercar.root);

    this.vfx = new RacingVFXSystem(this.scene);
    // Skip camera-space weather streaks/flakes/embers & tiny VFX quads during planar reflector pass
    // (sky, moon/sun, city skyline, streetlights, bridge, cars & taillights stay 100% reflected)
    this.puddles.setReflectionSkipObjects([
      this.env.rainLines,
      this.env.snowPoints,
      this.env.emberPoints,
      this.vfx.group,
    ]);

    this._sparkPos = new THREE.Vector3();
    this._sparkUp = new THREE.Vector3(0, 1, 0);

    this.physics = new VehiclePhysics(this.track, this.supercar, {
      onLanding: (impactVel, jumpDist) => {
        this.camShake = Math.min(1.0, this.camShake + impactVel * 0.045);
        this.audio.triggerImpact(Math.min(1, impactVel / 18), false);
        if (impactVel > 9) this._haptic(20);
        if (impactVel > 11) {
          this._sparkPos.copy(this.physics.pos);
          this._sparkPos.y += 0.2;
          this.vfx.emitSparks(this._sparkPos, this.physics.vel, this._sparkUp, 12, this.physics.pos.y + 0.04);
        }
        if (jumpDist > 20) {
          this.showToast(`AIRTIME ${Math.round(jumpDist)}M • +${Math.round(jumpDist * 15)}`);
        }
      },
      onBoostPad: () => {
        this.audio.triggerBoostPad();
        this._haptic(24);
        this.camShake = Math.min(1.0, this.camShake + 0.16);
        this.showToast('BOOST PAD! +N2O', '#45f0ff');
      },
      onWallScrape: (side, speed, hardHit = false) => {
        this.camShake = Math.max(this.camShake, Math.min(hardHit ? 0.52 : 0.40, speed * (hardHit ? 0.007 : 0.004)));
        if (this.taxi) this.taxi.notifyScrape();
        if (hardHit) {
          this.audio.triggerImpact(0.55, true);
          this._haptic(26);
          this._sparkPos.set(side * 1.05, 0.48, 0.1).applyQuaternion(this.physics.worldQuat).add(this.physics.pos);
          this.vfx.emitSparks(this._sparkPos, this.physics.vel, this._sparkUp, 14, this.physics.pos.y + 0.06);
        } else if (Math.random() < 0.25) {
          this.audio.triggerImpact(0.28, true);
          this._haptic(14);
        }
      },
      onLapComplete: (completedLap, lapTime, bestTime) => {
        const fmt = this._formatTime(lapTime);
        const tag = lapTime <= bestTime + 0.01 ? 'NEW BEST!' : `LAP ${completedLap + 1}`;
        this.showToast(`${tag} • ${fmt}`);
      },
    });

    this.police = new PoliceChaseManager(this.scene, this.track, {
      onWantedChange: (lvl) => {
        this._haptic(22);
        this.showToast(`WANTED LEVEL ${'★'.repeat(lvl)}`, '#ff4848');
      },
      onTakedown: (count, pos) => {
        this.camShake = Math.min(1.0, this.camShake + 0.55);
        this.audio.triggerImpact(0.92, true);
        this._haptic(35);
        this._sparkPos.copy(pos);
        this._sparkPos.y += 0.6;
        this.vfx.emitSparks(this._sparkPos, this.physics.vel, this._sparkUp, 20, pos.y + 0.05);
        this.showToast(`INTERCEPTOR TAKEDOWN #${count} • +500`, '#45dcff');
      },
      onPoliceCollision: (pos, isRoadblock) => {
        this.camShake = Math.min(1.0, this.camShake + (isRoadblock ? 0.65 : 0.32));
        this.audio.triggerImpact(isRoadblock ? 0.85 : 0.5, true);
        this._haptic(28);
        this._sparkPos.copy(pos);
        this._sparkPos.y += 0.5;
        this.vfx.emitSparks(this._sparkPos, this.physics.vel, this._sparkUp, 12, pos.y + 0.05);
      },
      onRoadblockEvaded: () => {
        this.showToast('ROADBLOCK EVADED • +350', '#ffcf68');
      },
      onPursuitEvaded: () => {
        this.showToast('PURSUIT EVADED!', '#45dcff');
      },
      onBusted: () => {
        this._haptic(45);
        this.showToast('BUSTED! RESETTING PURSUIT...', '#ff3842');
        setTimeout(() => {
          this.physics.resetToStart();
          this.police.reset(this.physics.trackU);
          if (this.traffic) this.traffic.reset(this.physics.trackU);
          if (this.vfx) this.vfx.clearTransient();
        }, 2000);
      },
    });

    this.race = new RaceManager(this.scene, this.track, {
      onCheckpoint: (cpIdx, raceTime, pos) => {
        this.showToast(`CHECKPOINT ${cpIdx}/3 • P${pos}/${this.race.totalRacers} • ${this._formatTime(raceTime)}`, '#ffdc82');
      },
      onOvertake: (newPos, passedName) => {
        this.audio.triggerOvertake();
        this._haptic(20);
        this.showToast(`OVERTAKE! P${newPos}/${this.race.totalRacers} • PASSED ${passedName}`, '#45e0ff');
      },
      onRaceFinish: (pos, totalTime, bestLap, standings) => {
        this._showPodium(pos, totalTime, bestLap, standings);
      },
      onRivalCollision: (pos) => {
        this.camShake = Math.min(1.0, this.camShake + 0.28);
        this.audio.triggerImpact(0.42, true);
        this._haptic(24);
        this._sparkPos.copy(pos);
        this._sparkPos.y += 0.48;
        this.vfx.emitSparks(this._sparkPos, this.physics.vel, this._sparkUp, 10, pos.y + 0.05);
      },
    });
    this.race.syncPlayerPaint(this.supercar.currentPaint);
    this.race.setModeActive(this.gameMode === 'race');
    this.police.setModeActive(this.gameMode === 'chase');

    this.taxi = new TaxiModeManager(this.scene, this.track, {
      onDoorThud: (isBoarding) => {
        this.audio.triggerTaxiDoor(isBoarding);
        this._haptic(18);
      },
      onTripStart: (destName, timerSec, estFare, wonFirst) => {
        const firstTag = wonFirst ? 'FIRST PICKUP +$150 • ' : '';
        this.showToast(`${firstTag}DEST: ${destName} • ${timerSec}S • EST $${estFare}`, '#46ff98');
      },
      onDropoff: (pay) => {
        const bonuses = [];
        if (pay.firstPickupBonus > 0) bonuses.push('FIRST PICKUP +$150');
        if (pay.noScratchBonus > 0) bonuses.push('NO SCRATCH +$150');
        if (pay.fastDeliveryBonus > 0) bonuses.push(`FAST DELIVERY +$${pay.fastDeliveryBonus}`);
        const extra = bonuses.length > 0 ? ` • ${bonuses.join(' • ')}` : '';
        this.showToast(`${pay.destName} • +$${pay.totalEarned} (×${pay.usedCombo})${extra}`, '#ffdc82');
      },
      onRivalStoleFare: (rivalName) => {
        this._haptic(25);
        this.showToast(`${rivalName} CLAIMED VIP! NEW PICKUP AHEAD`, '#ff9444');
      },
      onSlowDownHint: (msg) => {
        this.showToast(msg, '#ffcf68');
      },
      onFareExpired: () => {
        this.showToast('FARE TIME EXPIRED • NEXT PICKUP!', '#ff5c5c');
      },
    });
    this.taxi.setModeActive(this.gameMode === 'taxi', this.physics.trackU);

    // Sparse single-lane highway traffic (6 widely-spaced cars on outer lanes -> always ≥2 clear lanes + NEAR MISS! +N2O)
    this.traffic = new TrafficManager(this.scene, this.track, {
      onNearMiss: (_pos, combo = 1, pts = 150) => {
        this.audio.triggerNearMiss();
        this._haptic(22);
        const label = combo > 1 ? `NEAR MISS ×${combo}! +N2O • +${pts}` : `NEAR MISS! +N2O • +${pts}`;
        this.showToast(label, '#45f0ff');
      },
      onTrafficCollision: (pos) => {
        this.camShake = Math.min(1.0, this.camShake + 0.44);
        this.audio.triggerImpact(0.62, true);
        this._haptic(32);
        if (this.taxi) this.taxi.notifyScrape();
        this._sparkPos.copy(pos);
        this._sparkPos.y += 0.48;
        this.vfx.emitSparks(this._sparkPos, this.physics.vel, this._sparkUp, 14, pos.y + 0.05);
      },
    });

    // Position camera cleanly behind car on boot
    this._snapCameraBehindCar();
  }

  _haptic(ms = 20) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {}
  }

  _initMinimap() {
    this.minimapCanvas = document.getElementById('hud-minimap');
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;
    if (!this.track || !this.track.frames) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    this._mapPoints = [];
    for (let i = 0; i < this.track.frames.length; i += 4) {
      const p = this.track.frames[i].pos;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
      this._mapPoints.push({ x: p.x, z: p.z });
    }
    this._mapBounds = {
      minX,
      maxX,
      minZ,
      maxZ,
      span: Math.max(maxX - minX, maxZ - minZ, 1),
      cx: (minX + maxX) * 0.5,
      cz: (minZ + maxZ) * 0.5,
    };
  }

  _renderMinimap() {
    const ctx = this.minimapCtx;
    const b = this._mapBounds;
    if (!ctx || !b || !this._mapPoints) return;

    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    const pad = 14;
    const scale = (Math.min(W, H) - pad * 2) / b.span;
    const toX = (wx) => W * 0.5 + (wx - b.cx) * scale;
    const toY = (wz) => H * 0.5 + (wz - b.cz) * scale;

    ctx.clearRect(0, 0, W, H);

    // 1. Track loop outline
    ctx.beginPath();
    for (let i = 0; i < this._mapPoints.length; i++) {
      const pt = this._mapPoints[i];
      const mx = toX(pt.x);
      const my = toY(pt.z);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(220, 232, 248, 0.34)';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 224, 138, 0.52)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 2. Mode entities (Rivals / Police / Taxi Pickup + 2 Rival Taxis)
    if (this.gameMode === 'race' && this.race.active) {
      const dotCols = { rosso: '#ff3848', sapphire: '#3890ff', emerald: '#24d884', carbon: '#8c99ad', silver: '#e8eff8', gold: '#ffd65a' };
      for (const r of this.race.rivals) {
        if (!r.model.root.visible) continue;
        ctx.fillStyle = dotCols[r.paint] || '#ffffff';
        ctx.beginPath();
        ctx.arc(toX(r.pos.x), toY(r.pos.z), 3.0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.gameMode === 'chase' && this.police.active) {
      const strobeRed = Math.floor(this.elapsed * 8) % 2 === 0;
      for (const u of this.police.units) {
        if (!u.active) continue;
        ctx.fillStyle = strobeRed ? '#ff2c3c' : '#2c8eff';
        ctx.beginPath();
        ctx.arc(toX(u.pos.x), toY(u.pos.z), 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.gameMode === 'taxi' && this.taxi.active) {
      // Draw 2 AI Rival Taxis racing toward the VIP pickup bay!
      for (const rt of this.taxi.rivalTaxis) {
        if (!rt.active) continue;
        ctx.fillStyle = '#ff9824';
        ctx.strokeStyle = '#080c14';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(toX(rt.pos.x), toY(rt.pos.z), 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      const tx = toX(this.taxi.targetPos.x);
      const ty = toY(this.taxi.targetPos.z);
      const pinCol = (this.taxi.phase === 'pickup' || this.taxi.phase === 'boarding') ? '#28ff84' : '#ffd246';
      ctx.strokeStyle = pinCol;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(tx, ty, 5.5 + Math.sin(this.elapsed * 6) * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pinCol;
      ctx.beginPath();
      ctx.arc(tx, ty, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Player directional arrow
    const px = toX(this.physics.pos.x);
    const py = toY(this.physics.pos.z);
    const fwdX = -Math.sin(this.physics.heading);
    const fwdZ = -Math.cos(this.physics.heading);
    const ang = Math.atan2(fwdZ, fwdX);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = '#ffe278';
    ctx.strokeStyle = '#0a0e16';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(6.2, 0);
    ctx.lineTo(-4.4, -4.0);
    ctx.lineTo(-2.4, 0);
    ctx.lineTo(-4.4, 4.0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _initBridge() {
    this.bridge = installNAPMultiplayerBridge({
      onPeerConnected: (endpointId, peer) => {
        if (!this.remoteCars.has(endpointId)) {
          const remoteCar = new HyperSupercar(peer.paint || 'rosso', { isAI: true });
          this.scene.add(remoteCar.root);
          this.remoteCars.set(endpointId, {
            car: remoteCar,
            targetPos: new THREE.Vector3(),
            targetQuat: new THREE.Quaternion(),
          });
        }
        this.showToast(`PEER CONNECTED • ${endpointId.slice(0, 6).toUpperCase()}`, '#45dcff');
        this._refreshBridgeUI();
      },
      onRemoteState: (endpointId, pkt) => {
        const entry = this.remoteCars.get(endpointId);
        if (!entry || !pkt.p || !pkt.q) return;
        entry.targetPos.set(pkt.p[0], pkt.p[1], pkt.p[2]);
        entry.targetQuat.set(pkt.q[0], pkt.q[1], pkt.q[2], pkt.q[3]);
      },
      onPeerDisconnected: (endpointId) => {
        const entry = this.remoteCars.get(endpointId);
        if (entry) {
          this.scene.remove(entry.car.root);
          this.remoteCars.delete(endpointId);
        }
        this._refreshBridgeUI();
      },
      onDisconnected: () => {
        for (const entry of this.remoteCars.values()) {
          this.scene.remove(entry.car.root);
        }
        this.remoteCars.clear();
        this._refreshBridgeUI();
      },
    });
  }

  _updateEnvironmentMap() {
    if (!this.env || !this.envMaps) return;
    const targetKey = this.env.getEnvMapKey();
    if (targetKey !== this.activeEnvKey && this.envMaps[targetKey]) {
      this.activeEnvKey = targetKey;
      this.scene.environment = this.envMaps[targetKey];
      if (this.puddles) this.puddles.invalidateReflection();
    }
  }

  setGraphicsPreset(preset) {
    this.graphicsPreset = preset;
    const dpr = window.devicePixelRatio || 1;
    const cap = this.isSoftwareRenderer ? 0.85 : 1.5;
    if (preset === 'lite') {
      this.renderer.setPixelRatio(Math.min(dpr, 0.95, cap));
      this.renderer.shadowMap.enabled = false;
      this.envUpdateInterval = 6.0;
    } else if (preset === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.15, cap));
      this.renderer.shadowMap.enabled = !this.isSoftwareRenderer;
      this.envUpdateInterval = 2.8;
    } else if (preset === 'ultra') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.35, cap));
      this.renderer.shadowMap.enabled = !this.isSoftwareRenderer;
      this.envUpdateInterval = 1.5;
    } else {
      // ULTRA MAX (default): sharp 1.5 DPR, 1024 PCFShadowMap, 0.25x bloom, sleek glossy reflections -> buttery 60 FPS!
      this.renderer.setPixelRatio(Math.min(dpr, 1.5, cap));
      this.renderer.shadowMap.enabled = !this.isSoftwareRenderer;
      this.envUpdateInterval = 1.1;
    }
    if (this.supercar && this.supercar.paintMaterial) {
      this.supercar.paintMaterial.envMapIntensity = preset === 'ultra_max' ? 1.78 : (preset === 'ultra' ? 1.62 : 1.40);
    }
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    this.post.setQuality(preset, Math.floor(w * pr), Math.floor(h * pr));
    if (this.puddles) this.puddles.setQuality(preset, this.isSoftwareRenderer, w, h);
    if (this.env && this.env.setQualityPreset) this.env.setQualityPreset(preset);
    this.needsPausedRender = true;
    this._syncSettingsHighlights();
  }

  _cancelRaceCountdown() {
    this.raceCountdown = 0;
    this._lastCountdownStep = -1;
    if (this.race) this.race.countdownActive = false;
    const el = document.getElementById('race-countdown');
    if (el) el.classList.remove('show', 'go');
  }

  _startRaceCountdown() {
    if (this.gameMode !== 'race' || !this.started) {
      this._cancelRaceCountdown();
      return;
    }
    this.raceCountdown = 2.75; // 3 -> 2 -> 1 -> GO!
    this._lastCountdownStep = -1;
    if (this.race) this.race.countdownActive = true;
  }

  _updateRaceCountdown(dt) {
    if (!this.raceCountdown || this.raceCountdown <= 0) return;
    const el = document.getElementById('race-countdown');
    this.raceCountdown -= dt;
    if (this.raceCountdown > 0.35) {
      const step = Math.ceil((this.raceCountdown - 0.35) / 0.8); // 3, 2, 1
      if (step !== this._lastCountdownStep && step >= 1 && step <= 3) {
        this._lastCountdownStep = step;
        this.audio.triggerCountdownBeep(false);
        if (el) {
          el.textContent = String(step);
          el.classList.remove('go');
          el.classList.add('show');
        }
      }
      if (this.race) this.race.countdownActive = true;
    } else if (this.raceCountdown > 0) {
      if (this._lastCountdownStep !== 0) {
        this._lastCountdownStep = 0;
        this.audio.triggerCountdownBeep(true);
        if (this.race) this.race.countdownActive = false;
        if (el) {
          el.textContent = 'GO!';
          el.classList.add('show', 'go');
        }
      }
    } else {
      this._cancelRaceCountdown();
    }
  }

  _hidePodium() {
    const modal = document.getElementById('podium-modal');
    if (modal) modal.classList.remove('open');
  }

  _showPodium(pos, totalTime, bestLap, standings) {
    const modal = document.getElementById('podium-modal');
    const titleEl = document.getElementById('podium-title');
    const summaryEl = document.getElementById('podium-summary');
    const listEl = document.getElementById('podium-list');
    if (!modal || !listEl) return;

    const ordinals = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH'];
    const ord = ordinals[Math.max(0, Math.min(5, pos - 1))] || `${pos}TH`;
    const tag = pos === 1 ? 'VICTORY' : (pos <= 3 ? 'PODIUM FINISH' : 'RACE COMPLETE');
    if (titleEl) titleEl.textContent = `${ord} PLACE • ${tag}`;
    const bestStr = Number.isFinite(bestLap) && bestLap > 0 && bestLap < 9999 ? this._formatTime(bestLap) : '--:--.--';
    if (summaryEl) summaryEl.textContent = `TOTAL ${this._formatTime(totalTime)} • BEST LAP ${bestStr}`;

    const paintDots = {
      gold: '#e8be58',
      rosso: '#e62234',
      sapphire: '#2e7fff',
      emerald: '#1bc478',
      carbon: '#39414f',
      silver: '#dbe4ef',
    };

    listEl.innerHTML = '';
    standings.forEach((entry, idx) => {
      const rank = idx + 1;
      const row = document.createElement('div');
      row.className = `podium-row${entry.isPlayer ? ' is-player' : ''}`;
      const timeStr = entry.finishTime !== null ? this._formatTime(entry.finishTime) : '--:--.--';
      const dotColor = paintDots[entry.paint] || '#e8be58';
      row.innerHTML = `<div class="podium-left"><span class="podium-rank r${rank}">${rank}</span><span class="podium-dot" style="background:${dotColor}"></span><span>${entry.name}</span></div><span class="podium-time">${timeStr}</span>`;
      listEl.appendChild(row);
    });

    modal.classList.add('open');
    this.needsPausedRender = true;
  }

  setGameMode(mode, resetPositions = false) {
    const normalized = mode === 'chase' ? 'chase' : (mode === 'taxi' ? 'taxi' : 'race');
    const modeChanged = this.gameMode !== normalized;
    this.gameMode = normalized;
    this._hidePodium();
    this._cancelRaceCountdown();
    this._clearToast();
    if (this.vfx) this.vfx.clearTransient();
    if (this.supercar) {
      this.supercar.setPassengerDoorOpen(0);
      this.supercar.backfireTimer = 0;
    }

    const isRace = normalized === 'race';
    const isChase = normalized === 'chase';
    const isTaxi = normalized === 'taxi';
    this.police.setModeActive(isChase);
    this.race.setModeActive(isRace);
    if (this.taxi) this.taxi.setModeActive(isTaxi, this.physics.trackU);

    if (resetPositions || (modeChanged && this.started)) {
      this.physics.resetToStart();
      if (this.traffic) this.traffic.reset(this.physics.trackU);
      if (isRace) {
        this.race.reset(this.physics.trackU);
        if (this.started && !this._skipCountdown) this._startRaceCountdown();
      } else if (isChase) {
        this.police.reset(this.physics.trackU);
      } else if (this.taxi) {
        this.taxi.reset(this.physics.trackU);
      }
      this._snapCameraBehindCar();
    } else if (isRace) {
      this.race.reset(this.physics.trackU);
    }

    const raceEl = document.getElementById('hud-race');
    const wantedEl = document.getElementById('hud-wanted');
    const taxiEl = document.getElementById('hud-taxi');
    if (raceEl) raceEl.style.display = isRace ? 'flex' : 'none';
    if (wantedEl) wantedEl.style.display = isChase ? 'flex' : 'none';
    if (taxiEl) taxiEl.style.display = isTaxi ? 'flex' : 'none';

    const modeBtn = document.getElementById('btn-mode');
    const modeLbl = document.getElementById('btn-mode-label');
    if (modeLbl) modeLbl.textContent = isRace ? 'RACE' : (isChase ? 'CHASE' : 'TAXI');
    if (modeBtn) {
      modeBtn.classList.toggle('chase-active', isChase);
      modeBtn.classList.toggle('taxi-active', isTaxi);
    }

    const startBtn = document.getElementById('btn-start-drive');
    if (startBtn) startBtn.textContent = isRace ? 'RACE' : (isTaxi ? 'TAXI' : 'DRIVE');

    this._syncSettingsHighlights();
  }

  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
    const muted = this.audio.muted;
    const muteBtn = document.getElementById('btn-toggle-audio');
    if (muteBtn) {
      muteBtn.textContent = muted ? 'AUDIO: MUTED' : 'AUDIO: ON';
      muteBtn.classList.toggle('selected', !muted);
    }
    const topBtn = document.getElementById('btn-mute-top');
    const topLbl = document.getElementById('btn-mute-label');
    if (topLbl) topLbl.textContent = muted ? 'MUTE' : 'SFX';
    if (topBtn) topBtn.classList.toggle('muted-state', muted);
  }

  _applyDebugParams() {
    if (typeof window === 'undefined' || !window.location || !window.location.search) return;
    const qs = new URLSearchParams(window.location.search);
    if (!qs.toString()) return;

    const quality = qs.get('quality');
    if (quality && ['lite', 'high', 'ultra', 'ultra_max'].includes(quality)) {
      this.setGraphicsPreset(quality);
    }

    const paint = qs.get('paint');
    if (paint && SUPERCAR_PAINTS[paint]) {
      this.supercar.setPaint(paint);
      this.race.syncPlayerPaint(paint);
    }

    const time = qs.get('weather') || qs.get('time');
    if (time && ['night', 'rain', 'snow', 'volcano', 'auto', 'day', 'sunset', 'clock'].includes(time)) {
      this.env.setWeatherMode(time);
      if (qs.has('hour')) {
        const hr = parseFloat(qs.get('hour'));
        if (Number.isFinite(hr)) this.env.timeOfDay = hr;
      }
      this.env.update(0, 0, this.camera.position, this.physics.pos);
      this._updateEnvironmentMap();
    }

    const mode = qs.get('mode');
    if (mode && ['race', 'chase', 'taxi'].includes(mode)) {
      this.setGameMode(mode);
    }

    if (qs.get('start') === '1' || qs.has('u') || qs.has('drive') || qs.has('cam') || qs.get('podium') === '1') {
      if (qs.has('u') || qs.has('drive') || qs.get('freeze') === '1' || qs.get('podium') === '1') {
        this._skipCountdown = true;
      }
      this.startGame();
      this._skipCountdown = false;
      const ov = document.getElementById('launch-overlay');
      if (ov) {
        ov.style.transition = 'none';
        ov.style.display = 'none';
      }
    }

    if (qs.has('u')) {
      const uVal = parseFloat(qs.get('u'));
      const latVal = qs.has('lat') ? parseFloat(qs.get('lat')) : 0;
      const spdKmh = qs.has('speed') ? parseFloat(qs.get('speed')) : 165;
      if (Number.isFinite(uVal)) {
        this.physics.placeAtTrackU(uVal, Number.isFinite(latVal) ? latVal : 0, (Number.isFinite(spdKmh) ? spdKmh : 165) / 3.6);
        if (this.traffic) this.traffic.reset(this.physics.trackU);
        if (this.gameMode === 'race') {
          this.race.reset(this.physics.trackU);
        } else if (this.gameMode === 'chase') {
          this.police.reset(this.physics.trackU);
        } else if (this.taxi) {
          this.taxi.reset(this.physics.trackU);
        }
      }
    }

    const driveSec = parseFloat(qs.get('drive') || '0');
    const useNitro = qs.get('nitro') === '1';
    const darkness = Math.min(1, this.env.nightFactor + this.env.sunsetFactor * 0.5);
    if (Number.isFinite(driveSec) && driveSec > 0) {
      const steps = Math.min(600, Math.round(driveSec * 60));
      const fixedDt = 1 / 60;
      for (let i = 0; i < steps; i++) {
        const samp = this.physics.lastTrackSample;
        const f = samp ? samp.frame : this.track.getFrameAtU(this.physics.trackU);
        const trackHeading = Math.atan2(-f.tangent.x, -f.tangent.z);
        let dH = trackHeading - this.physics.heading;
        while (dH > Math.PI) dH -= Math.PI * 2;
        while (dH < -Math.PI) dH += Math.PI * 2;
        const latErr = samp ? samp.lateral : 0;
        const steer = THREE.MathUtils.clamp(dH * 2.2 + latErr * 0.08, -1, 1);
        this.physics.update(fixedDt, { steer, gas: true, brake: false, nitro: useNitro });
        this.supercar.backfireTimer = Math.max(0, this.supercar.backfireTimer - fixedDt);
        if (this.gameMode === 'race') {
          this.race.update(fixedDt, this.physics, darkness);
        } else if (this.gameMode === 'chase') {
          this.police.update(fixedDt, this.physics, this.graphicsPreset !== 'lite');
        } else if (this.taxi) {
          this.taxi.update(fixedDt, this.physics, darkness);
        }
        if (this.traffic) {
          const taxiU = (this.gameMode === 'taxi' && this.taxi && this.taxi.active) ? this.taxi.targetU : -1;
          this.traffic.update(fixedDt, this.physics, darkness, taxiU);
        }
        this._snapCameraBehindCar();
        this.vfx.update(fixedDt, this.physics, this.race.active ? this.race.rivals : null, this.camPos, this.env.weatherMode, this.race.active ? this.race.slipstreamStrength : 0);
        this.elapsed += fixedDt;
      }
    }

    const cam = qs.get('cam');
    if (cam && ['chase', 'hood', 'cinematic'].includes(cam)) {
      this.cameraMode = cam;
      const lbl = document.getElementById('btn-cam-label');
      if (lbl) lbl.textContent = cam === 'cinematic' ? 'CINE' : (cam === 'chase' ? 'CAM' : cam.toUpperCase());
    } else if (cam === 'closeup' || cam === 'police' || cam === 'sky' || cam === 'ocean' || cam === 'puddle') {
      this._debugCamOverride = cam;
      if (cam === 'police') {
        const len = this.track.totalLength;
        this.setGameMode('chase');
        this.police._spawnUnit(0, this.physics.trackU + 6.5 / len, -3.2, 45);
        this.police._spawnUnit(1, this.physics.trackU + 14.0 / len, 3.6, 45);
        this.police.update(0.016, this.physics, true);
      }
    }

    this._snapCameraBehindCar();
    this.supercar.updateVisuals(0.016, {
      forwardSpeed: this.physics.forwardSpeed,
      speedKmh: this.physics.speedKmh,
      steerAngle: this.physics.steerAngle,
      braking: false,
      nitroActive: useNitro,
      grounded: this.physics.grounded,
      suspensionHeave: this.physics.suspensionHeave,
      pitchAngle: this.physics.pitchAngle,
      rollAngle: this.physics.rollAngle,
      inTunnel: this.physics.inTunnel,
      darkness,
    });
    this.env.update(0, this.elapsed, this.camera.position, this.physics.pos);
    this._updateEnvironmentMap();
    this._updateHUD();

    if (qs.get('podium') === '1') {
      this.race.raceTime = 142.38;
      this.race.finished = true;
      this.physics.lap = this.race.totalLaps + 1;
      this.physics.bestLapTime = 46.12;
      const standings = [
        { isPlayer: true, name: 'YOU', paint: this.supercar.currentPaint, finishTime: 142.38 },
        { isPlayer: false, name: 'V. ROSSI', paint: this.race.rivals[0].paint, finishTime: 143.14 },
        { isPlayer: false, name: 'K. SATO', paint: this.race.rivals[1].paint, finishTime: 144.62 },
        { isPlayer: false, name: 'E. VANCE', paint: this.race.rivals[2].paint, finishTime: 146.05 },
        { isPlayer: false, name: 'M. KOVACS', paint: this.race.rivals[3].paint, finishTime: 147.88 },
        { isPlayer: false, name: 'L. MOREAU', paint: this.race.rivals[4].paint, finishTime: 149.21 },
      ];
      this._showPodium(1, 142.38, 46.12, standings);
    }

    if (qs.get('freeze') === '1') {
      this._debugFreezeFramesLeft = 3;
    }
  }

  cycleCamera() {
    const order = ['chase', 'hood', 'cinematic'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx];
    const lbl = document.getElementById('btn-cam-label');
    if (lbl) lbl.textContent = this.cameraMode === 'cinematic' ? 'CINE' : (this.cameraMode === 'chase' ? 'CAM' : 'HOOD');
  }

  cycleTimeMode() {
    const order = ['night', 'rain', 'snow', 'volcano', 'auto'];
    const cur = order.includes(this.env.weatherMode) ? this.env.weatherMode : 'night';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    this.env.setWeatherMode(next);
    this.physics.gripMultiplier = next === 'snow' ? 0.82 : 1.0;
    this.env.update(0, this.elapsed || 0, this.camera.position, this.physics.pos);
    this._updateEnvironmentMap();
    const timeEl = document.getElementById('btn-time-label');
    if (timeEl) timeEl.textContent = this.env.getTimeLabel();
    const toastLabels = {
      night: ['STARRY NIGHT • CLEAR SKY', '#8cc4ff'],
      rain: ['STORM RAIN • WET TARMAC', '#76c4ff'],
      snow: ['BLIZZARD SNOW • DRIFT GRIP', '#d8f2ff'],
      volcano: ['VOLCANO WORLD • MOLTEN COAST', '#ff6e2e'],
      auto: ['AUTO 24H CYCLE', '#ffcf68'],
    };
    const [msg, col] = toastLabels[next] || [next.toUpperCase(), '#ffcf68'];
    this.showToast(msg, col);
    this._syncSettingsHighlights();
  }

  _clearTouchInputs() {
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.gas = false;
    this.touchInput.brake = false;
    this.touchInput.nitro = false;
    for (const id of ['ctrl-left', 'ctrl-right', 'ctrl-gas', 'ctrl-brake', 'ctrl-nitro']) {
      document.getElementById(id)?.classList.remove('active');
    }
  }

  togglePause(forceState = null) {
    if (!this.started) return;
    this.paused = forceState !== null ? forceState : !this.paused;
    if (this.paused) {
      this._clearTouchInputs();
      this.keys.clear();
    }
    const modal = document.getElementById('pause-modal');
    if (modal) modal.classList.toggle('open', this.paused);
    this._refreshBridgeUI();
  }

  _clearToast() {
    clearTimeout(this._toastTimer);
    const el = document.getElementById('hud-toast');
    if (el) el.classList.remove('show');
  }

  showToast(text, accent = '#ffcf68') {
    const el = document.getElementById('hud-toast');
    if (!el) return;
    el.textContent = text;
    el.style.borderColor = accent;
    el.style.color = accent;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2100);
  }

  _bindControls() {
    // Keyboard controls for desktop & WebView Bluetooth keyboards
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      this.keys.add(code);
      if (code === 'KeyC') this.cycleCamera();
      if (code === 'KeyT') this.cycleTimeMode();
      if (code === 'KeyM') this.toggleMute();
      if (code === 'KeyP' || code === 'Escape') this.togglePause();
      if (code === 'KeyR' && this.started && !this.paused) this.physics.resetToNearestRoad();
      if (code === 'Enter' && !this.started) this.startGame();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this._clearTouchInputs();
    });

    // Multi-touch frosted-glass button bindings (PointerEvents with capture so fingers never drop!)
    const bindHold = (id, field) => {
      const el = document.getElementById(id);
      if (!el) return;
      const down = (e) => {
        e.preventDefault();
        this.audio.init();
        this.touchInput[field] = true;
        el.classList.add('active');
        try { el.setPointerCapture(e.pointerId); } catch {}
      };
      const up = (e) => {
        e.preventDefault();
        this.touchInput[field] = false;
        el.classList.remove('active');
      };
      el.addEventListener('pointerdown', down, { passive: false });
      el.addEventListener('pointerup', up, { passive: false });
      el.addEventListener('pointercancel', up, { passive: false });
      el.addEventListener('lostpointercapture', up);
    };

    bindHold('ctrl-left', 'left');
    bindHold('ctrl-right', 'right');
    bindHold('ctrl-gas', 'gas');
    bindHold('ctrl-brake', 'brake');
    bindHold('ctrl-nitro', 'nitro');

    // Optional Accelerometer / Tilt Steering
    window.addEventListener('deviceorientation', (e) => {
      if (!this.tiltEnabled) {
        this.tiltSteer = 0;
        return;
      }
      // Landscape tilt uses beta, portrait uses gamma
      const isLandscape = window.innerWidth > window.innerHeight;
      const raw = isLandscape ? (e.beta || 0) : (e.gamma || 0);
      const norm = THREE.MathUtils.clamp(-raw / 26, -1, 1);
      this.tiltSteer = Math.abs(norm) < 0.06 ? 0 : norm;
    });
  }

  _bindUI() {
    // Launch screen start button
    const startBtn = document.getElementById('btn-start-drive');
    if (startBtn) startBtn.addEventListener('click', () => this.startGame());

    // Top minimal bar triggers
    document.getElementById('btn-mode')?.addEventListener('click', () => {
      const order = ['race', 'chase', 'taxi'];
      const next = order[(order.indexOf(this.gameMode) + 1) % order.length];
      this.setGameMode(next, true);
      const msgs = {
        race: ['6-CAR COASTAL RACE • GO!', '#ffcf68'],
        chase: ['POLICE CHASE ACTIVATED!', '#ff4d4d'],
        taxi: ['TAXI MODE • CLAIM VIP PICKUP!', '#46ff98'],
      };
      const [m, c] = msgs[next];
      this.showToast(m, c);
    });
    document.getElementById('btn-time')?.addEventListener('click', () => this.cycleTimeMode());
    document.getElementById('btn-cam')?.addEventListener('click', () => this.cycleCamera());
    document.getElementById('btn-mute-top')?.addEventListener('click', () => this.toggleMute());
    document.getElementById('btn-pause')?.addEventListener('click', () => this.togglePause());

    // Finish Podium actions
    document.getElementById('btn-podium-again')?.addEventListener('click', () => {
      this._hidePodium();
      this.setGameMode('race', true);
      this.showToast('6-CAR COASTAL RACE • GO!');
    });
    document.getElementById('btn-podium-chase')?.addEventListener('click', () => {
      this._hidePodium();
      this.setGameMode('chase', true);
      this.showToast('EVADE THE INTERCEPTORS!', '#ff4d4d');
    });

    // Pause modal actions
    document.getElementById('btn-resume')?.addEventListener('click', () => this.togglePause(false));
    document.getElementById('btn-reset-car')?.addEventListener('click', () => {
      this.physics.resetToNearestRoad();
      this.togglePause(false);
    });
    document.getElementById('btn-restart')?.addEventListener('click', () => {
      this._hidePodium();
      this._cancelRaceCountdown();
      this._clearToast();
      if (this.vfx) this.vfx.clearTransient();
      if (this.supercar) {
        this.supercar.setPassengerDoorOpen(0);
        this.supercar.backfireTimer = 0;
      }
      this.physics.resetToStart();
      if (this.traffic) this.traffic.reset(this.physics.trackU);
      if (this.gameMode === 'race') {
        this.race.reset(this.physics.trackU);
        if (this.started && !this._skipCountdown) this._startRaceCountdown();
      } else if (this.gameMode === 'chase') {
        this.police.reset(this.physics.trackU);
      } else if (this.taxi) {
        this.taxi.reset(this.physics.trackU);
      }
      this._snapCameraBehindCar();
      this.togglePause(false);
    });

    // Paint swatches (both launch screen and pause menu)
    document.querySelectorAll('[data-paint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-paint');
        this.supercar.setPaint(key);
        this.race.syncPlayerPaint(key);
        this._syncSettingsHighlights();
      });
    });

    // Mode buttons
    document.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setGameMode(btn.getAttribute('data-mode'));
      });
    });

    // Graphics preset buttons
    document.querySelectorAll('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setGraphicsPreset(btn.getAttribute('data-quality'));
      });
    });

    // Time of day mode buttons in settings
    document.querySelectorAll('[data-tod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.env.setCycleMode(btn.getAttribute('data-tod'));
        this.env.update(0, this.elapsed || 0, this.camera.position, this.physics.pos);
        this._updateEnvironmentMap();
        const timeEl = document.getElementById('btn-time-label');
        if (timeEl) timeEl.textContent = this.env.getTimeLabel();
        this._syncSettingsHighlights();
      });
    });

    // Tilt steering toggle
    const tiltBtn = document.getElementById('btn-toggle-tilt');
    if (tiltBtn) {
      tiltBtn.addEventListener('click', async () => {
        if (!this.tiltEnabled && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
          try { await DeviceOrientationEvent.requestPermission(); } catch {}
        }
        this.tiltEnabled = !this.tiltEnabled;
        tiltBtn.textContent = this.tiltEnabled ? 'TILT STEER: ON' : 'TILT STEER: OFF';
        tiltBtn.classList.toggle('selected', this.tiltEnabled);
      });
    }

    // Audio mute toggle (pause modal synced with top-bar quick mute button)
    const muteBtn = document.getElementById('btn-toggle-audio');
    if (muteBtn) {
      muteBtn.addEventListener('click', () => this.toggleMute());
    }

    this._syncSettingsHighlights();
  }

  _syncSettingsHighlights() {
    this.needsPausedRender = true;
    document.querySelectorAll('[data-paint]').forEach((b) => {
      b.classList.toggle('selected', b.getAttribute('data-paint') === this.supercar.currentPaint);
    });
    document.querySelectorAll('[data-mode]').forEach((b) => {
      b.classList.toggle('selected', b.getAttribute('data-mode') === this.gameMode);
    });
    document.querySelectorAll('[data-quality]').forEach((b) => {
      b.classList.toggle('selected', b.getAttribute('data-quality') === this.graphicsPreset);
    });
    document.querySelectorAll('[data-tod]').forEach((b) => {
      b.classList.toggle('selected', b.getAttribute('data-tod') === this.env.cycleMode);
    });
  }

  _refreshBridgeUI() {
    const el = document.getElementById('bridge-status-text');
    if (!el || !this.bridge) return;
    const st = this.bridge.getStatus();
    el.textContent = st.connected
      ? `CONNECTED (${st.peerCount} PEER • ${st.mode.toUpperCase()})`
      : `READY • ${st.nativeAvailable ? 'ANDROID NEARBY LINKED' : 'LOCAL BRIDGE READY'}`;
  }

  startGame() {
    if (this.started) return;
    this.started = true;
    this.audio.init();
    const overlay = document.getElementById('launch-overlay');
    if (overlay) overlay.classList.add('hidden');
    const hud = document.getElementById('hud-root');
    if (hud) hud.classList.add('visible');
    this.setGameMode(this.gameMode);
    if (this.gameMode === 'race' && !this._skipCountdown) {
      this._startRaceCountdown();
    }
    this._snapCameraBehindCar();
    this.showToast(
      this.gameMode === 'chase' ? 'EVADE THE INTERCEPTORS!' : (this.gameMode === 'taxi' ? 'TAXI MODE • PICK UP PASSENGER!' : '6-CAR COASTAL RACE • READY!'),
      this.gameMode === 'chase' ? '#ff4d4d' : (this.gameMode === 'taxi' ? '#46ff98' : '#ffcf68')
    );
  }

  _getCameraMinRoadY(backDist, latOffset = 0, camVec = null) {
    const p = this.physics;
    const carGroundY = p.lastTrackSample ? p.lastTrackSample.groundY : p.pos.y;
    const totalLen = this.track.totalLength;
    const camS = (((p.trackU * totalLen - backDist) % totalLen) + totalLen) % totalLen;
    const camLat = (p.lastTrackSample ? p.lastTrackSample.lateral : 0) + latOffset;
    const camGroundY = this.track.getTrackHeight(camS, THREE.MathUtils.clamp(camLat, -this.track.halfWidth, this.track.halfWidth));
    let minY = Math.max(camGroundY + 1.85, carGroundY + 1.55);
    if (camVec) {
      const actualSamp = this.track.sampleAtPosition(camVec, p.trackU);
      if (actualSamp && Number.isFinite(actualSamp.groundY)) {
        minY = Math.max(minY, actualSamp.groundY + 1.85);
      }
    }
    return minY;
  }

  _clampCameraInsideGuardrails(posVec) {
    // Keep follow-camera strictly inside inner guardrail bounds so no dark barrier ever clips across the screen!
    const samp = this.track.sampleAtPosition(posVec, this.physics.trackU);
    const maxCamLat = Math.max(3.5, this.track.halfWidth - 1.65);
    if (Math.abs(samp.lateral) > maxCamLat) {
      const clampedLat = Math.sign(samp.lateral) * maxCamLat;
      this._camSafePt.copy(samp.frame.pos).addScaledVector(samp.frame.right, clampedLat);
      posVec.x = this._camSafePt.x;
      posVec.z = this._camSafePt.z;
    }
    return posVec;
  }

  _snapCameraBehindCar() {
    const p = this.physics;
    const isPortrait = this.camera.aspect < 1.0;
    const speedRatio = Math.min(1, p.speedKmh / 360);
    const backDist = 5.9 + (isPortrait ? 1.25 : 0) + speedRatio * 1.15 + (p.nitroActive ? 0.55 : 0);
    const trackTan = this.track.curve.getTangentAt(p.trackU, this._camV3).normalize();
    const slopePitchLift = Math.max(0, -trackTan.y * 2.6);
    const gridLift = p.speedKmh < 5 ? 0.22 : 0;
    const height = 2.15 + gridLift + (isPortrait ? 0.42 : 0) + speedRatio * 0.2 + slopePitchLift;
    const lookY = (isPortrait ? 0.88 : 1.05) + trackTan.y * 3.8;
    this._camV1.set(0, height, backDist).applyQuaternion(p.worldQuat);
    this.camPos.copy(p.pos).add(this._camV1);
    this._clampCameraInsideGuardrails(this.camPos);
    this.camPos.y = Math.max(this.camPos.y, this._getCameraMinRoadY(backDist, 0, this.camPos));
    this._camV2.set(0, lookY, -7.5).applyQuaternion(p.worldQuat);
    this.camLookAt.copy(p.pos).add(this._camV2);
    if (this.started) {
      const baseFov = this.cameraMode === 'hood' ? 66 : 60;
      const lowWarp = THREE.MathUtils.clamp(p.speedKmh / 200, 0, 1) * 4.0;
      const highWarp = THREE.MathUtils.clamp((p.speedKmh - 200) / 140, 0, 1) * 9.0;
      const boostWarp = (p.nitroActive || (p.boostPadTimer > 0)) ? 5.0 : 0;
      this.camFov = baseFov + lowWarp + highWarp + boostWarp;
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);
  }

  _getCurrentInput() {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right;
    const gas = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.gas;
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.keys.has('Space') || this.touchInput.brake;
    const nitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyN') || this.touchInput.nitro;

    let steer = 0;
    if (left) steer += 1;
    if (right) steer -= 1;
    if (steer === 0 && this.tiltEnabled) steer = this.tiltSteer;

    this._inputBuf.steer = steer;
    this._inputBuf.gas = gas;
    this._inputBuf.brake = brake;
    this._inputBuf.nitro = nitro;
    return this._inputBuf;
  }

  _updateCamera(dt) {
    if (this._debugCamOverride) {
      const p = this.physics;
      const mode = this._debugCamOverride;
      if (mode === 'closeup') {
        this._camV1.set(3.1, 1.32, -4.1).applyQuaternion(p.worldQuat);
        this.camera.position.copy(p.pos).add(this._camV1);
        this.camera.lookAt(p.pos.x, p.pos.y + 0.62, p.pos.z);
        return;
      }
      if (mode === 'police' && this.police.units[0]?.active) {
        const copPos = this.police.units[0].pos;
        this._camV1.set(-4.6, 1.55, -5.2).applyQuaternion(p.worldQuat);
        this.camera.position.copy(copPos).add(this._camV1);
        this.camera.lookAt(copPos.x + 0.4, copPos.y + 0.72, copPos.z + 0.2);
        return;
      }
      if (mode === 'puddle') {
        this._camV1.set(1.8, 1.15, 5.8).applyQuaternion(p.worldQuat);
        this.camera.position.copy(p.pos).add(this._camV1);
        this._camV2.set(0.4, 0.35, -3.5).applyQuaternion(p.worldQuat).add(p.pos);
        this.camera.lookAt(this._camV2);
        return;
      }
      if (mode === 'sky') {
        this.camera.position.set(p.pos.x, p.pos.y + 2.4, p.pos.z + 5.0);
        this.camera.lookAt(p.pos.x + 12, p.pos.y + 26, p.pos.z - 42);
        return;
      }
      if (mode === 'ocean') {
        this.camera.position.set(p.pos.x + 10, p.pos.y + 14, p.pos.z + 6);
        this.camera.lookAt(p.pos.x + 195, p.pos.y - 6, p.pos.z - 120);
        return;
      }
    }

    if (!this.started) {
      this.showcaseAngle += dt * 0.24;
      const radius = 6.2;
      const ox = Math.sin(this.showcaseAngle) * radius;
      const oz = Math.cos(this.showcaseAngle) * radius;
      this.camera.position.set(
        this.physics.pos.x + ox,
        this.physics.pos.y + 1.85 + Math.sin(this.showcaseAngle * 0.7) * 0.35,
        this.physics.pos.z + oz
      );
      this.camera.lookAt(this.physics.pos.x, this.physics.pos.y + 0.78, this.physics.pos.z);
      return;
    }

    const p = this.physics;
    const isPortrait = this.camera.aspect < 1.0;
    const speedRatio = Math.min(1, p.speedKmh / 350);
    const boostActive = p.nitroActive || (p.boostPadTimer > 0);
    const trackTan = this.track.curve.getTangentAt(p.trackU, this._camV3).normalize();

    // Dynamic FOV warp: subtle 60->64 deg up to 200 km/h, then punchy warp 64->73 deg (>200 km/h) + 5 deg N2O/Boost Pad!
    const baseFov = this.cameraMode === 'hood' ? 66 : 60;
    const lowWarp = THREE.MathUtils.clamp(p.speedKmh / 200, 0, 1) * 4.0;
    const highWarp = THREE.MathUtils.clamp((p.speedKmh - 200) / 140, 0, 1) * 9.0;
    const targetFov = baseFov + lowWarp + highWarp + (boostActive ? 5.0 : 0);
    this.camFov += (targetFov - this.camFov) * Math.min(1, dt * 6.8);
    this.camera.fov = this.camFov;
    this.camera.updateProjectionMatrix();

    let minRoadY = p.pos.y + 1.0;

    if (this.cameraMode === 'hood') {
      // Centered neatly over the middle of the sculpted supercar hood!
      this._camV1.set(0, 1.12, -0.58).applyQuaternion(p.worldQuat).add(p.pos);
      this._camV2.set(0, 0.94 + trackTan.y * 4.0, -24).applyQuaternion(p.worldQuat).add(p.pos);
      this.camPos.copy(this._camV1);
      this.camLookAt.copy(this._camV2);
    } else if (this.cameraMode === 'cinematic') {
      const sway = Math.sin(this.elapsed * 0.55) * 2.6;
      const backDist = 5.4 + (isPortrait ? 1.2 : 0) + speedRatio * 1.35;
      this._camV1.set(
        sway,
        1.85 + (isPortrait ? 0.40 : 0) + Math.max(0, -trackTan.y * 2.6) + Math.cos(this.elapsed * 0.4) * 0.45,
        backDist
      ).applyQuaternion(p.worldQuat).add(p.pos);
      this._clampCameraInsideGuardrails(this._camV1);
      minRoadY = this._getCameraMinRoadY(backDist, sway, this._camV1);
      this._camV1.y = Math.max(this._camV1.y, minRoadY);
      this.camPos.lerp(this._camV1, Math.min(1, dt * 5.2));
      this._clampCameraInsideGuardrails(this.camPos);
      minRoadY = Math.max(minRoadY, this._getCameraMinRoadY(backDist, sway, this.camPos));
      this.camPos.y = Math.max(this.camPos.y, minRoadY);
      this._camV2.set(0, (isPortrait ? 0.85 : 0.95) + trackTan.y * 3.5, -4.5).applyQuaternion(p.worldQuat).add(p.pos);
      this.camLookAt.lerp(this._camV2, Math.min(1, dt * 9.0));
    } else {
      // Dynamic Chase Camera aligned smoothly to track vertical spline tangent + strictly clear of guardrails & road!
      const isDoorSeq = this.taxi && this.taxi.isDoorSequenceActive();
      const driftSwing = isDoorSeq ? 1.85 : THREE.MathUtils.clamp(-p.lateralSpeed * 0.08, -1.4, 1.4);
      const backDist = isDoorSeq
        ? 4.65
        : (5.9 + (isPortrait ? 1.25 : 0) + speedRatio * 1.15 + (boostActive ? 0.55 : 0));
      const slopePitchLift = Math.max(0, -trackTan.y * 2.6);
      const gridLift = p.speedKmh < 5 ? 0.22 : 0;
      const height = (isDoorSeq ? 1.85 : (2.15 + gridLift + (isPortrait ? 0.42 : 0) + speedRatio * 0.2)) + slopePitchLift;
      this._camV1.set(driftSwing, height, backDist).applyQuaternion(p.worldQuat).add(p.pos);
      this._clampCameraInsideGuardrails(this._camV1);

      // Strict minimum clearance clamp above BOTH car road height and exact camera-position road height!
      minRoadY = this._getCameraMinRoadY(backDist, driftSwing, this._camV1);
      this._camV1.y = Math.max(this._camV1.y, minRoadY);

      const posStiff = Math.min(1, dt * (isDoorSeq ? 6.0 : (7.5 + speedRatio * 3.5)));
      this.camPos.lerp(this._camV1, posStiff);
      this._clampCameraInsideGuardrails(this.camPos);
      minRoadY = Math.max(minRoadY, this._getCameraMinRoadY(backDist, driftSwing, this.camPos));
      this.camPos.y = Math.max(this.camPos.y, minRoadY);

      const lookY = (isPortrait ? 0.88 : 1.05) + trackTan.y * 3.8;
      this._camV2.set(isDoorSeq ? 0.75 : driftSwing * 0.25, isDoorSeq ? 0.85 : lookY, isDoorSeq ? -0.4 : -7.5)
        .applyQuaternion(p.worldQuat).add(p.pos);
      this.camLookAt.lerp(this._camV2, Math.min(1, dt * 13.0));
    }

    // Apply impact shake + subtle high-speed micro camera rumble (>190 km/h & N2O/Boost Pad)
    this.camShake = Math.max(0, this.camShake - dt * 2.4);
    const highSpeedShake = THREE.MathUtils.clamp((p.speedKmh - 190) / 160, 0, 1) * 0.055 + (boostActive ? 0.045 : 0);
    const totalShake = this.camShake + highSpeedShake;
    const microX = Math.sin(this.elapsed * 47.0) * highSpeedShake * 0.45 + (Math.random() - 0.5) * this.camShake * 0.42;
    const microY = Math.cos(this.elapsed * 59.0) * highSpeedShake * 0.38 + (Math.random() - 0.5) * this.camShake * 0.36;
    const sx = totalShake > 0.001 ? microX : 0;
    const sy = totalShake > 0.001 ? microY : 0;

    const finalY = this.cameraMode === 'hood' ? (this.camPos.y + sy) : Math.max(this.camPos.y + sy, minRoadY - 0.08);
    this.camera.position.set(this.camPos.x + sx, finalY, this.camPos.z);
    this.camera.lookAt(this.camLookAt);

    // Subtle camera banking roll into turns (zero roll on HOOD cam for steady sightline)
    const targetRoll = this.cameraMode === 'hood'
      ? 0
      : THREE.MathUtils.clamp(-p.yawRate * 0.025 - (p.lastTrackSample ? p.lastTrackSample.frame.bank * 0.16 : 0), -0.06, 0.06);
    this.camRoll += (targetRoll - this.camRoll) * Math.min(1, dt * 6.5);
    this.camera.rotateZ(this.camRoll);
  }

  _updateHUD() {
    const p = this.physics;
    const speedEl = document.getElementById('hud-speed');
    if (speedEl) speedEl.textContent = String(Math.round(p.speedKmh));

    const gearEl = document.getElementById('hud-gear');
    if (gearEl) gearEl.textContent = p.gear < 0 ? 'R' : String(p.gear);

    const rpmFill = document.getElementById('hud-rpm-fill');
    if (rpmFill) {
      rpmFill.style.width = `${Math.round(p.rpmNorm * 100)}%`;
      rpmFill.style.background = p.rpmNorm > 0.88 ? '#ff4444' : '#e8be58';
    }

    // Nitro circular progress ring around bottom-right Nitro button
    const nitroRing = document.getElementById('nitro-ring-fill');
    if (nitroRing) {
      const circ = 138.23; // 2 * PI * 22
      nitroRing.style.strokeDashoffset = String(circ * (1 - p.nitro));
      nitroRing.style.stroke = (p.nitroActive || p.boostPadTimer > 0) ? '#45e0ff' : '#e8be58';
    }

    // Top World / Weather label
    const timeEl = document.getElementById('btn-time-label');
    if (timeEl) timeEl.textContent = this.env.getTimeLabel();

    const isRace = this.gameMode === 'race';
    const isChase = this.gameMode === 'chase';
    const isTaxi = this.gameMode === 'taxi';
    const raceEl = document.getElementById('hud-race');
    const wantedEl = document.getElementById('hud-wanted');
    const taxiEl = document.getElementById('hud-taxi');
    if (raceEl) raceEl.style.display = isRace ? 'flex' : 'none';
    if (wantedEl) wantedEl.style.display = isChase ? 'flex' : 'none';
    if (taxiEl) taxiEl.style.display = isTaxi ? 'flex' : 'none';

    if (isRace) {
      const posNumEl = document.getElementById('hud-pos-num');
      if (posNumEl) posNumEl.textContent = String(this.race.playerPosition);
      const lapEl = document.getElementById('hud-race-lap');
      if (lapEl) {
        const displayLap = Math.min(this.race.totalLaps, Math.max(1, p.lap));
        lapEl.textContent = `LAP ${displayLap}/${this.race.totalLaps}`;
      }
      const timerEl = document.getElementById('hud-race-timer');
      if (timerEl) timerEl.textContent = this._formatTime(this.race.raceTime);
      const gapEl = document.getElementById('hud-race-gap');
      if (gapEl) {
        if (this.race.slipstreamStrength > 0.14 && this.race.gapAheadSec !== null) {
          gapEl.style.color = '#58f0ff';
          gapEl.textContent = `SLIPSTREAM • -${this.race.gapAheadSec.toFixed(1)}S`;
        } else if (this.race.gapAheadSec !== null) {
          gapEl.style.color = '#ffcf68';
          gapEl.textContent = `AHEAD -${this.race.gapAheadSec.toFixed(1)}S`;
        } else if (this.race.gapBehindSec !== null) {
          gapEl.style.color = '#54ffa0';
          gapEl.textContent = `LEAD +${this.race.gapBehindSec.toFixed(1)}S`;
        } else {
          gapEl.textContent = 'GAP --';
        }
      }
    } else if (isChase) {
      const starsEl = document.getElementById('hud-stars');
      if (starsEl) {
        const w = this.police.wantedLevel;
        starsEl.textContent = '★'.repeat(w) + '☆'.repeat(5 - w);
      }
      const heatFill = document.getElementById('hud-heat-fill');
      if (heatFill) {
        heatFill.style.width = `${Math.round(THREE.MathUtils.clamp((this.police.heatProgress / 5.0) * 100, 12, 100))}%`;
      }
      const bustWrap = document.getElementById('hud-bust-wrap');
      const bustFill = document.getElementById('hud-bust-fill');
      const alertEl = document.getElementById('hud-chase-alert');
      const prox = this.police.proximityDanger || 0;
      const bust = this.police.bustProgress || 0;
      if (bustWrap && bustFill) {
        const showGauge = bust > 0.01 || prox > 0.18;
        bustWrap.style.opacity = showGauge ? '1' : '0';
        bustFill.style.width = `${Math.round((bust > 0.01 ? bust : prox * 0.45) * 100)}%`;
      }
      if (alertEl) {
        const behindM = Math.max(1, Math.round(Number.isFinite(this.police.behindDistM) ? this.police.behindDistM : this.police.nearestDist));
        if (bust > 0.02) {
          alertEl.style.color = '#ff3848';
          alertEl.textContent = `BUSTED DANGER! ${Math.round(bust * 100)}%`;
        } else if (behindM <= 32) {
          alertEl.style.color = Math.floor(this.elapsed * 8) % 2 === 0 ? '#ff4454' : '#4aa8ff';
          alertEl.textContent = `POLICE: ${behindM}M BEHIND`;
        } else {
          alertEl.style.color = '#ffbe68';
          alertEl.textContent = `POLICE: ${behindM}M BEHIND`;
        }
      }
    } else if (isTaxi && this.taxi) {
      const destEl = document.getElementById('hud-taxi-dest');
      const metaEl = document.getElementById('hud-taxi-meta');
      const ph = this.taxi.phase;
      if (destEl) {
        if (ph === 'pickup') {
          destEl.style.color = '#46ff98';
          destEl.textContent = `VIP PICKUP • ${this.taxi.distanceM}M`;
        } else if (ph === 'boarding') {
          destEl.style.color = '#46ff98';
          destEl.textContent = 'FIRST PICKUP +$150 • BOARDING...';
        } else if (ph === 'exiting') {
          destEl.style.color = '#ffdc82';
          destEl.textContent = `ARRIVED • ${this.taxi.targetLandmark.name}`;
        } else {
          destEl.style.color = this.taxi.timer < 8 ? '#ff5c5c' : '#ffdc82';
          destEl.textContent = `DEST: ${this.taxi.targetLandmark.name} • ${this.taxi.distanceM}M`;
        }
      }
      if (metaEl) {
        if (ph === 'dropoff') {
          metaEl.textContent = `METER $${Math.round(this.taxi.liveMeter)} • ${this.taxi.timer.toFixed(1)}S • $${this.taxi.cash} • ×${this.taxi.combo}`;
        } else if (ph === 'boarding') {
          metaEl.textContent = `DOOR OPEN • BANK $${this.taxi.cash}`;
        } else if (ph === 'exiting') {
          metaEl.textContent = `VIP PAYOUT... • BANK $${this.taxi.cash}`;
        } else {
          metaEl.textContent = `VIP $${this.taxi.estFare} • ${this.taxi.estTimerSec}S • BEAT 2 CABS • $${this.taxi.cash}`;
        }
      }
    }

    // Update corner minimap/radar
    this._renderMinimap();
  }

  _formatTime(sec) {
    const safeSec = Number.isFinite(sec) && sec >= 0 ? sec : 0;
    const m = Math.floor(safeSec / 60);
    const s = Math.floor(safeSec % 60);
    const ms = Math.floor((safeSec % 1) * 100);
    return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
  }

  _computeSunScreenParams() {
    this._sunV3.copy(this.camera.position).addScaledVector(this.env.sunDir, 1500);
    const proj = this._sunV3.project(this.camera);
    const inFront = proj.z < 1.0 && this.env.sunDir.y > 0.0;
    const sx = proj.x * 0.5 + 0.5;
    const sy = proj.y * 0.5 + 0.5;
    const onScreen = inFront && sx > -0.25 && sx < 1.25 && sy > -0.25 && sy < 1.25;
    const edgeFade = onScreen
      ? Math.max(0, 1 - Math.max(Math.abs(sx - 0.5), Math.abs(sy - 0.5)) * 1.45)
      : 0;
    const sunVis = (this.env.dayFactor * 0.65 + this.env.sunsetFactor * 1.25) * edgeFade * (this.physics.inTunnel ? 0 : 1);
    const godRayStrength = (this.env.dayFactor * 0.38 + this.env.sunsetFactor * 0.64) * edgeFade * (this.physics.inTunnel ? 0 : 1);
    this._sunV2.set(sx, sy);
    this._sunParams.sunFlareVis = THREE.MathUtils.clamp(sunVis, 0, 1);
    this._sunParams.godRayStrength = THREE.MathUtils.clamp(godRayStrength, 0, 0.75);
    return this._sunParams;
  }

  _loop(now) {
    if (this._debugFrozen) return;
    requestAnimationFrame(this._loop);
    const dt = this._debugFreezeFramesLeft > 0 ? 0.0001 : Math.min(0.05, Math.max(0.001, (now - this.lastTime) * 0.001));
    this.lastTime = now;

    if (!this.paused) {
      this.elapsed += dt;
      if (this.started && this._debugFreezeFramesLeft === 0) {
        this._updateRaceCountdown(dt);
      }
      const rawInput = this.started ? this._getCurrentInput() : this._zeroInput;
      const inTaxiDoorSeq = Boolean(this.taxi && this.taxi.isDoorSequenceActive());
      const inRaceGridHold = Boolean(this.gameMode === 'race' && this.race && this.race.countdownActive);
      const input = (inTaxiDoorSeq || inRaceGridHold) ? this._zeroInput : rawInput;
      const darkness = Math.min(1, this.env.nightFactor + this.env.sunsetFactor * 0.5);

      if (this.started && this._debugFreezeFramesLeft === 0) {
        this.physics.gripMultiplier = this.env.weatherMode === 'snow' ? 0.82 : 1.0;
        this.physics.update(dt, input);
        if (inRaceGridHold) {
          this.physics.forwardSpeed = 0;
          this.physics.speedKmh = 0;
          // Allow exciting grid RPM revving while holding gas during 3-2-1 countdown!
          if (rawInput.gas) {
            this.physics.rpmNorm = Math.min(0.88, this.physics.rpmNorm + dt * 2.4);
          }
        }
        if (this.gameMode === 'race') {
          this.race.update(dt, this.physics, darkness);
        } else if (this.gameMode === 'chase') {
          this.police.update(dt, this.physics, this.graphicsPreset !== 'lite');
        } else if (this.taxi) {
          this.taxi.update(dt, this.physics, darkness);
        }
        if (this.traffic && !inRaceGridHold) {
          const taxiU = (this.gameMode === 'taxi' && this.taxi && this.taxi.active) ? this.taxi.targetU : -1;
          this.traffic.update(dt, this.physics, darkness, taxiU);
        }
        const slipStr = (this.gameMode === 'race' && this.race.active) ? this.race.slipstreamStrength : 0;
        this.vfx.update(dt, this.physics, this.race.active ? this.race.rivals : null, this.camera.position, this.env.weatherMode, slipStr);

        // Broadcast local state over NAPMultiplayerBridge if connected (zero-alloc packet)
        const bp = this._bridgePacket;
        bp.x = this.physics.pos.x;
        bp.y = this.physics.pos.y;
        bp.z = this.physics.pos.z;
        bp.qx = this.physics.worldQuat.x;
        bp.qy = this.physics.worldQuat.y;
        bp.qz = this.physics.worldQuat.z;
        bp.qw = this.physics.worldQuat.w;
        bp.speedKmh = this.physics.speedKmh;
        bp.steer = this.physics.steerAngle;
        bp.braking = input.brake;
        bp.nitro = this.physics.nitroActive;
        bp.sirens = false;
        bp.trackS = this.physics.trackU;
        this.bridge.sendLocalState(bp);

        // Smoothly interpolate any connected multiplayer peer vehicles
        for (const entry of this.remoteCars.values()) {
          entry.car.root.position.lerp(entry.targetPos, Math.min(1, dt * 12));
          entry.car.root.quaternion.slerp(entry.targetQuat, Math.min(1, dt * 12));
        }
      }

      // Sync hinged passenger door for TAXI boarding / drop-off animation
      this.supercar.setPassengerDoorOpen(this.taxi && this.taxi.active ? this.taxi.doorOpen : 0);

      // Update hypercar visual mechanics (clearcoat, wheels, active spoiler, brake glow, volumetric headlight cones, blue/violet N2O flames)
      const visualBoost = this.physics.nitroActive || (this.physics.boostPadTimer > 0);
      const cv = this._carVisParams;
      cv.forwardSpeed = this.physics.forwardSpeed;
      cv.speedKmh = this.physics.speedKmh;
      cv.steerAngle = this.physics.steerAngle;
      cv.braking = input.brake;
      cv.driftSlip = this.physics.driftSlip;
      cv.nitroActive = visualBoost;
      cv.grounded = this.physics.grounded;
      cv.suspensionHeave = this.physics.suspensionHeave;
      cv.pitchAngle = this.physics.pitchAngle;
      cv.rollAngle = this.physics.rollAngle;
      cv.inTunnel = this.physics.inTunnel;
      cv.darkness = darkness;
      cv.weatherMode = this.env.weatherMode;
      this.supercar.updateVisuals(dt, cv);

      this._updateCamera(dt);
      this.env.update(dt, this.elapsed, this.camera.position, this.physics.pos);

      // Update zero-extra-pass wet-tarmac puddle reflections & projected taillight/headlight streaks
      if (this.puddles) {
        this.puddles.update(
          this.elapsed,
          this.physics.lastTrackSample,
          this.env.nightFactor,
          this.env.sunsetFactor,
          this.env.weatherMode,
          this.physics.pos,
          this.physics.worldQuat,
          input.brake
        );
      }

      // Baked PMREM already swaps once per weather switch; only poll during continuous 24h auto/clock cycles
      if (this.env.weatherMode === 'auto' || this.env.weatherMode === 'clock') {
        this.envUpdateTimer += dt;
        if (this.envUpdateTimer >= this.envUpdateInterval) {
          this.envUpdateTimer = 0;
          this._updateEnvironmentMap();
        }
      }

      // Update procedural Web Audio engine (zero-alloc params)
      const ap = this._audioParams;
      ap.rpmNorm = this.physics.rpmNorm;
      ap.gear = this.physics.gear;
      ap.speedKmh = this.physics.speedKmh;
      ap.throttle = rawInput.gas ? 1 : 0;
      ap.nitroActive = visualBoost;
      ap.driftSlip = this.physics.driftSlip;
      ap.grounded = this.physics.grounded;
      ap.inTunnel = this.physics.inTunnel;
      ap.onCurb = this.physics.onCurb;
      ap.policeActive = this.started && this.gameMode === 'chase' && this.police.isPursuitActive();
      ap.nearestCopDist = this.police.nearestDist;
      ap.nearestCopApproachSpeed = this.police.nearestApproachSpeed;
      ap.wantedLevel = this.police.wantedLevel;
      ap.bustProgress = this.police.bustProgress;
      ap.paused = !this.started || this.paused;
      this.audio.update(dt, ap);

      if (this.started) {
        this._updateHUD();
      }
    }

    if (this.paused) {
      if (!this.needsPausedRender) return;
      this.needsPausedRender = false;
    }

    // Cinematic Post-Processing Render:
    // Selective HDR Bloom (threshold ~0.85 targeting taillights, N2O flames, streetlamps & sun) + God Rays + Speed Lines + Sunset Glare
    const boostVisual = this.physics.nitroActive || (this.physics.boostPadTimer > 0);
    const speedBlur = THREE.MathUtils.clamp((this.physics.speedKmh - 200) / 160, 0, 0.54);
    const motionBlur = this.started ? Math.min(1.0, speedBlur + (boostVisual ? 0.48 : 0)) : 0;
    const speedLines = this.started
      ? THREE.MathUtils.clamp((this.physics.speedKmh - 200) / 135, 0, 0.78) + (boostVisual ? 0.45 : 0)
      : 0;
    const heatShimmer = this.started && this.cameraMode !== 'hood'
      ? (boostVisual ? 1.0 : THREE.MathUtils.clamp((this.physics.rpmNorm - 0.55) * 0.65, 0, 0.35))
      : 0;
    const sunInfo = this._computeSunScreenParams();

    const pp = this._postParams;
    pp.elapsed = this.elapsed;
    pp.bloomThreshold = 0.85 + this.env.dayFactor * 0.05;
    pp.bloomStrength = 0.42 + this.env.sunsetFactor * 0.18 + this.env.nightFactor * 0.32 + (this.physics.inTunnel ? 0.18 : 0);
    pp.godRayStrength = sunInfo.godRayStrength;
    pp.motionBlur = motionBlur;
    pp.speedLines = Math.min(1.0, speedLines);
    pp.heatShimmer = heatShimmer;
    pp.exposure = 1.05 + this.env.nightFactor * 0.14;
    pp.sunScreen = sunInfo.sunScreen;
    pp.sunFlareVis = sunInfo.sunFlareVis;
    pp.sunsetFactor = this.env.sunsetFactor;
    pp.bustRed = this.gameMode === 'chase' ? this.police.bustProgress : 0;
    this.post.render(this.scene, this.camera, pp);

    if (this._debugFreezeFramesLeft > 0) {
      this._debugFreezeFramesLeft -= 1;
      if (this._debugFreezeFramesLeft === 0) {
        this._debugFrozen = true;
        window.__APEX_READY__ = true;
      }
    }
  }
}

// Boot once DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    window.__APEX_GAME__ = new ApexHorizonGame();
  });
} else {
  window.__APEX_GAME__ = new ApexHorizonGame();
}
