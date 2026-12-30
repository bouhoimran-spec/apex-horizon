// Procedural Web Audio Engine - 100% offline, zero external audio assets
// Synthesizes multi-harmonic racing engine, gear shifts, turbo spool + BOV hiss,
// exhaust crackle, tire screech, tunnel reverb, Doppler police sirens, and impacts.

export class RacingAudioEngine {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.muted = false;
    this.masterVolume = 0.72;
    this.inTunnel = 0; // 0..1 smooth blend
    this.lastGear = 1;
    this.lastThrottle = 0;
    this.boostPressure = 0;
    this.crackleTimer = 0;
    this.sirenPhase = 0;
  }

  init() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
    } catch {
      return;
    }
    const ctx = this.ctx;

    // Master bus & compressor
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -10;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.14;

    this.masterGain.connect(this.compressor);
    this.compressor.connect(ctx.destination);

    // Dry & Tunnel Reverb buses
    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 1.0;
    this.dryBus.connect(this.masterGain);

    this.wetBus = ctx.createGain();
    this.wetBus.gain.value = 0.0;

    // Algorithmic tunnel reverb via impulse response convolver
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = this._createTunnelImpulse(ctx, 1.35, 2.8);
    this.wetFilter = ctx.createBiquadFilter();
    this.wetFilter.type = 'bandpass';
    this.wetFilter.frequency.value = 950;
    this.wetFilter.Q.value = 0.7;

    this.wetBus.connect(this.convolver);
    this.convolver.connect(this.wetFilter);
    this.wetFilter.connect(this.masterGain);

    // Shared noise buffer (2 seconds white noise)
    this.noiseBuffer = this._createNoiseBuffer(ctx, 2.0);

    // --- MULTI-HARMONIC ENGINE SYNTH ---
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0001;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 500;
    this.engineFilter.Q.value = 3.2;

    this.exhaustBody = ctx.createBiquadFilter();
    this.exhaustBody.type = 'peaking';
    this.exhaustBody.frequency.value = 165;
    this.exhaustBody.Q.value = 2.0;
    this.exhaustBody.gain.value = 8;

    this.engineShaper = ctx.createWaveShaper();
    this.engineShaper.curve = this._makeDistortionCurve(18);
    this.engineShaper.oversample = '2x';

    // 4 oscillators for rich V10/V12 hypercar harmonic texture
    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'triangle';
    this.oscMain = ctx.createOscillator();
    this.oscMain.type = 'sawtooth';
    this.oscHarm = ctx.createOscillator();
    this.oscHarm.type = 'sawtooth';
    this.oscScream = ctx.createOscillator();
    this.oscScream.type = 'square';

    this.oscSubGain = ctx.createGain();
    this.oscSubGain.gain.value = 0.42;
    this.oscMainGain = ctx.createGain();
    this.oscMainGain.gain.value = 0.34;
    this.oscHarmGain = ctx.createGain();
    this.oscHarmGain.gain.value = 0.22;
    this.oscScreamGain = ctx.createGain();
    this.oscScreamGain.gain.value = 0.08;

    this.oscSub.connect(this.oscSubGain).connect(this.engineShaper);
    this.oscMain.connect(this.oscMainGain).connect(this.engineShaper);
    this.oscHarm.connect(this.oscHarmGain).connect(this.engineShaper);
    this.oscScream.connect(this.oscScreamGain).connect(this.engineShaper);

    this.engineShaper.connect(this.exhaustBody);
    this.exhaustBody.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.dryBus);
    this.engineGain.connect(this.wetBus);

    this.oscSub.start();
    this.oscMain.start();
    this.oscHarm.start();
    this.oscScream.start();

    // --- TURBO WHINE ---
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 2400;
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0.0001;
    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.dryBus);
    this.turboGain.connect(this.wetBus);
    this.turboOsc.start();

    // --- TIRE SCREECH ---
    this.screechSrc = ctx.createBufferSource();
    this.screechSrc.buffer = this.noiseBuffer;
    this.screechSrc.loop = true;
    this.screechFilter = ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1480;
    this.screechFilter.Q.value = 7.5;
    this.screechFilter2 = ctx.createBiquadFilter();
    this.screechFilter2.type = 'peaking';
    this.screechFilter2.frequency.value = 2400;
    this.screechFilter2.Q.value = 5.0;
    this.screechFilter2.gain.value = 6.0;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0.0001;

    this.screechSrc.connect(this.screechFilter);
    this.screechFilter.connect(this.screechFilter2);
    this.screechFilter2.connect(this.screechGain);
    this.screechGain.connect(this.dryBus);
    this.screechGain.connect(this.wetBus);
    this.screechSrc.start();

    // --- WIND + ROAD NOISE + NITRO JET ---
    this.windSrc = ctx.createBufferSource();
    this.windSrc.buffer = this.noiseBuffer;
    this.windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 380;
    this.windFilter.Q.value = 0.9;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0001;
    this.windSrc.connect(this.windFilter).connect(this.windGain).connect(this.dryBus);
    this.windSrc.start();

    // --- NITRO AFTERBURNER ---
    this.nitroSrc = ctx.createBufferSource();
    this.nitroSrc.buffer = this.noiseBuffer;
    this.nitroSrc.loop = true;
    this.nitroFilter = ctx.createBiquadFilter();
    this.nitroFilter.type = 'bandpass';
    this.nitroFilter.frequency.value = 620;
    this.nitroFilter.Q.value = 1.6;
    this.nitroGain = ctx.createGain();
    this.nitroGain.gain.value = 0.0001;
    this.nitroSrc.connect(this.nitroFilter).connect(this.nitroGain);
    this.nitroGain.connect(this.dryBus);
    this.nitroGain.connect(this.wetBus);
    this.nitroSrc.start();

    // --- DOPPLER POLICE SIREN ---
    this.sirenOsc1 = ctx.createOscillator();
    this.sirenOsc1.type = 'sawtooth';
    this.sirenOsc2 = ctx.createOscillator();
    this.sirenOsc2.type = 'triangle';
    this.sirenFilter = ctx.createBiquadFilter();
    this.sirenFilter.type = 'bandpass';
    this.sirenFilter.frequency.value = 1200;
    this.sirenFilter.Q.value = 2.2;
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0.0001;

    this.sirenOsc1.connect(this.sirenFilter);
    this.sirenOsc2.connect(this.sirenFilter);
    this.sirenFilter.connect(this.sirenGain);
    this.sirenGain.connect(this.dryBus);
    this.sirenGain.connect(this.wetBus);
    this.sirenOsc1.start();
    this.sirenOsc2.start();

    this.started = true;
  }

  _createNoiseBuffer(ctx, duration) {
    const length = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _createTunnelImpulse(ctx, duration, decay) {
    const length = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        // Add subtle early concrete reflections
        const slap = (i % 1900 < 24) ? 1.4 : 1.0;
        data[i] = (Math.random() * 2 - 1) * env * 0.45 * slap;
      }
    }
    return buf;
  }

  _makeDistortionCurve(amount) {
    const samples = 256;
    const curve = new Float32Array(samples);
    const deg = Math.PI / 180;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * deg) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  setVolume(vol) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.04);
    }
  }

  triggerGearShift(isUpshift) {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // Brief ignition cut on upshift + exhaust pop
    this.engineGain.gain.cancelScheduledValues(now);
    this.engineGain.gain.setValueAtTime(0.06, now);
    this.engineGain.gain.exponentialRampToValueAtTime(0.28, now + 0.085);
    this.triggerBackfire(isUpshift ? 0.65 : 0.95);
    if (isUpshift && this.boostPressure > 0.45) {
      this.triggerBOV(this.boostPressure);
    }
  }

  triggerBOV(intensity = 0.7) {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(4200, now);
    filter.frequency.exponentialRampToValueAtTime(1750, now + 0.24);
    filter.Q.value = 3.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 * intensity, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    src.connect(filter).connect(gain);
    gain.connect(this.dryBus);
    gain.connect(this.wetBus);
    src.start(now);
    src.stop(now + 0.3);
  }

  triggerBackfire(intensity = 0.8) {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter).connect(gain);
    gain.connect(this.dryBus);
    gain.connect(this.wetBus);
    src.start(now);
    src.stop(now + 0.18);
  }

  triggerImpact(intensity = 0.7, metallic = false) {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clamped = Math.max(0.1, Math.min(1.0, intensity));

    // Low thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(metallic ? 210 : 120, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.36 * clamped, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(og).connect(this.dryBus);
    osc.start(now);
    osc.stop(now + 0.24);

    // Metallic crunch / scrape burst
    if (metallic) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800, now);
      bp.Q.value = 3.0;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.22 * clamped, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      src.connect(bp).connect(ng).connect(this.dryBus);
      src.start(now);
      src.stop(now + 0.2);
    }
  }

  triggerTaxiDoor(isBoarding = true) {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Damped solid luxury car door thud (96 Hz -> 34 Hz)
    const thudOsc = ctx.createOscillator();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(96, now);
    thudOsc.frequency.exponentialRampToValueAtTime(34, now + 0.12);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(0.32, now + 0.008);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    thudOsc.connect(thudGain).connect(this.dryBus);
    thudOsc.start(now);
    thudOsc.stop(now + 0.17);

    // 2. Crisp mechanical latch click
    if (this.noiseBuffer) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = this.noiseBuffer;
      const clickBp = ctx.createBiquadFilter();
      clickBp.type = 'bandpass';
      clickBp.frequency.setValueAtTime(1900, now);
      clickBp.Q.value = 3.2;
      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.001, now);
      clickGain.gain.linearRampToValueAtTime(0.11, now + 0.005);
      clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      clickSrc.connect(clickBp).connect(clickGain).connect(this.dryBus);
      clickSrc.start(now);
      clickSrc.stop(now + 0.055);
    }

    // 3. Subtle luxury chime (2-note boarding chime or 3-note warm fare payout chime)
    const notes = isBoarding ? [587.33, 880.0] : [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const t0 = now + 0.09 + idx * 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.075, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
      osc.connect(g).connect(this.dryBus);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }

  triggerCountdownBeep(isGo = false) {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const freqs = isGo ? [523.25, 1046.5] : [523.25];
    const dur = isGo ? 0.34 : 0.14;
    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      osc.type = isGo ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isGo ? 0.16 : 0.12, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(g).connect(this.dryBus);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    });
  }

  triggerOvertake() {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Fast aero whoosh
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(750, now);
      bp.frequency.exponentialRampToValueAtTime(2800, now + 0.18);
      bp.Q.value = 2.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      src.connect(bp).connect(g).connect(this.dryBus);
      src.start(now);
      src.stop(now + 0.24);
    }
    // Crisp metallic double chime
    [740, 1108.7].forEach((freq, i) => {
      const t0 = now + i * 0.06;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0008, t0);
      g.gain.linearRampToValueAtTime(0.07, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.22);
      osc.connect(g).connect(this.dryBus);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  triggerBoostPad() {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Rising hyper-turbine sweep
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.26);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.30);
    osc.connect(lp).connect(g).connect(this.dryBus);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  triggerNearMiss() {
    if (!this.started || !this.ctx || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Crisp Doppler wind-whip + high chime
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.16);
      bp.Q.value = 2.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.15, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      src.connect(bp).connect(g).connect(this.dryBus);
      src.start(now);
      src.stop(now + 0.20);
    }
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, now);
    osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.11);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.06, now + 0.01);
    og.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    osc.connect(og).connect(this.dryBus);
    osc.start(now);
    osc.stop(now + 0.20);
  }

  update(dt, state) {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Smooth tunnel reverb mix
    const targetTunnel = state.inTunnel ? 1.0 : 0.0;
    this.inTunnel += (targetTunnel - this.inTunnel) * Math.min(1, dt * 6);
    this.wetBus.gain.setTargetAtTime(this.inTunnel * 0.62, now, 0.05);

    // Engine RPM synthesis (V10/V12 firing harmonic ratios)
    const rpmNorm = Math.max(0.08, Math.min(1.05, state.rpmNorm || 0.12));
    const baseFreq = 38 + rpmNorm * 195 + (state.nitroActive ? 26 : 0);
    const load = state.throttle > 0.1 ? 1.0 : 0.35;

    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.025);
    this.oscMain.frequency.setTargetAtTime(baseFreq, now, 0.025);
    this.oscHarm.frequency.setTargetAtTime(baseFreq * 1.502, now, 0.025);
    this.oscScream.frequency.setTargetAtTime(baseFreq * 2.5, now, 0.025);

    const filterCut = 320 + rpmNorm * 2200 * (0.55 + 0.45 * load) + (state.nitroActive ? 900 : 0);
    this.engineFilter.frequency.setTargetAtTime(filterCut, now, 0.03);
    this.oscScreamGain.gain.setTargetAtTime(0.03 + Math.pow(rpmNorm, 2.2) * 0.13, now, 0.04);

    const targetEngGain = (0.14 + rpmNorm * 0.15) * (0.72 + 0.28 * load) * (state.paused ? 0.05 : 1);
    this.engineGain.gain.setTargetAtTime(targetEngGain, now, 0.04);

    // Gear shifts
    if (state.gear !== this.lastGear) {
      if (state.gear > 0 && this.lastGear > 0 && state.speedKmh > 35) {
        this.triggerGearShift(state.gear > this.lastGear);
      }
      this.lastGear = state.gear;
    }

    // Turbo boost + BOV on sudden lift-off
    if (state.throttle > 0.6 && rpmNorm > 0.45) {
      this.boostPressure = Math.min(1, this.boostPressure + dt * 1.8);
    } else {
      if (this.lastThrottle > 0.6 && state.throttle < 0.2 && this.boostPressure > 0.5) {
        this.triggerBOV(this.boostPressure);
      }
      this.boostPressure = Math.max(0, this.boostPressure - dt * 2.4);
    }
    this.lastThrottle = state.throttle;

    this.turboOsc.frequency.setTargetAtTime(2200 + this.boostPressure * 3400 + rpmNorm * 900, now, 0.04);
    this.turboGain.gain.setTargetAtTime(
      state.paused ? 0.0001 : this.boostPressure * 0.028 * (state.nitroActive ? 1.5 : 1),
      now,
      0.04
    );

    // Exhaust overrun crackle when lifting off at high RPM
    this.crackleTimer -= dt;
    if (state.throttle < 0.1 && rpmNorm > 0.52 && state.speedKmh > 60 && this.crackleTimer <= 0 && !state.paused) {
      this.triggerBackfire(0.32 + Math.random() * 0.35);
      this.crackleTimer = 0.09 + Math.random() * 0.18;
    }

    // Tire screech based on drift slip
    const slip = state.grounded ? Math.max(0, Math.min(1, state.driftSlip || 0)) : 0;
    this.screechFilter.frequency.setTargetAtTime(1250 + slip * 620, now, 0.04);
    this.screechGain.gain.setTargetAtTime(state.paused ? 0.0001 : slip * 0.16, now, 0.04);

    // Wind & speed rush + curb rumble modulation
    const speedFactor = Math.min(1, (state.speedKmh || 0) / 340);
    const curbBoost = state.onCurb ? 0.07 : 0;
    this.windFilter.frequency.setTargetAtTime(state.onCurb ? 140 : 280 + speedFactor * 900, now, 0.05);
    this.windGain.gain.setTargetAtTime(
      state.paused ? 0.0001 : speedFactor * speedFactor * 0.11 + curbBoost,
      now,
      0.05
    );

    // Nitro jet roar
    this.nitroFilter.frequency.setTargetAtTime(520 + speedFactor * 600, now, 0.05);
    this.nitroGain.gain.setTargetAtTime(state.paused || !state.nitroActive ? 0.0001 : 0.22, now, 0.04);

    // Doppler Police Siren + Dynamic Heat Tension Escalation (Wail -> Yelp -> Phaser when boxed in!)
    if (state.policeActive && state.nearestCopDist < 195 && !state.paused) {
      const dist = Math.max(6, state.nearestCopDist);
      const atten = Math.max(0, 1 - dist / 195);
      const heatLvl = state.wantedLevel || 1;
      const tensionBoost = 1.0 + (heatLvl - 1) * 0.10 + (state.bustProgress || 0) * 0.55;
      const sirenVol = Math.min(0.24, atten * atten * 0.16 * tensionBoost);

      const relVel = Math.max(-65, Math.min(65, state.nearestCopApproachSpeed || 0));
      const doppler = 343 / (343 - relVel * 0.78);

      // Escalate siren cadence from slow wail -> fast yelp -> urgent phaser when close or high heat!
      const cadence = (dist < 30 || (state.bustProgress || 0) > 0.15)
        ? 5.8
        : (dist < 62 || heatLvl >= 3 ? 3.4 : 1.65);
      this.sirenPhase += dt * cadence;
      const sweep = 0.5 + 0.5 * Math.sin(this.sirenPhase * Math.PI * 2);
      const freq1 = (670 + sweep * (660 + heatLvl * 28)) * doppler;
      const freq2 = (698 + sweep * (680 + heatLvl * 30)) * doppler * 1.008;

      this.sirenOsc1.frequency.setTargetAtTime(freq1, now, 0.018);
      this.sirenOsc2.frequency.setTargetAtTime(freq2, now, 0.018);
      this.sirenFilter.frequency.setTargetAtTime(freq1 * (1.2 + (state.bustProgress || 0) * 0.45), now, 0.025);
      this.sirenGain.gain.setTargetAtTime(sirenVol, now, 0.04);
    } else {
      this.sirenGain.gain.setTargetAtTime(0.0001, now, 0.08);
    }
  }
}
