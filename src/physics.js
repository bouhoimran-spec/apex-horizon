import * as THREE from 'three';
import { HyperSupercar, PoliceInterceptor } from './car.js';

const GEAR_SPEEDS = [0, 62, 112, 164, 218, 272, 326, 415]; // km/h thresholds for 7-speed sequential gearbox

export class VehiclePhysics {
  constructor(track, supercar, callbacks = {}) {
    this.track = track;
    this.car = supercar;
    this.cb = callbacks;

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.heading = 0; // yaw in radians (0 means facing -Z)
    this.yawRate = 0;

    this.forwardSpeed = 0; // m/s
    this.lateralSpeed = 0; // m/s
    this.vy = 0;
    this.grounded = true;
    this.airTime = 0;
    this.airStartPos = new THREE.Vector3();

    // Independent suspension & weight transfer state
    this.suspensionHeave = 0;
    this.suspensionVel = 0;
    this.pitchAngle = 0;
    this.rollAngle = 0;
    this.steerAngle = 0;

    // Telemetry
    this.speedKmh = 0;
    this.gear = 1;
    this.rpmNorm = 0.15;
    this.nitro = 1.0; // 0..1
    this.nitroActive = false;
    this.driftSlip = 0; // 0..1
    this.isDrifting = false;
    this.driftScore = 0;
    this.currentDriftChain = 0;
    this.driftComboTimer = 0;
    this.totalScore = 0;

    // Track progress & lap timing
    this.trackU = 0.0;
    this.lastTrackU = 0.0;
    this.lap = 1;
    this.lapTime = 0;
    this.bestLapTime = null;
    this.inTunnel = false;
    this.onCurb = false;
    this.scrapingWall = false;
    this.scrapeSide = 0;

    this.lastTrackSample = null;
    this.worldQuat = new THREE.Quaternion();
    this.wasOnRamp = false;
    this.lastRampSlope = 0;

    // Scratch vectors for 4-wheel slope sampling (zero per-frame GC churn)
    this._wFL = new THREE.Vector3();
    this._wFR = new THREE.Vector3();
    this._wRL = new THREE.Vector3();
    this._wRR = new THREE.Vector3();
    this._prevPos = new THREE.Vector3();

    this.resetToStart();
  }

  resetToStart() {
    this.placeAtTrackU(0.004, 0, 0);
    this.nitro = 1.0;
    this.lap = 1;
    this.lapTime = 0;
    this.currentDriftChain = 0;
    this.driftScore = 0;
  }

  placeAtTrackU(u, lateral = 0, speedMs = 0) {
    const wrappedU = ((u % 1) + 1) % 1;
    const f = this.track.getFrameAtU(wrappedU);
    const clampedLat = THREE.MathUtils.clamp(lateral, -(this.track.halfWidth - 1.2), this.track.halfWidth - 1.2);
    const pt = this.track.getTrackPoint(wrappedU * this.track.totalLength, clampedLat);
    this.pos.copy(pt);
    // Heading where local -Z aligns with frame.tangent
    this.heading = Math.atan2(-f.tangent.x, -f.tangent.z);
    this.forwardSpeed = speedMs;
    this.lateralSpeed = 0;
    this.vel.copy(f.tangent).multiplyScalar(speedMs);
    this.vy = 0;
    this.yawRate = 0;
    this.grounded = true;
    this.airTime = 0;
    this.suspensionHeave = 0;
    this.suspensionVel = 0;
    this.pitchAngle = 0;
    this.rollAngle = 0;
    this.steerAngle = 0;
    this.trackU = wrappedU;
    this.lastTrackU = wrappedU;
    this.speedKmh = Math.abs(speedMs) * 3.6;
    this.wasOnRamp = false;
    this.lastRampSlope = 0;
    this.lastTrackSample = this.track.sampleAtPosition(this.pos, this.trackU);
    this._syncTransform(this.lastTrackSample, true);
  }

  resetToNearestRoad() {
    const sample = this.track.sampleAtPosition(this.pos, this.trackU);
    this.placeAtTrackU(sample.u, 0, Math.max(12, this.forwardSpeed * 0.45));
  }

  // Sample exact road/bridge/curb/ramp height under all 4 wheel contact points
  _sampleFourWheels(centerPos, heading, uHint) {
    const sinH = Math.sin(heading);
    const cosH = Math.cos(heading);
    const fwdX = -sinH;
    const fwdZ = -cosH;
    const rightX = cosH;
    const rightZ = -sinH;

    const wheelOffsets = [
      { out: this._wFL, rx: -0.92, fz: 1.42 },
      { out: this._wFR, rx: 0.92, fz: 1.42 },
      { out: this._wRL, rx: -0.95, fz: -1.38 },
      { out: this._wRR, rx: 0.95, fz: -1.38 },
    ];

    let ySum = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheelOffsets[i];
      w.out.set(
        centerPos.x + rightX * w.rx + fwdX * w.fz,
        centerPos.y,
        centerPos.z + rightZ * w.rx + fwdZ * w.fz
      );
      const ws = this.track.sampleAtPosition(w.out, uHint);
      w.out.y = ws.groundY;
      ySum += ws.groundY;
    }

    return ySum * 0.25;
  }

  update(dt, input) {
    const clampedDt = Math.min(dt, 0.04);
    this.lapTime += clampedDt;
    this._prevPos.copy(this.pos);

    const throttle = input.gas ? 1 : 0;
    const braking = input.brake ? 1 : 0;
    const steerInput = Math.max(-1, Math.min(1, input.steer || 0)); // +1 left, -1 right

    // Nitro boost logic
    const wantsNitro = Boolean(input.nitro) && this.nitro > 0.04 && (throttle > 0 || this.forwardSpeed > 14);
    this.nitroActive = wantsNitro;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - clampedDt * 0.24);
    } else {
      const driftBonus = this.isDrifting ? 0.16 : 0;
      const speedBonus = this.speedKmh > 180 ? 0.045 : 0.025;
      this.nitro = Math.min(1, this.nitro + clampedDt * (speedBonus + driftBonus));
    }

    // Smooth steering wheel response
    const steerResponse = this.isDrifting ? 9.5 : 8.0;
    this.steerAngle += (steerInput - this.steerAngle) * Math.min(1, clampedDt * steerResponse);

    // Forward & Right horizontal basis from current heading (-Z forward, +X right)
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const fwdX = -sinH;
    const fwdZ = -cosH;

    // Sample track under car
    const sample = this.track.sampleAtPosition(this.pos, this.trackU);
    this.lastTrackSample = sample;
    const prevGroundY = sample.groundY;

    // Detect lap completion across u=0
    const prevU = this.trackU;
    this.trackU = sample.u;
    if (prevU > 0.85 && this.trackU < 0.15 && this.lapTime > 12) {
      if (this.bestLapTime === null || this.lapTime < this.bestLapTime) {
        this.bestLapTime = this.lapTime;
      }
      this.lap += 1;
      if (this.cb.onLapComplete) this.cb.onLapComplete(this.lap - 1, this.lapTime, this.bestLapTime);
      this.lapTime = 0;
    }

    this.inTunnel = sample.inTunnel;
    this.onCurb = sample.onCurb && this.grounded;

    // Longitudinal acceleration / braking / aero drag / slope gravity
    const maxSpeedMs = this.nitroActive ? 114.0 : 99.5; // ~410 km/h Nitro, ~358 km/h top
    const speedRatio = Math.min(1, Math.abs(this.forwardSpeed) / maxSpeedMs);
    let longAccel = 0;

    if (this.grounded) {
      if (throttle > 0) {
        const engineForce = (34.0 * (1.0 - speedRatio * 0.62) + (this.nitroActive ? 26.0 : 0));
        longAccel += engineForce;
      } else if (this.nitroActive) {
        longAccel += 28.0;
      }

      if (braking > 0) {
        if (this.forwardSpeed > 2.2) {
          longAccel -= 44.0; // Carbon-ceramic brakes
        } else {
          longAccel -= 16.0; // Reverse
        }
      }

      // Natural engine braking & aerodynamic drag
      const drag = 0.0024 * this.forwardSpeed * Math.abs(this.forwardSpeed) + 0.14 * this.forwardSpeed;
      longAccel -= drag;

      // Track slope gravity component along heading
      const slopeY = sample.frame.tangent.y * (fwdX * sample.frame.tangent.x + fwdZ * sample.frame.tangent.z);
      longAccel -= slopeY * 14.0;
    } else {
      longAccel -= 0.0008 * this.forwardSpeed * Math.abs(this.forwardSpeed);
    }

    this.forwardSpeed += longAccel * clampedDt;
    this.forwardSpeed = Math.max(-24, Math.min(maxSpeedMs, this.forwardSpeed));

    // Steering & Progressive Grip-to-Drift Lateral Dynamics
    const absFwd = Math.abs(this.forwardSpeed);
    const dirSign = this.forwardSpeed >= -0.5 ? 1 : -1;

    const speedTurnScale = THREE.MathUtils.clamp(absFwd / 12.0, 0, 1) * (1.0 - THREE.MathUtils.clamp((absFwd - 28) / 130, 0, 0.44));
    const driftInitiation = (braking > 0 && absFwd > 24 && Math.abs(this.steerAngle) > 0.25) ||
      (absFwd > 42 && Math.abs(this.steerAngle) > 0.72);

    const targetYawRate = this.steerAngle * dirSign * (driftInitiation ? 2.45 : 1.85) * speedTurnScale;
    if (this.grounded) {
      this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, clampedDt * (driftInitiation ? 6.5 : 10.5));
    } else {
      this.yawRate *= Math.pow(0.25, clampedDt);
    }
    this.heading += this.yawRate * clampedDt;

    // Centrifugal lateral push -> progressive grip-to-drift slip
    if (this.grounded) {
      const centrifugal = this.yawRate * this.forwardSpeed * (driftInitiation ? 0.44 : 0.22);
      this.lateralSpeed += centrifugal * clampedDt;

      const lateralGrip = driftInitiation ? 3.1 : 7.8;
      this.lateralSpeed *= Math.exp(-lateralGrip * clampedDt);
      this.lateralSpeed = THREE.MathUtils.clamp(this.lateralSpeed, -28, 28);

      if (absFwd > 8) {
        this.lateralSpeed += Math.sin(sample.frame.bank) * 3.2 * clampedDt;
      }

      const slipRatio = absFwd > 14 ? Math.abs(this.lateralSpeed) / Math.max(18, absFwd) : 0;
      const brakeLock = braking > 0 && absFwd > 20 ? 0.42 : 0;
      this.driftSlip = THREE.MathUtils.clamp(slipRatio * 2.4 + brakeLock, 0, 1);
      this.isDrifting = absFwd > 18 && slipRatio > 0.14;
    } else {
      this.driftSlip = 0;
      this.isDrifting = false;
    }

    // Track live drift scoring
    if (this.isDrifting) {
      const pts = Math.round(this.driftSlip * absFwd * clampedDt * 8.5);
      this.currentDriftChain += pts;
      this.driftScore += pts;
      this.totalScore += pts;
      this.driftComboTimer = 1.6;
    } else if (this.driftComboTimer > 0) {
      this.driftComboTimer -= clampedDt;
      if (this.driftComboTimer <= 0) {
        this.currentDriftChain = 0;
      }
    }

    // Integrate world XZ motion
    const newSin = Math.sin(this.heading);
    const newCos = Math.cos(this.heading);
    const vx = -newSin * this.forwardSpeed + newCos * this.lateralSpeed;
    const vz = -newCos * this.forwardSpeed - newSin * this.lateralSpeed;
    this.vel.x = vx;
    this.vel.z = vz;

    this.pos.x += vx * clampedDt;
    this.pos.z += vz * clampedDt;

    // Re-sample track at updated XZ for exact elevation, ramp launch & strict collisions
    let nextSample = this.track.sampleAtPosition(this.pos, this.trackU);

    // Strict Step-Height Obstacle Collision (blocks hitting the vertical side or back wall of a jump ramp!)
    if (this.grounded && !this.wasOnRamp && nextSample.onRamp && (nextSample.groundY - prevGroundY) > 0.65) {
      this.pos.x = this._prevPos.x;
      this.pos.z = this._prevPos.z;
      this.forwardSpeed *= 0.68;
      this.lateralSpeed = -Math.sign(this.lateralSpeed || 1) * 5.0;
      nextSample = this.track.sampleAtPosition(this.pos, this.trackU);
      this.scrapingWall = true;
      this.scrapeSide = Math.sign(nextSample.lateral || 1);
      if (this.cb.onWallScrape) this.cb.onWallScrape(this.scrapeSide, Math.abs(this.forwardSpeed) + 12);
    }

    // Strict Continuous Guardrail Wall Collision & Bounce/Scrape (NEVER passes through rails/walls!)
    this.scrapingWall = false;
    this.scrapeSide = 0;
    if (Math.abs(nextSample.lateral) > nextSample.maxLateral) {
      const side = Math.sign(nextSample.lateral);
      const clampedLat = side * nextSample.maxLateral;
      const wallPos = nextSample.frame.pos.clone().addScaledVector(nextSample.frame.right, clampedLat);
      this.pos.x = wallPos.x;
      this.pos.z = wallPos.z;

      // Compute impact angle against rail for realistic bounce & speed loss
      const trackHeading = Math.atan2(-nextSample.frame.tangent.x, -nextSample.frame.tangent.z);
      let dH = trackHeading - this.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;

      const impactFactor = Math.min(1, Math.abs(Math.sin(dH)));
      // Smoothly deflect heading back along guardrail + bounce inward
      this.heading += dH * Math.min(1, clampedDt * 11.0 + impactFactor * 0.35);
      this.lateralSpeed = -side * Math.max(3.2, Math.abs(this.lateralSpeed) * 0.42 + impactFactor * 6.0);
      this.forwardSpeed *= 1.0 - Math.min(0.28, clampedDt * 2.6 + impactFactor * 0.14);

      nextSample = this.track.sampleAtPosition(this.pos, this.trackU);
      if (Math.abs(this.forwardSpeed) > 8) {
        this.scrapingWall = true;
        this.scrapeSide = side;
        if (this.cb.onWallScrape) this.cb.onWallScrape(side, Math.abs(this.forwardSpeed));
      }
    }

    this.lastTrackSample = nextSample;
    this.trackU = nextSample.u;

    // 4-wheel exact ground elevation on hills, slopes, bridges, curbs & ramps
    const wheelAvgY = this._sampleFourWheels(this.pos, this.heading, this.trackU);
    const targetGroundY = Math.max(nextSample.groundY, wheelAvgY);

    // Ramp Launch detection
    if (this.grounded && this.wasOnRamp && !nextSample.onRamp && this.forwardSpeed > 22) {
      this.grounded = false;
      this.vy = Math.max(8.5, this.forwardSpeed * this.lastRampSlope * 1.18);
      this.airTime = 0;
      this.airStartPos.copy(this.pos);
    }
    this.wasOnRamp = nextSample.onRamp;
    this.lastRampSlope = nextSample.rampSlope;

    // Vertical & Suspension Physics
    if (this.grounded) {
      const heightDiff = targetGroundY - this.pos.y;
      if (nextSample.nearRampLip && this.forwardSpeed > 24) {
        this.vy = this.forwardSpeed * nextSample.rampSlope * 1.12;
      }
      if (heightDiff < -0.65 && this.forwardSpeed > 52) {
        this.grounded = false;
        this.airTime = 0;
        this.airStartPos.copy(this.pos);
      } else {
        this.pos.y = targetGroundY;
        this.vy = 0;
      }
    } else {
      this.airTime += clampedDt;
      this.vy -= 21.5 * clampedDt;
      this.pos.y += this.vy * clampedDt;

      if (this.pos.y <= targetGroundY) {
        const impactVel = Math.abs(this.vy);
        this.pos.y = targetGroundY;
        this.vy = 0;
        this.grounded = true;
        this.suspensionVel -= Math.min(2.6, impactVel * 0.22);

        const jumpDist = this.pos.distanceTo(this.airStartPos);
        if (this.airTime > 0.35 && this.cb.onLanding) {
          this.cb.onLanding(impactVel, jumpDist);
        }
        if (jumpDist > 18) {
          this.totalScore += Math.round(jumpDist * 15);
          this.nitro = Math.min(1, this.nitro + 0.18);
        }
        this.airTime = 0;
      }
    }

    // Independent Suspension Spring-Damper + Weight Transfer (Pitch & Roll)
    const springK = 52.0;
    const damperC = 9.2;
    const curbJitter = this.onCurb ? Math.sin(this.pos.x * 4.5 + this.pos.z * 4.5) * 0.042 : 0;
    const springAcc = -springK * (this.suspensionHeave - curbJitter) - damperC * this.suspensionVel;
    this.suspensionVel += springAcc * clampedDt;
    this.suspensionHeave += this.suspensionVel * clampedDt;
    this.suspensionHeave = THREE.MathUtils.clamp(this.suspensionHeave, -0.16, 0.14);

    // Pitch: squat back on acceleration/Nitro, dive forward on braking
    const targetPitch = this.grounded
      ? THREE.MathUtils.clamp(longAccel * 0.0022, -0.075, 0.07)
      : THREE.MathUtils.clamp(this.vy * 0.020, -0.22, 0.26);
    this.pitchAngle += (targetPitch - this.pitchAngle) * Math.min(1, clampedDt * 9.5);

    // Roll: lean outward on corners & drifts
    const lateralG = this.yawRate * this.forwardSpeed * 0.0040;
    const targetRoll = this.grounded ? THREE.MathUtils.clamp(-lateralG, -0.10, 0.10) : 0;
    this.rollAngle += (targetRoll - this.rollAngle) * Math.min(1, clampedDt * 9.0);

    // Speed, 7-Speed Sequential Gear & RPM telemetry
    this.speedKmh = Math.abs(this.forwardSpeed) * 3.6;
    const prevGear = this.gear;
    if (this.forwardSpeed < -0.6) {
      this.gear = -1;
      this.rpmNorm = THREE.MathUtils.clamp(0.2 + this.speedKmh / 65, 0.2, 0.95);
    } else {
      let g = 1;
      for (let i = 1; i <= 7; i++) {
        if (this.speedKmh >= GEAR_SPEEDS[i - 1]) g = i;
      }
      this.gear = g;
      const gMin = GEAR_SPEEDS[g - 1] * 0.72;
      const gMax = GEAR_SPEEDS[g];
      this.rpmNorm = THREE.MathUtils.clamp(0.16 + ((this.speedKmh - gMin) / Math.max(20, gMax - gMin)) * 0.84, 0.14, 1.0);
    }
    if (this.gear !== prevGear && this.gear > 0 && prevGear > 0 && this.speedKmh > 40) {
      this.car.triggerBackfire(this.gear < prevGear ? 1.1 : 0.75);
    }

    this._syncTransform(nextSample, false);
  }

  _syncTransform(sample, snap = false) {
    let targetQuat;

    if (this.grounded) {
      // Exact 4-wheel plane orientation: front-rear slope pitch + left-right banking roll
      this._sampleFourWheels(this.pos, this.heading, sample.u);
      const frontMid = new THREE.Vector3().addVectors(this._wFL, this._wFR).multiplyScalar(0.5);
      const rearMid = new THREE.Vector3().addVectors(this._wRL, this._wRR).multiplyScalar(0.5);
      const leftMid = new THREE.Vector3().addVectors(this._wFL, this._wRL).multiplyScalar(0.5);
      const rightMid = new THREE.Vector3().addVectors(this._wFR, this._wRR).multiplyScalar(0.5);

      const forward = new THREE.Vector3().subVectors(frontMid, rearMid).normalize();
      const rawRight = new THREE.Vector3().subVectors(rightMid, leftMid).normalize();
      const trueUp = new THREE.Vector3().crossVectors(rawRight, forward).normalize();
      // Ensure trueUp points upward (+Y)
      if (trueUp.y < 0) trueUp.negate();
      const right = new THREE.Vector3().crossVectors(forward, trueUp).normalize();

      const rotMat = new THREE.Matrix4().makeBasis(right, trueUp, forward.clone().negate());
      targetQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat);
    } else {
      const sinH = Math.sin(this.heading);
      const cosH = Math.cos(this.heading);
      const forward = new THREE.Vector3(-sinH, 0, -cosH).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(forward, up).normalize();
      const rotMat = new THREE.Matrix4().makeBasis(right, up, forward.clone().negate());
      targetQuat = new THREE.Quaternion().setFromRotationMatrix(rotMat);
    }

    if (snap) {
      this.worldQuat.copy(targetQuat);
    } else {
      this.worldQuat.slerp(targetQuat, this.grounded ? 0.44 : 0.08);
    }
    this.car.root.position.copy(this.pos);
    this.car.root.quaternion.copy(this.worldQuat);
  }
}

// Intense Active Police Chase Manager:
// Aggressive 2-4 AI Interceptors (catch-up, overtake, block/weave, PIT maneuvers),
// Pooled Dynamic Red/Blue Road Lights, Roadblocks, Speeding Pursuit Trigger & Wanted Level 1★–5★
export class PoliceChaseManager {
  constructor(scene, track, callbacks = {}) {
    this.scene = scene;
    this.track = track;
    this.cb = callbacks;

    this.active = true; // Active in 'chase' mode
    this.speedingPursuit = false; // Triggered dynamically in solo mode when speeding > 280 km/h
    this.speedingTimer = 0;
    this.evadeTimer = 0;

    this.wantedLevel = 1; // 1..5 stars
    this.heatProgress = 1.0; // 0..5 continuous heat
    this.bustProgress = 0; // 0..1 (1 = busted!)
    this.takedowns = 0;
    this.busted = false;
    this.aiClock = 0;

    this.units = [];
    this.roadblockGroup = new THREE.Group();
    this.scene.add(this.roadblockGroup);
    this.roadblock = null;
    this.roadblockCooldown = 14;

    this.nearestDist = 999;
    this.nearestApproachSpeed = 0;
    this.maxUnits = 4;

    // Constant-count pool of 2 dynamic scene PointLights cast onto the wet road by the 2 nearest Police Interceptors!
    this.sirenLightPool = [
      new THREE.PointLight(0xff1826, 0, 56, 1.55),
      new THREE.PointLight(0x1888ff, 0, 56, 1.55),
    ];
    for (const pl of this.sirenLightPool) {
      this.scene.add(pl);
    }

    this._initUnits();
  }

  isPursuitActive() {
    return this.active || this.speedingPursuit;
  }

  _initUnits() {
    for (let i = 0; i < this.maxUnits; i++) {
      // PointLights are handled by our smart 2-light proximity pool so shader light count stays fixed
      const model = new PoliceInterceptor(false);
      model.root.visible = false;
      this.scene.add(model.root);
      this.units.push({
        id: i,
        model,
        active: false,
        role: i % 2 === 0 ? 'pursuer' : 'blocker',
        u: 0,
        lateral: 0,
        speed: 55,
        targetLateral: 0,
        steerVisual: 0,
        pos: new THREE.Vector3(),
        stunTimer: 0,
        flankSide: i % 2 === 0 ? -1 : 1,
      });
    }
  }

  setModeActive(isChase) {
    this.active = isChase;
    this.speedingPursuit = false;
    this.speedingTimer = 0;
    this.evadeTimer = 0;
    this.reset();
  }

  reset(playerU = 0.004) {
    this.wantedLevel = this.active ? 1 : 0;
    this.heatProgress = this.active ? 1.0 : 0;
    this.bustProgress = 0;
    this.takedowns = 0;
    this.busted = false;
    this.speedingPursuit = false;
    this.speedingTimer = 0;
    this.evadeTimer = 0;
    this.roadblockCooldown = 16;
    this._clearRoadblock();

    for (const pl of this.sirenLightPool) pl.intensity = 0;

    for (const unit of this.units) {
      unit.active = false;
      unit.model.root.visible = false;
      unit.stunTimer = 0;
    }

    if (this.active) {
      // Spawn 2 aggressive Interceptors immediately (one closing behind, one ahead to weave/block!)
      const len = this.track.totalLength;
      this._spawnUnit(0, playerU - 42 / len, -3.4, 62);
      this._spawnUnit(1, playerU + 88 / len, 3.4, 48);
    }
  }

  _spawnUnit(idx, u, lateral, initialSpeed = 62) {
    const unit = this.units[idx];
    const wrappedU = ((u % 1) + 1) % 1;
    const clampedLat = THREE.MathUtils.clamp(lateral, -9.2, 9.2);
    const s = wrappedU * this.track.totalLength;
    const f = this.track.getFrameAtU(wrappedU);
    const pt = this.track.getTrackPoint(s, clampedLat);

    unit.active = true;
    unit.u = wrappedU;
    unit.lateral = clampedLat;
    unit.targetLateral = clampedLat;
    unit.speed = initialSpeed;
    unit.stunTimer = 0;
    unit.pos.copy(pt);
    unit.model.root.position.copy(pt);

    const normal = this.track.getTrackNormal(s, clampedLat);
    const fwd = f.tangent.clone().addScaledVector(normal, -f.tangent.dot(normal)).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, normal).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(right, normal, fwd.clone().negate());
    unit.model.root.quaternion.setFromRotationMatrix(rotMat);
    unit.model.root.visible = true;
  }

  _clearRoadblock() {
    while (this.roadblockGroup.children.length > 0) {
      this.roadblockGroup.remove(this.roadblockGroup.children[0]);
    }
    this.roadblock = null;
  }

  _spawnRoadblockAhead(playerU) {
    this._clearRoadblock();
    const rbU = (playerU + 0.082) % 1;
    const f = this.track.getFrameAtU(rbU);
    if (f.inTunnel) return;

    const gapSide = Math.random() > 0.5 ? 1 : -1;
    const gapCenter = gapSide * 5.8;

    const rotMat = new THREE.Matrix4().makeBasis(f.right, f.up, f.tangent);
    const baseQ = new THREE.Quaternion().setFromRotationMatrix(rotMat);

    const cars = [];
    const blockOffsets = gapSide > 0 ? [-6.5, -1.0] : [1.0, 6.5];
    for (const lat of blockOffsets) {
      const cop = new PoliceInterceptor(false);
      const p = this.track.getTrackPoint(rbU * this.track.totalLength, lat);
      cop.root.position.copy(p);
      cop.root.quaternion.copy(baseQ);
      cop.root.rotateY(lat < 0 ? 1.15 : -1.15);
      this.roadblockGroup.add(cop.root);
      cars.push({ cop, pos: p, lateral: lat });
    }

    // Glowing Red/Amber Hazard Flares
    const flareMat = new THREE.MeshStandardMaterial({
      color: 0xff3b1a,
      emissive: 0xff2808,
      emissiveIntensity: 5.0,
    });
    const flareGeo = new THREE.SphereGeometry(0.28, 8, 8);
    for (let lx = -9; lx <= 9; lx += 3.0) {
      if (Math.abs(lx - gapCenter) < 3.6) continue;
      const flare = new THREE.Mesh(flareGeo, flareMat);
      flare.position.copy(f.pos).addScaledVector(f.right, lx).addScaledVector(f.up, 0.25)
        .addScaledVector(f.tangent, -4.5);
      this.roadblockGroup.add(flare);
    }

    this.roadblock = { u: rbU, cars, gapCenter, passed: false };
  }

  update(dt, player, enableExtraLights = true) {
    // Strictly NO police in Pure Racing (RACE) mode!
    if (!this.active) {
      this.nearestDist = 999;
      this.nearestApproachSpeed = 0;
      for (const pl of this.sirenLightPool) pl.intensity = 0;
      return;
    }

    const clampedDt = Math.min(dt, 0.04);
    this.aiClock += clampedDt;

    // Escalate Wanted Level 1★ -> 5★ with speed, pursuit duration & takedowns
    if (!this.busted) {
      const speedHeat = player.speedKmh > 150 ? 0.095 : (player.speedKmh > 80 ? 0.052 : 0.025);
      this.heatProgress = Math.min(5.0, this.heatProgress + clampedDt * speedHeat);
      const nextWanted = Math.max(1, Math.min(5, Math.floor(this.heatProgress)));
      if (nextWanted !== this.wantedLevel) {
        this.wantedLevel = nextWanted;
        if (this.cb.onWantedChange) this.cb.onWantedChange(this.wantedLevel);
      }
    }

    // Active Interceptor count scales from 2 (1★) -> 3 (2★-3★) -> 4 (4★-5★)
    const desiredUnits = Math.min(this.maxUnits, this.wantedLevel >= 4 ? 4 : (this.wantedLevel >= 2 ? 3 : 2));
    const totalLen = this.track.totalLength;
    for (let i = 0; i < desiredUnits; i++) {
      if (!this.units[i].active) {
        const offsetM = i % 2 === 0 ? -(52 + i * 16) : (95 + i * 24);
        const startSpd = i % 2 === 0
          ? Math.max(62, player.forwardSpeed + 22)
          : Math.max(42, player.forwardSpeed - 8);
        this._spawnUnit(i, player.trackU + offsetM / totalLen, (i % 2 === 0 ? -1 : 1) * 4.0, startSpd);
      }
    }

    // Roadblocks at Wanted Level 3★+
    this.roadblockCooldown -= clampedDt;
    if (this.wantedLevel >= 3 && !this.roadblock && this.roadblockCooldown <= 0 && player.speedKmh > 80) {
      this._spawnRoadblockAhead(player.trackU);
      this.roadblockCooldown = 24;
    }

    const lightCandidates = [];

    if (this.roadblock) {
      for (const rc of this.roadblock.cars) {
        rc.cop.updateSirens(clampedDt, 0, false, 0);
        const dist = player.pos.distanceTo(rc.pos);
        lightCandidates.push({ dist, pos: rc.pos, hex: rc.cop.currentSirenHex, strength: rc.cop.currentSirenStrength });

        // Strict solid collision with stationary roadblock interceptors
        if (dist < 3.65) {
          const push = new THREE.Vector3().subVectors(player.pos, rc.pos).setY(0);
          const pLen = push.length() || 0.01;
          push.divideScalar(pLen);
          player.pos.addScaledVector(push, 3.65 - dist);
          player.forwardSpeed *= 0.56;
          player.lateralSpeed += push.x * 7.0;
          if (this.cb.onPoliceCollision) this.cb.onPoliceCollision(player.pos, true);
        }
      }
      let duRB = this.roadblock.u - player.trackU;
      if (duRB > 0.5) duRB -= 1;
      if (duRB < -0.5) duRB += 1;
      if (duRB < -0.03) {
        if (!this.roadblock.passed) {
          this.roadblock.passed = true;
          player.totalScore += 350;
          player.nitro = Math.min(1, player.nitro + 0.22);
          if (this.cb.onRoadblockEvaded) this.cb.onRoadblockEvaded();
        }
        this._clearRoadblock();
      }
    }

    // Update each active AI Police Interceptor on the unified track spline
    let nearestDist = 999;
    let nearestApproach = 0;
    let closeCopCount = 0;
    const playerLat = player.lastTrackSample ? player.lastTrackSample.lateral : 0;

    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (!unit.active) continue;

      // Signed distance along spline from cop to player (+ means player is ahead of cop)
      let du = player.trackU - unit.u;
      if (du > 0.5) du -= 1;
      if (du < -0.5) du += 1;
      const distAlong = du * totalLen;

      // In Chase mode, relentlessly respawn units that fall too far behind/ahead; in Solo speeding pursuit, allow evasion!
      if (distAlong > 240 || distAlong < -210) {
        if (this.active) {
          const respawnAhead = i % 2 === 1 && player.forwardSpeed > 35;
          const offsetM = respawnAhead ? (115 + i * 18) : -(58 + i * 14);
          const spd = respawnAhead ? Math.max(40, player.forwardSpeed - 10) : Math.max(66, player.forwardSpeed + 26);
          this._spawnUnit(i, player.trackU + offsetM / totalLen, (i % 2 === 0 ? -4.2 : 4.2), spd);
          continue;
        }
      }

      if (unit.stunTimer > 0) {
        unit.stunTimer -= clampedDt;
        unit.speed *= Math.pow(0.24, clampedDt);
      } else {
        const playerSpd = Math.max(0, player.forwardSpeed);
        let desiredSpeed = Math.max(42, playerSpd + 8 + this.wantedLevel * 3.0);

        if (distAlong > 18) {
          // Aggressive catch-up surge to match and overtake the player!
          desiredSpeed = Math.min(124, Math.max(64, playerSpd + 28 + this.wantedLevel * 3.0));
        } else if (distAlong > 0) {
          // Pull right alongside & push slightly ahead to box/PIT
          desiredSpeed = Math.min(118, Math.max(44, playerSpd + 10 + this.wantedLevel * 1.8));
        } else if (distAlong > -18) {
          // Just ahead of player: pace slightly slower and weave to block!
          desiredSpeed = Math.max(22, playerSpd - 4);
        } else {
          // Well ahead: slow down to force an intercept/rolling roadblock
          desiredSpeed = Math.max(26, playerSpd - 16);
        }

        const accelRate = desiredSpeed > unit.speed ? 3.8 : 4.5;
        unit.speed += (desiredSpeed - unit.speed) * Math.min(1, clampedDt * accelRate);

        // Tactical Steering: Weave to block ahead, flank & PIT-nudge alongside!
        if (distAlong < -4 && distAlong > -65) {
          // Rolling blocker weaving directly into player's projected lane
          const weave = Math.sin(this.aiClock * 2.6 + i * 2.1) * 2.1;
          unit.targetLateral = THREE.MathUtils.clamp(playerLat + weave, -9.0, 9.0);
        } else if (Math.abs(distAlong) <= 10) {
          // Close-quarters PIT maneuver pressure
          unit.targetLateral = THREE.MathUtils.clamp(playerLat + unit.flankSide * 1.85, -9.2, 9.2);
        } else {
          // Closing from behind: align to flank side
          unit.targetLateral = THREE.MathUtils.clamp(playerLat + unit.flankSide * 2.8, -9.0, 9.0);
        }
      }

      // Advance along unified spline
      unit.u = (((unit.u + (unit.speed * clampedDt) / totalLen) % 1) + 1) % 1;
      const latDelta = unit.targetLateral - unit.lateral;
      const latStep = latDelta * Math.min(1, clampedDt * 3.4);
      unit.lateral = THREE.MathUtils.clamp(unit.lateral + latStep, -9.6, 9.6);
      unit.steerVisual = THREE.MathUtils.clamp(-latDelta * 0.08, -0.45, 0.45);

      const sUnit = unit.u * totalLen;
      const f = this.track.getFrameAtU(unit.u);
      const surfacePt = this.track.getTrackPoint(sUnit, unit.lateral);
      const surfaceNorm = this.track.getTrackNormal(sUnit, unit.lateral);

      unit.pos.copy(surfacePt);
      unit.model.root.position.copy(surfacePt);

      // Align interceptor cleanly to 3D road slope, banking & subtle lane-change yaw
      const laneYaw = THREE.MathUtils.clamp(-latStep / Math.max(0.25, unit.speed * clampedDt), -0.22, 0.22);
      const fwd = f.tangent.clone().addScaledVector(f.right, -laneYaw).normalize();
      fwd.addScaledVector(surfaceNorm, -fwd.dot(surfaceNorm)).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, surfaceNorm).normalize();
      const rotMat = new THREE.Matrix4().makeBasis(right, surfaceNorm, fwd.clone().negate());
      unit.model.root.quaternion.setFromRotationMatrix(rotMat);

      const dist = player.pos.distanceTo(unit.pos);
      if (dist < nearestDist) {
        nearestDist = dist;
        const copVel = f.tangent.clone().multiplyScalar(unit.speed);
        const relVel = copVel.sub(player.vel);
        const toPlayer = new THREE.Vector3().subVectors(player.pos, unit.pos).normalize();
        nearestApproach = relVel.dot(toPlayer);
      }

      if (dist < 13.0) closeCopCount++;

      unit.model.updateSirens(clampedDt, unit.speed, false, unit.steerVisual);
      lightCandidates.push({
        dist,
        pos: unit.pos,
        hex: unit.model.currentSirenHex,
        strength: unit.model.currentSirenStrength,
      });

      // Strict Oriented Track-Space Vehicle-to-Vehicle Collision (Zero clipping through police cars!)
      const latDiff = playerLat - unit.lateral;
      const absAlong = Math.abs(distAlong);
      const absLat = Math.abs(latDiff);
      const minAlong = 4.6;
      const minLat = 2.15;

      if (absAlong < minAlong && absLat < minLat) {
        const penAlong = minAlong - absAlong;
        const penLat = minLat - absLat;

        if (penLat <= penAlong) {
          // Side-to-side slam or PIT maneuver
          const pushSign = latDiff >= 0 ? 1 : -1;
          player.pos.addScaledVector(f.right, pushSign * penLat * 0.72);
          unit.lateral = THREE.MathUtils.clamp(unit.lateral - pushSign * (penLat * 0.55 + 0.65), -9.6, 9.6);

          // PIT maneuver yaw kick + lateral impulse
          player.lateralSpeed += pushSign * 7.2;
          player.yawRate += pushSign * 0.45;
        } else {
          // Front/rear bumper collision
          const alongSign = distAlong >= 0 ? 1 : -1;
          player.pos.addScaledVector(f.tangent, alongSign * penAlong * 0.68);
          unit.u = (((unit.u - (alongSign * penAlong * 0.45) / totalLen) % 1) + 1) % 1;
          if (alongSign < 0) {
            // Player rear-ended a blocking cop
            player.forwardSpeed *= 0.76;
            unit.speed = Math.min(115, unit.speed + 12);
          } else {
            // Cop rammed player from behind
            player.forwardSpeed = Math.min(112, player.forwardSpeed + 6);
            unit.speed *= 0.84;
          }
        }

        // High-speed Nitro / aggressive slam triggers a POLICE TAKEDOWN!
        if (player.speedKmh > 130 && unit.stunTimer <= 0 && (player.nitroActive || Math.abs(player.lateralSpeed) > 5.0 || penLat < 0.7)) {
          unit.stunTimer = 4.2;
          unit.speed *= 0.28;
          this.takedowns += 1;
          this.heatProgress = Math.min(5.0, this.heatProgress + 0.55);
          player.totalScore += 500;
          player.nitro = Math.min(1, player.nitro + 0.35);
          if (this.cb.onTakedown) this.cb.onTakedown(this.takedowns, unit.pos);
        } else {
          player.forwardSpeed *= 0.90;
          if (this.cb.onPoliceCollision) this.cb.onPoliceCollision(unit.pos, false);
        }
      }
    }

    // Assign our 2 pooled dynamic PointLights to the 2 nearest Police Interceptors (casts bright red/blue glow on wet asphalt!)
    lightCandidates.sort((a, b) => a.dist - b.dist);
    for (let k = 0; k < this.sirenLightPool.length; k++) {
      const pl = this.sirenLightPool[k];
      const cand = lightCandidates[k];
      if (enableExtraLights && cand && cand.dist < 105) {
        pl.position.set(cand.pos.x, cand.pos.y + 2.1, cand.pos.z);
        pl.color.setHex(cand.hex);
        pl.intensity = 44 * cand.strength;
      } else {
        pl.intensity = 0;
      }
    }

    this.nearestDist = nearestDist;
    this.nearestApproachSpeed = nearestApproach;

    // Solo mode speeding pursuit evasion check
    if (!this.active && this.speedingPursuit) {
      if (nearestDist > 300) {
        this.evadeTimer += clampedDt;
        if (this.evadeTimer > 4.5) {
          this.speedingPursuit = false;
          this.wantedLevel = 0;
          this.heatProgress = 0;
          for (const unit of this.units) {
            unit.active = false;
            unit.model.root.visible = false;
          }
          for (const pl of this.sirenLightPool) pl.intensity = 0;
          if (this.cb.onPursuitEvaded) this.cb.onPursuitEvaded();
        }
      } else {
        this.evadeTimer = 0;
      }
    }

    // Bust meter logic: climbs only when pinned slow right next to a cop
    if (!this.busted) {
      if (closeCopCount > 0 && player.speedKmh < 24) {
        this.bustProgress = Math.min(1, this.bustProgress + clampedDt * 0.34);
        if (this.bustProgress >= 1) {
          this.busted = true;
          if (this.cb.onBusted) this.cb.onBusted();
        }
      } else {
        this.bustProgress = Math.max(0, this.bustProgress - clampedDt * 0.45);
      }
    }
  }
}

// 6-Car Coastal Supercar Pure Racing Manager (5 Competitive AI Rivals, Checkpoints, 1/6 Standings & Finish Podium)
const RIVAL_ROSTER = [
  { name: 'V. ROSSI', paint: 'rosso', skill: 1.01, baseLane: -3.2, gridDistM: 25 },
  { name: 'K. SATO', paint: 'sapphire', skill: 0.985, baseLane: 3.1, gridDistM: 17 },
  { name: 'E. VANCE', paint: 'emerald', skill: 0.96, baseLane: -3.1, gridDistM: 9 },
  { name: 'M. KOVACS', paint: 'carbon', skill: 0.94, baseLane: 3.2, gridDistM: -8 },
  { name: 'L. MOREAU', paint: 'silver', skill: 0.915, baseLane: -3.1, gridDistM: -16 },
];

export class RaceManager {
  constructor(scene, track, callbacks = {}) {
    this.scene = scene;
    this.track = track;
    this.cb = callbacks;

    this.active = true;
    this.totalLaps = 3;
    this.raceTime = 0;
    this.finished = false;
    this.playerPosition = 4;
    this.totalRacers = 6;
    this.lastCheckpoint = 0; // 0..3 within current lap
    this.checkpointTime = 0;
    this.aiClock = 0;
    this.standings = [];
    this.rivals = [];

    this._initRivals();
  }

  _initRivals() {
    for (let i = 0; i < RIVAL_ROSTER.length; i++) {
      const spec = RIVAL_ROSTER[i];
      const model = new HyperSupercar(spec.paint, { isAI: true });
      model.root.visible = false;
      this.scene.add(model.root);
      this.rivals.push({
        id: i,
        name: spec.name,
        basePaint: spec.paint,
        paint: spec.paint,
        skill: spec.skill,
        baseLane: spec.baseLane,
        gridDistM: spec.gridDistM,
        model,
        u: 0,
        lap: 1,
        progress: 0,
        lateral: spec.baseLane,
        targetLateral: spec.baseLane,
        speed: 0,
        braking: false,
        nitroActive: false,
        steerVisual: 0,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        finishTime: null,
        phaseSeed: i * 1.7 + 0.4,
      });
    }
  }

  syncPlayerPaint(playerPaint) {
    // Ensure every AI rival has a distinct clearcoat finish from the player
    const allPaints = ['rosso', 'sapphire', 'emerald', 'carbon', 'silver', 'gold'];
    const pool = allPaints.filter((p) => p !== playerPaint);
    for (let i = 0; i < this.rivals.length; i++) {
      const chosen = pool[i % pool.length];
      this.rivals[i].paint = chosen;
      this.rivals[i].model.setPaint(chosen);
    }
  }

  setModeActive(isRace) {
    this.active = isRace;
    for (const r of this.rivals) {
      r.model.root.visible = isRace;
    }
    if (isRace) {
      this.reset(0.004);
    }
  }

  reset(playerU = 0.004) {
    this.raceTime = 0;
    this.finished = false;
    this.lastCheckpoint = 0;
    this.checkpointTime = 0;
    this.aiClock = 0;
    this.playerPosition = 4;
    const len = this.track.totalLength;

    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const uRaw = playerU + r.gridDistM / len;
      const u = ((uRaw % 1) + 1) % 1;
      r.u = u;
      // Rivals starting slightly behind u=0 wrap around on Lap 0 until crossing line -> track continuous progress cleanly
      r.lap = uRaw < 0 ? 0 : 1;
      r.progress = (r.lap - 1) + u;
      r.lateral = r.baseLane;
      r.targetLateral = r.baseLane;
      r.speed = 0;
      r.braking = false;
      r.nitroActive = false;
      r.steerVisual = 0;
      r.finishTime = null;
      r.model.root.visible = this.active;
      this._placeRivalTransform(r, 0);
    }
  }

  _placeRivalTransform(r, laneYaw) {
    const s = r.u * this.track.totalLength;
    const f = this.track.getFrameAtU(r.u);
    const pt = this.track.getTrackPoint(s, r.lateral);
    const norm = this.track.getTrackNormal(s, r.lateral);

    r.pos.copy(pt);
    r.model.root.position.copy(pt);

    const fwd = f.tangent.clone().addScaledVector(f.right, -laneYaw).normalize();
    fwd.addScaledVector(norm, -fwd.dot(norm)).normalize();
    const right = new THREE.Vector3().crossVectors(fwd, norm).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(right, norm, fwd.clone().negate());
    r.quat.setFromRotationMatrix(rotMat);
    r.model.root.quaternion.copy(r.quat);
  }

  buildStandings(player) {
    const playerProgress = (player.lap - 1) + player.trackU;
    const entries = [
      {
        isPlayer: true,
        name: 'YOU',
        paint: player.car.currentPaint || 'gold',
        progress: playerProgress,
        finishTime: this.finished ? this.raceTime : null,
      },
    ];

    for (const r of this.rivals) {
      let estTime = r.finishTime;
      if (estTime === null && this.finished) {
        // Estimate finish time for rivals still completing final meters
        const remainingM = Math.max(0.5, (this.totalLaps - r.progress) * this.track.totalLength);
        estTime = this.raceTime + remainingM / Math.max(45, r.speed || 68);
      }
      entries.push({
        isPlayer: false,
        name: r.name,
        paint: r.paint,
        progress: r.progress,
        finishTime: estTime,
      });
    }

    entries.sort((a, b) => {
      if (a.finishTime !== null && b.finishTime !== null) return a.finishTime - b.finishTime;
      if (a.finishTime !== null) return -1;
      if (b.finishTime !== null) return 1;
      return b.progress - a.progress;
    });

    this.standings = entries;
    const idx = entries.findIndex((e) => e.isPlayer);
    this.playerPosition = idx >= 0 ? idx + 1 : 1;
    return entries;
  }

  update(dt, player, darkness = 0) {
    if (!this.active) return;

    const clampedDt = Math.min(dt, 0.04);
    this.aiClock += clampedDt;
    if (!this.finished) {
      this.raceTime += clampedDt;
    }

    const totalLen = this.track.totalLength;
    const playerProgress = (player.lap - 1) + player.trackU;
    const playerLat = player.lastTrackSample ? player.lastTrackSample.lateral : 0;

    // 4 Checkpoints per lap (25%, 50%, 75%)
    const cpIdx = Math.floor(player.trackU * 4); // 0, 1, 2, 3
    if (!this.finished && cpIdx > this.lastCheckpoint && cpIdx <= 3) {
      this.lastCheckpoint = cpIdx;
      this.checkpointTime = this.raceTime;
      if (this.cb.onCheckpoint) {
        this.cb.onCheckpoint(cpIdx, this.raceTime, this.playerPosition, player.lap, this.totalLaps);
      }
    } else if (player.trackU < 0.15 && this.lastCheckpoint >= 3) {
      this.lastCheckpoint = 0;
    }

    // Trigger Finish Podium upon completing totalLaps (e.g. Lap 3 -> Lap 4)
    if (!this.finished && player.lap > this.totalLaps) {
      this.finished = true;
      const finalStandings = this.buildStandings(player);
      if (this.cb.onRaceFinish) {
        this.cb.onRaceFinish(this.playerPosition, this.raceTime, player.bestLapTime, finalStandings);
      }
    }

    // Update all 5 Competitive AI Rivals
    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      const fNow = this.track.getFrameAtU(r.u);
      const fAhead = this.track.getFrameAtU((r.u + 0.022) % 1);

      // Measure upcoming corner curvature to realistically brake & modulate pace
      const turnDot = THREE.MathUtils.clamp(fNow.tangent.dot(fAhead.tangent), 0, 1);
      const cornerFactor = THREE.MathUtils.clamp((1 - turnDot) * 14.0, 0, 1);

      // Base racing speed (~255-335 km/h on straights, braking smoothly to ~205 km/h in sweepers)
      let targetSpeed = (94.0 - cornerFactor * 30.0) * r.skill;

      // Gentle competitive pack rubber-banding so battles stay intense without feeling unfair
      const gapM = (playerProgress - r.progress) * totalLen;
      if (!this.finished) {
        if (gapM > 55) {
          targetSpeed = Math.min(108, targetSpeed + Math.min(18, (gapM - 55) * 0.14));
        } else if (gapM < -95) {
          targetSpeed = Math.max(54, targetSpeed - Math.min(14, (-gapM - 95) * 0.10));
        }
      }

      // Rival N2O burst on long open straights when chasing
      r.nitroActive = !this.finished && cornerFactor < 0.08 && gapM > 28 && r.speed > 55 && Math.sin(this.aiClock * 0.9 + r.phaseSeed) > 0.35;
      if (r.nitroActive) targetSpeed += 10.5;

      const accel = targetSpeed > r.speed ? 22.0 : 32.0;
      r.braking = targetSpeed < r.speed - 4.5;
      r.speed += Math.sign(targetSpeed - r.speed) * Math.min(Math.abs(targetSpeed - r.speed), accel * clampedDt);
      r.speed = Math.max(12, Math.min(110, r.speed));

      // Advance along unified spline & detect rival lap completion
      const prevU = r.u;
      r.u = (((r.u + (r.speed * clampedDt) / totalLen) % 1) + 1) % 1;
      if (prevU > 0.85 && r.u < 0.15) {
        r.lap += 1;
        if (r.lap > this.totalLaps && r.finishTime === null) {
          r.finishTime = this.raceTime;
        }
      }
      r.progress = (r.lap - 1) + r.u;

      // Dynamic racing line + smooth overtaking avoidance of player & other rivals
      let desiredLat = r.baseLane + Math.sin(this.aiClock * 0.48 + r.phaseSeed) * 2.6;

      // Avoid overlapping other AI rivals
      for (let j = 0; j < this.rivals.length; j++) {
        if (j === i) continue;
        const other = this.rivals[j];
        let duO = other.u - r.u;
        if (duO > 0.5) duO -= 1;
        if (duO < -0.5) duO += 1;
        const dAlongO = duO * totalLen;
        if (dAlongO > -6 && dAlongO < 22 && Math.abs(other.lateral - r.lateral) < 3.4) {
          desiredLat += other.lateral >= r.lateral ? -3.2 : 3.2;
        }
      }

      // Avoid rear-ending player when overtaking
      let duP = player.trackU - r.u;
      if (duP > 0.5) duP -= 1;
      if (duP < -0.5) duP += 1;
      const distAlongP = duP * totalLen;
      if (distAlongP > 0 && distAlongP < 20 && Math.abs(playerLat - r.lateral) < 3.0) {
        desiredLat = playerLat >= 0 ? playerLat - 4.2 : playerLat + 4.2;
      }

      r.targetLateral = THREE.MathUtils.clamp(desiredLat, -8.8, 8.8);
      const latDelta = r.targetLateral - r.lateral;
      const latStep = latDelta * Math.min(1, clampedDt * 2.8);
      r.lateral = THREE.MathUtils.clamp(r.lateral + latStep, -9.4, 9.4);
      r.steerVisual = THREE.MathUtils.clamp(-latDelta * 0.08, -0.42, 0.42);

      const laneYaw = THREE.MathUtils.clamp(-latStep / Math.max(0.25, r.speed * clampedDt), -0.18, 0.18);
      this._placeRivalTransform(r, laneYaw);

      // Update rival supercar visuals (spinning rims, steering, active wing, brake glow, tunnel/night lights, N2O flames)
      r.model.updateVisuals(clampedDt, {
        forwardSpeed: r.speed,
        speedKmh: r.speed * 3.6,
        steerAngle: r.steerVisual,
        braking: r.braking,
        nitroActive: r.nitroActive,
        grounded: true,
        suspensionHeave: 0,
        pitchAngle: r.braking ? -0.025 : (r.nitroActive ? 0.025 : 0),
        rollAngle: THREE.MathUtils.clamp(-r.steerVisual * 0.12, -0.06, 0.06),
        inTunnel: fNow.inTunnel,
        darkness,
      });

      // Strict Oriented Track-Space Player <-> Rival Collision (zero car pass-through!)
      const latDiff = playerLat - r.lateral;
      const absAlong = Math.abs(distAlongP);
      const absLat = Math.abs(latDiff);
      const minAlong = 4.65;
      const minLat = 2.15;

      if (absAlong < minAlong && absLat < minLat) {
        const penAlong = minAlong - absAlong;
        const penLat = minLat - absLat;
        if (penLat <= penAlong) {
          const pushSign = latDiff >= 0 ? 1 : -1;
          player.pos.addScaledVector(fNow.right, pushSign * penLat * 0.65);
          r.lateral = THREE.MathUtils.clamp(r.lateral - pushSign * (penLat * 0.5 + 0.35), -9.4, 9.4);
          player.lateralSpeed += pushSign * 4.5;
        } else {
          const alongSign = distAlongP >= 0 ? 1 : -1;
          player.pos.addScaledVector(fNow.tangent, alongSign * penAlong * 0.6);
          r.u = (((r.u - (alongSign * penAlong * 0.45) / totalLen) % 1) + 1) % 1;
          if (alongSign < 0) {
            player.forwardSpeed *= 0.85;
            r.speed = Math.min(108, r.speed + 6);
          } else {
            r.speed *= 0.86;
          }
        }
        if (this.cb.onRivalCollision) this.cb.onRivalCollision(r.pos);
      }
    }

    this.buildStandings(player);
  }
}

