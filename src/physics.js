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

    // Scratch vectors & matrices (zero per-frame GC churn)
    this._wFL = new THREE.Vector3();
    this._wFR = new THREE.Vector3();
    this._wRL = new THREE.Vector3();
    this._wRR = new THREE.Vector3();
    this._prevPos = new THREE.Vector3();
    this._wallPos = new THREE.Vector3();
    this._flatFwd = new THREE.Vector3();
    this._roadUp = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._negFwd = new THREE.Vector3();
    this._rotMat = new THREE.Matrix4();
    this._targetQuat = new THREE.Quaternion();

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
    this.nitroActive = false;
    this.boostPadTimer = 0;
    this.boostPadCooldown = 0;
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

    // Glowing Lane Boost Pad detection (instant speed surge + N2O refill!)
    if (this.boostPadTimer === undefined) {
      this.boostPadTimer = 0;
      this.boostPadCooldown = 0;
    }
    if (this.boostPadTimer > 0) this.boostPadTimer = Math.max(0, this.boostPadTimer - clampedDt);
    if (this.boostPadCooldown > 0) this.boostPadCooldown = Math.max(0, this.boostPadCooldown - clampedDt);
    if (this.grounded && this.boostPadCooldown <= 0 && this.track.boostPads) {
      const totalLen = this.track.totalLength;
      for (let i = 0; i < this.track.boostPads.length; i++) {
        const pad = this.track.boostPads[i];
        let duPad = this.trackU - pad.u;
        if (duPad > 0.5) duPad -= 1;
        if (duPad < -0.5) duPad += 1;
        if (Math.abs(duPad * totalLen) < pad.length * 0.55 && Math.abs(sample.lateral - pad.lat) < pad.width * 0.72) {
          this.boostPadTimer = 1.35;
          this.boostPadCooldown = 1.1;
          this.forwardSpeed = Math.min(99.0, Math.max(this.forwardSpeed + 14.0, 74.0));
          this.nitro = Math.min(1.0, this.nitro + 0.28);
          this.car.triggerBackfire(1.2);
          if (this.cb.onBoostPad) this.cb.onBoostPad(pad);
          break;
        }
      }
    }

    // Punchy Arcade-Sim Acceleration (291 km/h cruise -> 340 km/h N2O -> 356 km/h Boost Pad!)
    const padBoost = this.boostPadTimer > 0 ? 4.5 : 0;
    const maxSpeedMs = (this.nitroActive ? 94.5 : 80.8) + padBoost;
    const speedRatio = Math.min(1, Math.abs(this.forwardSpeed) / maxSpeedMs);
    let longAccel = 0;

    if (this.grounded) {
      if (throttle > 0) {
        const engineForce = (44.0 * (1.0 - speedRatio * 0.54) + (this.nitroActive ? 30.0 : 0) + (this.boostPadTimer > 0 ? 18.0 : 0));
        longAccel += engineForce;
      } else if (this.nitroActive || this.boostPadTimer > 0) {
        longAccel += 30.0;
      }

      if (braking > 0) {
        if (this.forwardSpeed > 2.2) {
          longAccel -= 48.0; // Carbon-ceramic brakes
        } else {
          longAccel -= 16.0; // Reverse
        }
      }

      // Natural engine braking & aerodynamic drag
      const drag = 0.0022 * this.forwardSpeed * Math.abs(this.forwardSpeed) + 0.12 * this.forwardSpeed;
      longAccel -= drag;

      // Track slope gravity component along heading
      const slopeY = sample.frame.tangent.y * (fwdX * sample.frame.tangent.x + fwdZ * sample.frame.tangent.z);
      longAccel -= slopeY * 12.0;
    } else {
      longAccel -= 0.0008 * this.forwardSpeed * Math.abs(this.forwardSpeed);
    }

    this.forwardSpeed += longAccel * clampedDt;
    if (!Number.isFinite(this.forwardSpeed)) this.forwardSpeed = 0;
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

      const gripMult = this.gripMultiplier || 1.0;
      const lateralGrip = (driftInitiation ? 3.1 : 7.8) * gripMult;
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

    // Strict Playable-Asphalt Guardrail Containment & Smooth Tangential Sliding
    // Keeps car strictly inside inner edge of curbs/guardrails (halfWidth - 1.35m) -> NEVER climbs barrier or falls off edge!
    if (this.wallHitCooldown === undefined) this.wallHitCooldown = 0;
    if (this.wallHitCooldown > 0) this.wallHitCooldown = Math.max(0, this.wallHitCooldown - clampedDt);
    this.scrapingWall = false;
    this.scrapeSide = 0;
    const safeMaxLat = Math.max(4.0, this.track.halfWidth - 1.35);
    if (Math.abs(nextSample.lateral) > safeMaxLat) {
      const side = Math.sign(nextSample.lateral);
      const clampedLat = side * safeMaxLat;
      this._wallPos.copy(nextSample.frame.pos).addScaledVector(nextSample.frame.right, clampedLat);
      this.pos.x = this._wallPos.x;
      this.pos.z = this._wallPos.z;

      // Align heading smoothly along the guardrail tangent so car stays stable and pointed forward
      const trackHeading = Math.atan2(-nextSample.frame.tangent.x, -nextSample.frame.tangent.z);
      let dH = trackHeading - this.heading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;

      const impactFactor = Math.min(1, Math.abs(Math.sin(dH)));
      this.heading += dH * Math.min(1, clampedDt * 16.0 + impactFactor * 0.55);
      this.yawRate *= 0.25;
      // Remove outward lateral velocity without harsh bouncing (smooth tangential slide!)
      this.lateralSpeed = -side * Math.min(1.8, 0.5 + impactFactor * 1.2);

      // Fair 20-25% speed dip on hard guardrail contact so clean lines, drifting, and smart N2O matter!
      let hardHit = false;
      if (this.wallHitCooldown <= 0 && Math.abs(this.forwardSpeed) > 16) {
        const dip = 0.20 + Math.min(0.05, impactFactor * 0.08);
        this.forwardSpeed *= (1.0 - dip);
        this.wallHitCooldown = 0.65;
        hardHit = true;
      } else {
        this.forwardSpeed *= 1.0 - Math.min(0.08, clampedDt * 1.45 + impactFactor * 0.04);
      }

      nextSample = this.track.sampleAtPosition(this.pos, this.trackU);
      if (Math.abs(this.forwardSpeed) > 8) {
        this.scrapingWall = true;
        this.scrapeSide = side;
        if (this.cb.onWallScrape) this.cb.onWallScrape(side, Math.abs(this.forwardSpeed), hardHit);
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

    // Independent Suspension Spring-Damper + Gentle Realistic Weight Transfer (Clamped Pitch & Roll)
    const springK = 56.0;
    const damperC = 10.5;
    const curbJitter = this.onCurb ? Math.sin(this.pos.x * 4.5 + this.pos.z * 4.5) * 0.024 : 0;
    const springAcc = -springK * (this.suspensionHeave - curbJitter) - damperC * this.suspensionVel;
    this.suspensionVel += springAcc * clampedDt;
    this.suspensionHeave += this.suspensionVel * clampedDt;
    this.suspensionHeave = THREE.MathUtils.clamp(this.suspensionHeave, -0.10, 0.09);

    // Gentle realistic pitch (squat on accel, dive on brake, never flips!)
    const targetPitch = this.grounded
      ? THREE.MathUtils.clamp(longAccel * 0.0014, -0.042, 0.042)
      : THREE.MathUtils.clamp(this.vy * 0.011, -0.11, 0.12);
    this.pitchAngle += (targetPitch - this.pitchAngle) * Math.min(1, clampedDt * 10.0);

    // Gentle realistic roll (subtle corner lean, zero wild tilting!)
    const lateralG = this.yawRate * this.forwardSpeed * 0.0024;
    const targetRoll = this.grounded ? THREE.MathUtils.clamp(-lateralG, -0.048, 0.048) : 0;
    this.rollAngle += (targetRoll - this.rollAngle) * Math.min(1, clampedDt * 10.0);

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
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const flatFwd = this._flatFwd.set(-sinH, 0, -cosH).normalize();

    if (this.grounded) {
      // Align car smoothly to the unified road surface normal (gentle slope pitch/bank, zero wild wheel-edge tilting!)
      const roadUp = this._roadUp.copy(sample.frame.up).normalize();
      if (roadUp.y < 0.93) {
        roadUp.lerp(this._worldUp, 0.5).normalize();
      }
      const forward = this._fwd.copy(flatFwd).addScaledVector(roadUp, -flatFwd.dot(roadUp)).normalize();
      const right = this._right.crossVectors(forward, roadUp).normalize();
      this._negFwd.copy(forward).negate();
      this._rotMat.makeBasis(right, roadUp, this._negFwd);
      this._targetQuat.setFromRotationMatrix(this._rotMat);
    } else {
      const right = this._right.crossVectors(flatFwd, this._worldUp).normalize();
      this._negFwd.copy(flatFwd).negate();
      this._rotMat.makeBasis(right, this._worldUp, this._negFwd);
      this._targetQuat.setFromRotationMatrix(this._rotMat);
    }

    if (snap) {
      this.worldQuat.copy(this._targetQuat);
    } else {
      this.worldQuat.slerp(this._targetQuat, this.grounded ? 0.36 : 0.08);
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
    this.behindDistM = 999;
    this.nearestApproachSpeed = 0;
    this.proximityDanger = 0; // 0..1 ramps up as interceptors close within 38m
    this.maxUnits = 3; // Max 1 at 1★-2★, 2 at 3★-4★, 3 max at 5★ (strictly pursuing from behind!)

    // Scratch pool (zero per-frame allocations in CHASE mode!)
    this._cFwd = new THREE.Vector3();
    this._cRight = new THREE.Vector3();
    this._cNegFwd = new THREE.Vector3();
    this._cRotMat = new THREE.Matrix4();
    this._cVel = new THREE.Vector3();
    this._cToP = new THREE.Vector3();

    // 4 high-intensity wide-radius dynamic PointLights reflecting vivid red/blue police strobes across wet asphalt & skyscrapers!
    this.sirenLightPool = [
      new THREE.PointLight(0xff1428, 0, 88, 1.35),
      new THREE.PointLight(0x1478ff, 0, 88, 1.35),
      new THREE.PointLight(0xff1428, 0, 82, 1.40),
      new THREE.PointLight(0x1478ff, 0, 82, 1.40),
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
      const model = new PoliceInterceptor(false);
      model.root.visible = false;
      this.scene.add(model.root);
      this.units.push({
        id: i,
        model,
        active: false,
        role: 'pursuer',
        u: 0,
        lateral: 0,
        speed: 45,
        targetLateral: 0,
        steerVisual: 0,
        pos: new THREE.Vector3(),
        stunTimer: 0,
        flankSide: i === 0 ? -1 : (i === 1 ? 1 : 0),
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
    this.nearestDist = 999;
    this.behindDistM = 999;
    this.proximityDanger = 0;
    this._clearRoadblock();

    for (const pl of this.sirenLightPool) pl.intensity = 0;

    for (const unit of this.units) {
      unit.active = false;
      unit.model.root.visible = false;
      unit.stunTimer = 0;
    }

    if (this.active) {
      // Heat 1★-2★: spawn strictly 1 Interceptor chasing FROM BEHIND (never crowding ahead!)
      const len = this.track.totalLength;
      this._spawnUnit(0, playerU - 42 / len, -2.6, 36);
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
    // Strictly NO police outside CHASE mode!
    if (!this.active) {
      this.nearestDist = 999;
      this.behindDistM = 999;
      this.nearestApproachSpeed = 0;
      this.proximityDanger = 0;
      for (const pl of this.sirenLightPool) pl.intensity = 0;
      return;
    }

    const clampedDt = Math.min(dt, 0.04);
    this.aiClock += clampedDt;

    // Escalate Wanted Level 1★ -> 5★ smoothly during active pursuit
    if (!this.busted) {
      const speedHeat = player.speedKmh > 160 ? 0.072 : (player.speedKmh > 80 ? 0.042 : 0.02);
      this.heatProgress = Math.min(5.0, this.heatProgress + clampedDt * speedHeat);
      const nextWanted = Math.max(1, Math.min(5, Math.floor(this.heatProgress)));
      if (nextWanted !== this.wantedLevel) {
        this.wantedLevel = nextWanted;
        if (this.cb.onWantedChange) this.cb.onWantedChange(this.wantedLevel);
      }
    }

    // Strict Fair Unit Cap: max 1 at 1★-2★, 2 at 3★-4★, 3 max at 5★ — ALL pursuing strictly FROM BEHIND!
    const desiredUnits = Math.min(this.maxUnits, this.wantedLevel >= 5 ? 3 : (this.wantedLevel >= 3 ? 2 : 1));
    const totalLen = this.track.totalLength;
    for (let i = 0; i < this.maxUnits; i++) {
      if (i < desiredUnits) {
        if (!this.units[i].active) {
          const offsetM = -(46 + i * 32); // Strictly behind player!
          const startSpd = Math.max(46, Math.min(82, player.forwardSpeed + 8));
          const lat = i === 0 ? -2.8 : (i === 1 ? 2.8 : 0.0);
          this._spawnUnit(i, player.trackU + offsetM / totalLen, lat, startSpd);
        }
      } else if (this.units[i].active) {
        this.units[i].active = false;
        this.units[i].model.root.visible = false;
      }
    }

    const lightCandidates = [];
    let nearestDist = 999;
    let nearestBehind = 999;
    let nearestApproach = 0;
    let closeCopCount = 0;
    const playerLat = player.lastTrackSample ? player.lastTrackSample.lateral : 0;

    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (!unit.active) continue;

      // Signed distance along spline from cop to player (+ means player is ahead of cop, cop is BEHIND)
      let du = player.trackU - unit.u;
      if (du > 0.5) du -= 1;
      if (du < -0.5) du += 1;
      const distAlong = du * totalLen;

      // Keep cruisers pursuing FROM BEHIND (never crowd ahead; smoothly reposition behind if player drops far away)
      if (distAlong > 265) {
        const offsetM = -(78 + i * 26);
        const spd = Math.max(54, Math.min(86, player.forwardSpeed + 4));
        this._spawnUnit(i, player.trackU + offsetM / totalLen, unit.flankSide * 3.0, spd);
        continue;
      }

      if (unit.stunTimer > 0) {
        unit.stunTimer -= clampedDt;
        unit.speed *= Math.pow(0.24, clampedDt);
      } else {
        const playerSpd = Math.max(0, player.forwardSpeed);
        // Aggressive rear pursuit pacing (1/2/3 units strictly behind): closes hard on mistakes, escapable with clean speed + N2O!
        const maxCopSpd = 85.0 + this.wantedLevel * 2.6; // 87.6..98.0 m/s (~315..352 km/h max)
        let desiredSpeed;

        if (distAlong < 4) {
          // Never crowd in front of player: smoothly brake right back behind rear bumper!
          desiredSpeed = Math.max(0, playerSpd - 12);
        } else if (distAlong < 20 && playerSpd < 18) {
          // Pinning a slow player (< 65 km/h): match their speed cleanly at ~5.5m behind so BUSTED danger bar fills!
          desiredSpeed = Math.max(0, playerSpd + THREE.MathUtils.clamp((distAlong - 5.5) * 1.15, -6, 10));
        } else if (distAlong > 55) {
          // Aggressive closing from behind so cruisers stay a real threat
          desiredSpeed = Math.min(maxCopSpd, Math.max(58, playerSpd + 8.5 + this.wantedLevel * 1.6));
        } else if (distAlong > 14) {
          // Intense rear-mirror pursuit pressuring the player's bumper
          desiredSpeed = Math.min(maxCopSpd - 1.5, Math.max(36, playerSpd + 5.0 + this.wantedLevel * 1.1));
        } else {
          // Tight rear-flank pin pressure without unfair instant teleporting
          desiredSpeed = Math.min(maxCopSpd - 3.0, Math.max(playerSpd + 2.2, 20));
        }

        const accelRate = desiredSpeed > unit.speed ? 4.2 : 6.5;
        unit.speed += (desiredSpeed - unit.speed) * Math.min(1, clampedDt * accelRate);

        // Clean rear pursuit flanking (stagger left/right lanes behind player)
        const flankSpread = this.wantedLevel >= 3 ? 2.3 : 2.8;
        unit.targetLateral = THREE.MathUtils.clamp(playerLat + unit.flankSide * flankSpread, -8.8, 8.8);
      }

      // Advance along unified spline
      unit.u = (((unit.u + (unit.speed * clampedDt) / totalLen) % 1) + 1) % 1;
      const latDelta = unit.targetLateral - unit.lateral;
      const latStep = latDelta * Math.min(1, clampedDt * 3.4);
      unit.lateral = THREE.MathUtils.clamp(unit.lateral + latStep, -9.4, 9.4);
      unit.steerVisual = THREE.MathUtils.clamp(-latDelta * 0.08, -0.42, 0.42);

      const sUnit = unit.u * totalLen;
      const f = this.track.getFrameAtU(unit.u);
      const surfacePt = this.track.getTrackPoint(sUnit, unit.lateral);
      const surfaceNorm = this.track.getTrackNormal(sUnit, unit.lateral);

      unit.pos.copy(surfacePt);
      unit.model.root.position.copy(surfacePt);

      // Zero-allocation 3D slope & banking alignment
      const laneYaw = THREE.MathUtils.clamp(-latStep / Math.max(0.25, unit.speed * clampedDt), -0.20, 0.20);
      const fwd = this._cFwd.copy(f.tangent).addScaledVector(f.right, -laneYaw).normalize();
      fwd.addScaledVector(surfaceNorm, -fwd.dot(surfaceNorm)).normalize();
      const right = this._cRight.crossVectors(fwd, surfaceNorm).normalize();
      this._cNegFwd.copy(fwd).negate();
      this._cRotMat.makeBasis(right, surfaceNorm, this._cNegFwd);
      unit.model.root.quaternion.setFromRotationMatrix(this._cRotMat);

      const dist = player.pos.distanceTo(unit.pos);
      if (distAlong > -6 && Math.max(0, distAlong) < nearestBehind) {
        nearestBehind = Math.max(0, distAlong);
      }
      if (dist < nearestDist) {
        nearestDist = dist;
        this._cVel.copy(f.tangent).multiplyScalar(unit.speed).sub(player.vel);
        this._cToP.subVectors(player.pos, unit.pos).normalize();
        nearestApproach = this._cVel.dot(this._cToP);
      }

      if (dist < 17.5) closeCopCount++;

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
          const pushSign = latDiff >= 0 ? 1 : -1;
          player.pos.addScaledVector(f.right, pushSign * penLat * 0.72);
          unit.lateral = THREE.MathUtils.clamp(unit.lateral - pushSign * (penLat * 0.55 + 0.65), -9.4, 9.4);
          player.lateralSpeed += pushSign * 6.0;
          player.yawRate += pushSign * 0.35;
        } else {
          const alongSign = distAlong >= 0 ? 1 : -1;
          player.pos.addScaledVector(f.tangent, alongSign * penAlong * 0.68);
          unit.u = (((unit.u - (alongSign * penAlong * 0.45) / totalLen) % 1) + 1) % 1;
          if (alongSign < 0) {
            player.forwardSpeed *= 0.80;
            unit.speed = Math.min(92, unit.speed + 8);
          } else {
            player.forwardSpeed = Math.min(96, player.forwardSpeed + 5);
            unit.speed *= 0.82;
          }
        }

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

    // Assign 4 high-intensity wide-radius dynamic PointLights to reflect vivid red/blue strobes on wet asphalt & buildings!
    lightCandidates.sort((a, b) => a.dist - b.dist);
    for (let k = 0; k < this.sirenLightPool.length; k++) {
      const pl = this.sirenLightPool[k];
      const cand = lightCandidates[k % Math.max(1, lightCandidates.length)];
      if (enableExtraLights && cand && cand.dist < 145 && k < lightCandidates.length * 2) {
        const altSide = k >= lightCandidates.length ? 1.0 : -1.0;
        pl.position.set(cand.pos.x + altSide * 1.4, cand.pos.y + 2.6, cand.pos.z);
        pl.color.setHex(k % 2 === 0 ? cand.hex : (cand.hex === 0xff1428 ? 0x1478ff : 0xff1428));
        pl.intensity = (k < 2 ? 86 : 58) * cand.strength;
      } else {
        pl.intensity = 0;
      }
    }

    this.nearestDist = nearestDist;
    this.behindDistM = nearestBehind < 900 ? nearestBehind : nearestDist;
    this.nearestApproachSpeed = nearestApproach;
    this.proximityDanger = THREE.MathUtils.clamp(1.0 - (nearestDist - 8.0) / 34.0, 0, 1);

    // Real BUSTED danger bar: fills slowly when pinned close under 60 KM/H; resets quickly above 110 KM/H or on N2O!
    if (!this.busted) {
      const escapingFast = player.speedKmh > 110 || player.nitroActive || (player.boostPadTimer > 0);
      if (closeCopCount > 0 && player.speedKmh < 60 && !escapingFast) {
        const slowFactor = Math.min(0.10, (60 - player.speedKmh) * 0.002);
        const packFactor = Math.min(0.10, (closeCopCount - 1) * 0.045);
        this.bustProgress = Math.min(1, this.bustProgress + clampedDt * (0.20 + slowFactor + packFactor));
        if (this.bustProgress >= 1) {
          this.busted = true;
          if (this.cb.onBusted) this.cb.onBusted();
        }
      } else if (escapingFast) {
        this.bustProgress = Math.max(0, this.bustProgress - clampedDt * 0.80);
      } else {
        this.bustProgress = Math.max(0, this.bustProgress - clampedDt * 0.28);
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
    this.prevPlayerPosition = 4;
    this.overtakeCooldown = 0;
    this.totalRacers = 6;
    this.lastCheckpoint = 0; // 0..3 within current lap
    this.checkpointTime = 0;
    this.aiClock = 0;
    this.standings = [];
    this.rivals = [];
    this.slipstreamStrength = 0; // 0..1 visible wind-draft + speed boost when trailing a rival
    this.gapAheadSec = null;
    this.gapBehindSec = null;
    this.countdownActive = false;

    // Scratch pool (zero per-frame allocations across 5 AI rivals)
    this._rFwd = new THREE.Vector3();
    this._rRight = new THREE.Vector3();
    this._rNegFwd = new THREE.Vector3();
    this._rRotMat = new THREE.Matrix4();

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
    this.prevPlayerPosition = 4;
    this.overtakeCooldown = 0;
    this.slipstreamStrength = 0;
    this.gapAheadSec = null;
    this.gapBehindSec = null;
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

    const fwd = this._rFwd.copy(f.tangent).addScaledVector(f.right, -laneYaw).normalize();
    fwd.addScaledVector(norm, -fwd.dot(norm)).normalize();
    const right = this._rRight.crossVectors(fwd, norm).normalize();
    this._rNegFwd.copy(fwd).negate();
    this._rRotMat.makeBasis(right, norm, this._rNegFwd);
    r.quat.setFromRotationMatrix(this._rRotMat);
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

    // Live time gaps to car directly ahead and behind
    const refSpeed = Math.max(58, player.forwardSpeed);
    const len = this.track.totalLength;
    if (idx > 0) {
      const aheadDist = Math.max(0, (entries[idx - 1].progress - playerProgress) * len);
      this.gapAheadSec = aheadDist / refSpeed;
    } else {
      this.gapAheadSec = null;
    }
    if (idx >= 0 && idx < entries.length - 1) {
      const behindDist = Math.max(0, (playerProgress - entries[idx + 1].progress) * len);
      this.gapBehindSec = behindDist / refSpeed;
    } else {
      this.gapBehindSec = null;
    }
    return entries;
  }

  update(dt, player, darkness = 0) {
    if (!this.active) return;

    const clampedDt = Math.min(dt, 0.04);
    this.aiClock += clampedDt;
    if (this.overtakeCooldown > 0) this.overtakeCooldown = Math.max(0, this.overtakeCooldown - clampedDt);

    // Hold grid during crisp 3-2-1-GO! start countdown
    if (this.countdownActive) {
      this.slipstreamStrength = 0;
      for (let i = 0; i < this.rivals.length; i++) {
        const r = this.rivals[i];
        r.model.root.visible = true;
        r.model.updateVisuals(clampedDt, {
          forwardSpeed: 0,
          speedKmh: 0,
          steerAngle: 0,
          braking: true,
          driftSlip: 0,
          nitroActive: false,
          grounded: true,
          suspensionHeave: 0,
          pitchAngle: 0,
          rollAngle: 0,
          inTunnel: false,
          darkness,
        });
      }
      this.buildStandings(player);
      this.prevPlayerPosition = this.playerPosition;
      return;
    }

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

    let bestSlip = 0;

    // Update all 5 Persistent, Clean-Racing AI Rivals (always visible, smart rubber-banding, never intentionally ram player)
    for (let i = 0; i < this.rivals.length; i++) {
      const r = this.rivals[i];
      r.model.root.visible = true;
      const fNow = this.track.getFrameAtU(r.u);
      const fAhead = this.track.getFrameAtU((r.u + 0.022) % 1);

      // Measure upcoming corner curvature to realistically brake & modulate pace
      const turnDot = THREE.MathUtils.clamp(fNow.tangent.dot(fAhead.tangent), 0, 1);
      const cornerFactor = THREE.MathUtils.clamp((1 - turnDot) * 14.0, 0, 1);

      // Sweet-spot competitive racing speed (~268-296 km/h on straights vs player 291 cruise / 340 N2O):
      // Tight close battles for 1st-3rd — clean lines, slipstream & N2O win, while mistakes or wall scrapes let rivals overtake!
      let targetSpeed = (81.5 - cornerFactor * 22.0) * r.skill;

      // Fair pack rubber-banding: ease AI throttle smoothly when >120m ahead; keep trailing rivals threatening when player pulls ahead
      const gapM = (playerProgress - r.progress) * totalLen;
      if (!this.finished) {
        if (gapM < -120) {
          targetSpeed *= 0.80;
        } else if (gapM < -60) {
          targetSpeed = Math.max(54, targetSpeed - Math.min(9, (-gapM - 60) * 0.12));
        } else if (gapM > 45) {
          targetSpeed = Math.min(93, targetSpeed + Math.min(13, (gapM - 45) * 0.15));
        }
      }

      // Rival N2O burst on long open straights when battling close or chasing
      r.nitroActive = !this.finished && cornerFactor < 0.08 && gapM > 20 && r.speed > 56 && Math.sin(this.aiClock * 0.95 + r.phaseSeed) > 0.35;
      if (r.nitroActive) targetSpeed += 7.5;

      const accel = targetSpeed > r.speed ? 21.5 : 30.0;
      r.braking = targetSpeed < r.speed - 4.5;
      r.speed += Math.sign(targetSpeed - r.speed) * Math.min(Math.abs(targetSpeed - r.speed), accel * clampedDt);
      r.speed = Math.max(12, Math.min(96, r.speed));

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

      // Smooth predictable racing line + proactive clean-racing clearance around player & other rivals
      let desiredLat = r.baseLane + Math.sin(this.aiClock * 0.36 + r.phaseSeed) * 1.85;

      // Keep clean lateral spacing from other AI rivals
      for (let j = 0; j < this.rivals.length; j++) {
        if (j === i) continue;
        const other = this.rivals[j];
        let duO = other.u - r.u;
        if (duO > 0.5) duO -= 1;
        if (duO < -0.5) duO += 1;
        const dAlongO = duO * totalLen;
        if (dAlongO > -8 && dAlongO < 22 && Math.abs(other.lateral - r.lateral) < 3.4) {
          desiredLat += other.lateral >= r.lateral ? -3.4 : 3.4;
        }
      }

      // Clean Racing AI: proactively yield a wide lane whenever approaching, passing, or alongside the player
      let duP = player.trackU - r.u;
      if (duP > 0.5) duP -= 1;
      if (duP < -0.5) duP += 1;
      const distAlongP = duP * totalLen;
      if (distAlongP > -14 && distAlongP < 28 && Math.abs(playerLat - r.lateral) < 3.6) {
        const passSide = (r.lateral >= playerLat) ? 1 : -1;
        const candidateLat = playerLat + passSide * 4.4;
        desiredLat = Math.abs(candidateLat) <= 8.8 ? candidateLat : (playerLat - passSide * 4.4);
      }

      // Slipstream Drafting Detection: player trailing 6..34m behind rival within 2.65m lane alignment at >120 km/h
      const aheadM = -distAlongP; // positive when rival is ahead of player
      const latGap = Math.abs(playerLat - r.lateral);
      if (aheadM > 6.0 && aheadM < 34.0 && latGap < 2.65 && player.speedKmh > 120) {
        const distFactor = 1.0 - Math.abs(aheadM - 16.0) / 20.0;
        const latFactor = 1.0 - latGap / 2.65;
        bestSlip = Math.max(bestSlip, THREE.MathUtils.clamp(distFactor * latFactor * 1.35, 0, 1));
      }

      r.targetLateral = THREE.MathUtils.clamp(desiredLat, -8.8, 8.8);
      const latDelta = r.targetLateral - r.lateral;
      const latStep = latDelta * Math.min(1, clampedDt * 3.4);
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
        driftSlip: 0,
        nitroActive: r.nitroActive,
        grounded: true,
        suspensionHeave: 0,
        pitchAngle: r.braking ? -0.025 : (r.nitroActive ? 0.025 : 0),
        rollAngle: THREE.MathUtils.clamp(-r.steerVisual * 0.12, -0.06, 0.06),
        inTunnel: fNow.inTunnel,
        darkness,
      });

      // Clean Elastic Player <-> Rival Contact (only occurs when player steers/closes into rival; zero car pass-through!)
      const latDiff = playerLat - r.lateral;
      const absAlong = Math.abs(distAlongP);
      const absLat = Math.abs(latDiff);
      const minAlong = 4.55;
      const minLat = 2.08;

      if (absAlong < minAlong && absLat < minLat) {
        const penAlong = minAlong - absAlong;
        const penLat = minLat - absLat;
        if (penLat <= penAlong) {
          const pushSign = latDiff >= 0 ? 1 : -1;
          player.pos.addScaledVector(fNow.right, pushSign * (penLat * 0.65 + 0.08));
          r.lateral = THREE.MathUtils.clamp(r.lateral - pushSign * (penLat * 0.6 + 0.45), -9.4, 9.4);
          player.lateralSpeed += pushSign * 4.2;
        } else {
          const alongSign = distAlongP >= 0 ? 1 : -1;
          player.pos.addScaledVector(fNow.tangent, alongSign * (penAlong * 0.6 + 0.08));
          r.u = (((r.u - (alongSign * penAlong * 0.5) / totalLen) % 1) + 1) % 1;
          if (alongSign < 0) {
            player.forwardSpeed *= 0.88;
            r.speed = Math.min(110, r.speed + 5);
          } else {
            r.speed *= 0.88;
          }
        }
        if (this.cb.onRivalCollision) this.cb.onRivalCollision(r.pos);
      }
    }

    // Smooth slipstream buildup + real aerodynamic draft acceleration & gentle N2O recharge!
    this.slipstreamStrength += (bestSlip - this.slipstreamStrength) * Math.min(1, clampedDt * 5.5);
    if (this.slipstreamStrength > 0.08 && player.grounded && !this.finished) {
      player.forwardSpeed = Math.min(114, player.forwardSpeed + this.slipstreamStrength * 5.8 * clampedDt);
      player.nitro = Math.min(1, player.nitro + this.slipstreamStrength * 0.065 * clampedDt);
    }

    const standings = this.buildStandings(player);
    // Clean Overtake Badge + SFX trigger when advancing race position!
    if (!this.finished && this.raceTime > 1.2 && this.playerPosition < this.prevPlayerPosition && this.overtakeCooldown <= 0) {
      this.overtakeCooldown = 1.6;
      const pIdx = standings.findIndex((e) => e.isPlayer);
      const passed = (pIdx >= 0 && pIdx + 1 < standings.length) ? standings[pIdx + 1].name : 'RIVAL';
      if (this.cb.onOvertake) {
        this.cb.onOvertake(this.playerPosition, passed);
      }
    }
    this.prevPlayerPosition = this.playerPosition;
  }
}

// Coastal Supercar TAXI Mode Manager:
// Sleek thin glowing emerald/gold ground bay (height <= 0.28m, opacity <= 0.22) + crisp floating VIP badge
// + 2 AI Rival Taxis racing to the same VIP pickup bay (FIRST PICKUP +$150)
// + quick hinged door-open/close animation + chime SFX + 30-40s live fare meter + NO SCRATCH +$150 & FAST DELIVERY!
const TAXI_LANDMARKS = [
  { name: 'DOWNTOWN PLAZA', u: 0.04, lat: 5.8 },
  { name: 'BAY BRIDGE', u: 0.27, lat: 5.2 },
  { name: 'PALM BEACH', u: 0.46, lat: 5.8 },
  { name: 'HARBOR HOTEL', u: 0.61, lat: 5.6 },
  { name: 'SKYLINE TUNNEL', u: 0.76, lat: 4.8 },
  { name: 'MARINA PROMENADE', u: 0.91, lat: 5.6 },
];

export class TaxiModeManager {
  constructor(scene, track, callbacks = {}) {
    this.scene = scene;
    this.track = track;
    this.cb = callbacks;

    this.active = false;
    this.phase = 'pickup'; // 'pickup' | 'boarding' | 'dropoff' | 'exiting'
    this.cash = 0;
    this.combo = 1;
    this.completedTrips = 0;
    this.timer = 34.0;
    this.timerMax = 34.0;
    this.estFare = 320;
    this.estTimerSec = 34;
    this.liveMeter = 0;
    this.distanceM = 0;
    this.targetLandmark = TAXI_LANDMARKS[0];
    this.nextDropoffLandmark = TAXI_LANDMARKS[1];
    this.targetPos = new THREE.Vector3();
    this.targetU = 0.068;
    this.targetLat = 5.8;
    this.tripBonus = 0;
    this.scrapeCount = 0;
    this.scrapeDebounce = 0;
    this.slowHintCooldown = 0;
    this.firstPickupWon = true;
    this.clock = 0;

    // Full ~1.6s door-open/close enter & exit choreography state
    this.doorOpen = 0; // 0..1 synced to player supercar hinged door
    this.seqTimer = 0;
    this.seqDuration = 1.60;
    this.seqDoorSoundFired = false;
    this.pendingPayout = null;

    // 2 AI Rival Taxis racing toward the same VIP pickup bay
    this.rivalTaxis = [];

    // Scratch vectors & matrices (zero per-frame GC allocations)
    this._up = new THREE.Vector3(0, 1, 0);
    this.curbPos = new THREE.Vector3();
    this._doorPos = new THREE.Vector3();
    this._seatPos = new THREE.Vector3();
    this._exitCurbPos = new THREE.Vector3();
    this._carRight = new THREE.Vector3();
    this._carFwd = new THREE.Vector3();
    this._prevPlayerPos = new THREE.Vector3();
    this._hasPrevPos = false;
    this._rtFwd = new THREE.Vector3();
    this._rtRight = new THREE.Vector3();
    this._rtNegFwd = new THREE.Vector3();
    this._rtRotMat = new THREE.Matrix4();

    this._buildVisuals();
    this._buildPassenger();
    this._initRivalTaxis();
  }

  _buildVisuals() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);

    // 1. Sleek Flat Glowing Emerald/Gold Ground Bay + Soft Low Fading Rim Halo (height 0.28m, opacity <= 0.22)
    this.ringGroup = new THREE.Group();
    this.markerColor = new THREE.Color(0x28ff86);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: this.markerColor.clone(),
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(3.45, 3.72, 48), this.ringMat);
    outerRing.rotation.x = -Math.PI * 0.5;
    outerRing.position.y = 0.06;
    this.ringGroup.add(outerRing);

    this.innerRingMat = new THREE.MeshBasicMaterial({
      color: this.markerColor.clone(),
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(2.75, 2.86, 48), this.innerRingMat);
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.055;
    this.ringGroup.add(innerRing);

    // Ultra-subtle low fading rim halo (height = 0.26m, max opacity = 0.20)
    this.haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: this.markerColor.clone() },
        uMaxOpacity: { value: 0.20 },
      },
      vertexShader: /* glsl */ `
        varying float vH;
        void main() {
          vH = uv.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision mediump float;
        uniform vec3 uColor;
        uniform float uMaxOpacity;
        varying float vH;
        void main() {
          float fade = pow(clamp(1.0 - vH, 0.0, 1.0), 2.3);
          gl_FragColor = vec4(uColor, fade * uMaxOpacity);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Mesh(new THREE.CylinderGeometry(3.60, 3.59, 0.26, 48, 1, true), this.haloMat);
    halo.position.y = 0.16;
    this.ringGroup.add(halo);

    // 2. Minimal Compact Pin Chevron + Crisp Floating VIP Badge Sprite
    this.pinGroup = new THREE.Group();
    this.pinMat = new THREE.MeshStandardMaterial({
      color: this.markerColor.clone(),
      emissive: this.markerColor.clone(),
      emissiveIntensity: 1.5,
      roughness: 0.22,
      metalness: 0.68,
      transparent: true,
      opacity: 0.90,
    });
    const pinTip = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 16), this.pinMat);
    pinTip.rotation.x = Math.PI;
    this.pinGroup.add(pinTip);
    this.pinGroup.position.y = 1.25;
    this.ringGroup.add(this.pinGroup);

    // Crisp Floating VIP Badge Sprite (e.g. "VIP • $320 • 34S" or "DROP-OFF • BAY BRIDGE")
    this._badgeCanvas = document.createElement('canvas');
    this._badgeCanvas.width = 512;
    this._badgeCanvas.height = 128;
    this._badgeCtx = this._badgeCanvas.getContext('2d');
    this._badgeTex = new THREE.CanvasTexture(this._badgeCanvas);
    this._badgeTex.colorSpace = THREE.SRGBColorSpace;
    this._badgeSpriteMat = new THREE.SpriteMaterial({
      map: this._badgeTex,
      transparent: true,
      depthWrite: false,
    });
    this.badgeSprite = new THREE.Sprite(this._badgeSpriteMat);
    this.badgeSprite.scale.set(5.4, 1.35, 1.0);
    this.badgeSprite.position.y = 2.38;
    this.ringGroup.add(this.badgeSprite);

    this.group.add(this.ringGroup);
  }

  _buildPassenger() {
    // Sleek, cleanly proportioned stylized 3D VIP passenger standing on the sidewalk curb beside the pickup bay
    this.passenger = new THREE.Group();
    this.paxMaterials = [];

    const makePaxMat = (color, roughness = 0.50, metalness = 0.10, emissive = 0x000000, emissiveIntensity = 0) => {
      const m = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        emissive,
        emissiveIntensity,
        transparent: true,
        opacity: 1.0,
      });
      this.paxMaterials.push(m);
      return m;
    };

    const coatMat = makePaxMat(0x1b2334, 0.48, 0.14);
    const slackMat = makePaxMat(0x131822, 0.56, 0.10);
    const shirtMat = makePaxMat(0xeef3fa, 0.38, 0.04, 0x262f3c, 0.24);
    const skinMat = makePaxMat(0xdca886, 0.54, 0.04);
    const hairMat = makePaxMat(0x181312, 0.60, 0.12);
    const shoeMat = makePaxMat(0x101116, 0.32, 0.26);
    const accentGold = makePaxMat(0xffd46a, 0.22, 0.82, 0xffaa2c, 0.65);

    // Subtle grounded contact shadow disc
    const shadMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.paxMaterials.push(shadMat);
    const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.34, 20), shadMat);
    shadowDisc.rotation.x = -Math.PI * 0.5;
    shadowDisc.position.y = 0.024;
    this.passenger.add(shadowDisc);

    // Articulated slim legs + sculpted shoes
    const legGeo = new THREE.CapsuleGeometry(0.062, 0.62, 6, 12);
    const shoeGeo = new THREE.SphereGeometry(0.070, 12, 8);
    shoeGeo.scale(0.86, 0.50, 1.52);

    this.paxLeftLeg = new THREE.Group();
    this.paxLeftLeg.position.set(-0.098, 0.83, 0);
    const lLeg = new THREE.Mesh(legGeo, slackMat);
    lLeg.position.y = -0.37;
    const lShoe = new THREE.Mesh(shoeGeo, shoeMat);
    lShoe.position.set(0, -0.78, 0.04);
    this.paxLeftLeg.add(lLeg, lShoe);
    this.passenger.add(this.paxLeftLeg);

    this.paxRightLeg = new THREE.Group();
    this.paxRightLeg.position.set(0.098, 0.83, 0);
    const rLeg = new THREE.Mesh(legGeo, slackMat);
    rLeg.position.y = -0.37;
    const rShoe = new THREE.Mesh(shoeGeo, shoeMat);
    rShoe.position.set(0, -0.78, 0.04);
    this.paxRightLeg.add(rLeg, rShoe);
    this.passenger.add(this.paxRightLeg);

    // Upper body pivot (bends gracefully when stepping into/out of low supercar cockpit)
    this.paxUpper = new THREE.Group();
    this.paxUpper.position.set(0, 0.85, 0);
    this.passenger.add(this.paxUpper);

    // Tapered tailored coat torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.145, 0.56, 16), coatMat);
    torso.scale.set(1.0, 1.0, 0.64);
    torso.position.y = 0.28;
    this.paxUpper.add(torso);

    // Crisp V-collar shirt & subtle gold VIP lapel pin
    const shirt = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.040, 0.21, 12), shirtMat);
    shirt.position.set(0, 0.44, 0.090);
    this.paxUpper.add(shirt);

    const lapelPin = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 8), accentGold);
    lapelPin.position.set(0.075, 0.43, 0.120);
    this.paxUpper.add(lapelPin);

    // Smooth rounded shoulders
    const shoulderGeo = new THREE.SphereGeometry(0.074, 12, 8);
    const lSh = new THREE.Mesh(shoulderGeo, coatMat);
    lSh.position.set(-0.20, 0.51, 0);
    const rSh = new THREE.Mesh(shoulderGeo, coatMat);
    rSh.position.set(0.20, 0.51, 0);
    this.paxUpper.add(lSh, rSh);

    // Neck + sculpted head + modern swept hair
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.09, 12), skinMat);
    neck.position.y = 0.60;
    this.paxUpper.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 16, 12), skinMat);
    head.scale.set(0.92, 1.06, 0.96);
    head.position.y = 0.74;
    this.paxUpper.add(head);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.scale.set(0.95, 1.04, 1.0);
    hair.position.set(0, 0.755, -0.012);
    this.paxUpper.add(hair);

    // Articulated slim arms + hands
    const armGeo = new THREE.CapsuleGeometry(0.044, 0.44, 6, 10);
    const handGeo = new THREE.SphereGeometry(0.043, 8, 8);

    this.paxLeftArm = new THREE.Group();
    this.paxLeftArm.position.set(-0.22, 0.50, 0);
    const lArm = new THREE.Mesh(armGeo, coatMat);
    lArm.position.y = -0.24;
    const lHand = new THREE.Mesh(handGeo, skinMat);
    lHand.position.y = -0.50;
    this.paxLeftArm.add(lArm, lHand);
    this.paxUpper.add(this.paxLeftArm);

    this.paxRightArm = new THREE.Group();
    this.paxRightArm.position.set(0.22, 0.50, 0);
    const rArm = new THREE.Mesh(armGeo, coatMat);
    rArm.position.y = -0.24;
    const rHand = new THREE.Mesh(handGeo, skinMat);
    rHand.position.y = -0.50;
    this.paxRightArm.add(rArm, rHand);
    this.paxUpper.add(this.paxRightArm);

    this.passenger.visible = false;
    this.group.add(this.passenger);
  }

  _setPassengerOpacity(alpha) {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    this.passenger.visible = this.active && a > 0.01;
    for (let i = 0; i < this.paxMaterials.length; i++) {
      const m = this.paxMaterials[i];
      m.opacity = i === 0 ? a * 0.38 : a;
    }
  }

  _initRivalTaxis() {
    const specs = [
      { name: 'APEX CAB 01', paint: 'carbon', baseLane: -3.2, baseSpeed: 54.5, offsetM: -26 },
      { name: 'APEX CAB 02', paint: 'gold', baseLane: 2.2, baseSpeed: 58.0, offsetM: -52 },
    ];
    const signGeo = new THREE.BoxGeometry(0.68, 0.16, 0.26);
    const signMat = new THREE.MeshStandardMaterial({
      color: 0xffd23a,
      emissive: 0xffb81c,
      emissiveIntensity: 3.0,
      roughness: 0.25,
      metalness: 0.2,
    });

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const model = new HyperSupercar(sp.paint, { isAI: true });
      // Sleek glowing yellow rooftop TAXI lightbar beacon
      const taxiBeacon = new THREE.Mesh(signGeo, signMat);
      taxiBeacon.position.set(0, 1.24, -0.05);
      model.chassis.add(taxiBeacon);
      model.root.visible = false;
      this.scene.add(model.root);

      this.rivalTaxis.push({
        id: i,
        name: sp.name,
        model,
        active: false,
        u: 0,
        lateral: sp.baseLane,
        baseLane: sp.baseLane,
        baseSpeed: sp.baseSpeed,
        offsetM: sp.offsetM,
        speed: sp.baseSpeed,
        steerVisual: 0,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
      });
    }
  }

  _updateBadgeTexture(title, accentHex) {
    const ctx = this._badgeCtx;
    const w = this._badgeCanvas.width;
    const h = this._badgeCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Sleek dark frosted glass pill with glowing emerald/gold border
    const r = 28;
    const pad = 10;
    ctx.beginPath();
    ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, r);
    ctx.fillStyle = 'rgba(7, 13, 24, 0.86)';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    // Crisp glowing text
    ctx.font = '900 34px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accentHex;
    ctx.shadowColor = accentHex;
    ctx.shadowBlur = 14;
    ctx.fillText(title, w * 0.5, h * 0.52);
    ctx.shadowBlur = 0;

    this._badgeTex.needsUpdate = true;
  }

  _applyMarkerColor(hex) {
    this.markerColor.setHex(hex);
    this.ringMat.color.setHex(hex);
    this.innerRingMat.color.setHex(hex);
    this.haloMat.uniforms.uColor.value.setHex(hex);
    this.pinMat.color.setHex(hex);
    this.pinMat.emissive.setHex(hex);
  }

  _placeMarkerOnRoad(u, lat) {
    const s = u * this.track.totalLength;
    this.targetPos.copy(this.track.getTrackPoint(s, lat));
    const norm = this.track.getTrackNormal(s, lat);
    this.ringGroup.position.copy(this.targetPos);
    this.ringGroup.quaternion.setFromUnitVectors(this._up, norm);

    // Sidewalk curb anchor cleanly beside the pickup/drop-off bay
    const sideSign = lat >= 0 ? 1 : -1;
    const curbLat = sideSign * (this.track.halfWidth + 0.42);
    this.curbPos.copy(this.track.getTrackPoint(s, curbLat));
    this.curbPos.y += 0.08;
  }

  _placeRivalTaxiTransform(rt, laneYaw) {
    const s = rt.u * this.track.totalLength;
    const f = this.track.getFrameAtU(rt.u);
    const pt = this.track.getTrackPoint(s, rt.lateral);
    const norm = this.track.getTrackNormal(s, rt.lateral);

    rt.pos.copy(pt);
    rt.model.root.position.copy(pt);

    const fwd = this._rtFwd.copy(f.tangent).addScaledVector(f.right, -laneYaw).normalize();
    fwd.addScaledVector(norm, -fwd.dot(norm)).normalize();
    const right = this._rtRight.crossVectors(fwd, norm).normalize();
    this._rtNegFwd.copy(fwd).negate();
    this._rtRotMat.makeBasis(right, norm, this._rtNegFwd);
    rt.quat.setFromRotationMatrix(this._rtRotMat);
    rt.model.root.quaternion.copy(rt.quat);
  }

  _pickDropoffPlan(fromU) {
    let chosen = TAXI_LANDMARKS[0];
    let bestDu = 99;
    for (const lm of TAXI_LANDMARKS) {
      const du = ((lm.u - fromU) % 1 + 1) % 1;
      if (du >= 0.16 && du < bestDu) {
        bestDu = du;
        chosen = lm;
      }
    }
    if (bestDu > 1) bestDu = 0.24;
    const tripDistM = Math.round(bestDu * this.track.totalLength);
    // Fixed realistic countdown: 30s-40s scaled cleanly by route distance
    const timerSec = Math.round(THREE.MathUtils.clamp(29 + (tripDistM - 420) * 0.018, 30, 40));
    const estFare = Math.round(140 + tripDistM * 0.28);
    return { landmark: chosen, timerSec, estFare };
  }

  isDoorSequenceActive() {
    return this.active && (this.phase === 'boarding' || this.phase === 'exiting');
  }

  notifyScrape() {
    if (!this.active || this.phase !== 'dropoff' || this.scrapeDebounce > 0) return;
    this.scrapeCount += 1;
    this.scrapeDebounce = 0.75;
  }

  setModeActive(isTaxi, playerU = 0.004) {
    this.active = isTaxi;
    this.group.visible = isTaxi;
    this.doorOpen = 0;
    if (!isTaxi) this._setPassengerOpacity(0);
    for (const rt of this.rivalTaxis) {
      rt.active = isTaxi;
      rt.model.root.visible = isTaxi;
    }
    if (isTaxi) {
      this.reset(playerU);
    }
  }

  reset(playerU = 0.004) {
    this.cash = 0;
    this.combo = 1;
    this.completedTrips = 0;
    this.tripBonus = 0;
    this.liveMeter = 0;
    this.scrapeCount = 0;
    this.doorOpen = 0;
    this.firstPickupWon = true;
    this._hasPrevPos = false;
    this._spawnPickup(playerU);
  }

  _spawnPickup(playerU) {
    this.phase = 'pickup';
    this.liveMeter = 0;
    this.tripBonus = 0;
    this.scrapeCount = 0;
    this.doorOpen = 0;
    this.firstPickupWon = true;

    // Place VIP pickup bay ~225-245m ahead so both player and 2 AI Rival Taxis sprint to claim it!
    const aheadU = (playerU + 0.068) % 1;
    this.targetU = aheadU;
    this.targetLat = 5.6;
    this.targetLandmark = this._nearestLandmark(aheadU);

    // Preview destination fare & 30-40s timer on the floating VIP badge!
    const plan = this._pickDropoffPlan(aheadU);
    this.nextDropoffLandmark = plan.landmark;
    this.estFare = plan.estFare;
    this.estTimerSec = plan.timerSec;
    this.timer = plan.timerSec;
    this.timerMax = plan.timerSec;

    this._applyMarkerColor(0x28ff86);
    this._placeMarkerOnRoad(this.targetU, this.targetLat);
    this._updateBadgeTexture(`VIP • $${this.estFare} • ${this.estTimerSec}S`, '#48ff9b');
    this.ringGroup.visible = true;

    // Stand waiting VIP passenger cleanly on the sidewalk curb beside the emerald pickup bay
    this.passenger.position.copy(this.curbPos);
    this.passenger.lookAt(this.targetPos.x, this.curbPos.y, this.targetPos.z);
    this.paxUpper.rotation.set(0, 0, 0);
    this.paxUpper.position.y = 0.85;
    this.paxLeftLeg.rotation.x = 0;
    this.paxRightLeg.rotation.x = 0;
    this.paxLeftArm.rotation.set(0, 0, 0.08);
    this._setPassengerOpacity(1.0);

    // Launch 2 AI Rival Taxis behind/alongside racing to the same VIP bay!
    const totalLen = this.track.totalLength;
    for (let i = 0; i < this.rivalTaxis.length; i++) {
      const rt = this.rivalTaxis[i];
      rt.active = this.active;
      rt.u = (((playerU + rt.offsetM / totalLen) % 1) + 1) % 1;
      rt.lateral = rt.baseLane;
      rt.speed = 38 + i * 4;
      rt.steerVisual = 0;
      rt.model.root.visible = this.active;
      this._placeRivalTaxiTransform(rt, 0);
    }
  }

  _beginBoarding(player) {
    this.phase = 'boarding';
    this.seqTimer = 0;
    this.seqDuration = 1.60;
    this.seqDoorSoundFired = false;
    this.doorOpen = 0;
    this.firstPickupWon = true;
    this.ringGroup.visible = false;

    // Compute world anchors for right-side (+X) passenger door & interior seat
    this._carRight.set(1, 0, 0).applyQuaternion(player.worldQuat);
    this._carFwd.set(0, 0, -1).applyQuaternion(player.worldQuat);
    this._doorPos.copy(player.pos).addScaledVector(this._carRight, 1.48).addScaledVector(this._carFwd, -0.04);
    this._doorPos.y = player.pos.y;
    this._seatPos.copy(player.pos).addScaledVector(this._carRight, 0.34).addScaledVector(this._carFwd, 0.04);
    this._seatPos.y = player.pos.y + 0.14;
  }

  _spawnDropoff(playerU) {
    this.phase = 'dropoff';
    this.doorOpen = 0;
    this.tripBonus = 0;
    this.scrapeCount = 0;
    this.scrapeDebounce = 0;
    this._hasPrevPos = false;

    const plan = this._pickDropoffPlan(playerU);
    this.timerMax = plan.timerSec;
    this.timer = plan.timerSec;
    this.estFare = plan.estFare;
    this.liveMeter = 65.0; // Base VIP flag-drop fare

    this.targetLandmark = plan.landmark;
    this.targetU = plan.landmark.u;
    this.targetLat = plan.landmark.lat;

    this._applyMarkerColor(0xffcf46);
    this._placeMarkerOnRoad(this.targetU, this.targetLat);
    this._updateBadgeTexture(`DROP-OFF • ${this.targetLandmark.name}`, '#ffd85e');
    this.ringGroup.visible = true;
    this._setPassengerOpacity(0);

    if (this.cb.onTripStart) {
      this.cb.onTripStart(this.targetLandmark.name, this.timerMax, this.estFare, this.firstPickupWon);
    }
  }

  _beginExiting(player) {
    this.phase = 'exiting';
    this.seqTimer = 0;
    this.seqDuration = 1.60;
    this.seqDoorSoundFired = false;
    this.doorOpen = 0;
    this.ringGroup.visible = false;

    const meterFare = Math.round(this.liveMeter);
    const firstPickupBonus = this.firstPickupWon ? 150 : 0;
    const noScratchBonus = this.scrapeCount === 0 ? 150 : 0;
    const fastDeliveryBonus = Math.round(this.timer * 8.0);
    const stuntBonus = Math.round(this.tripBonus);
    const usedCombo = this.combo;
    const totalEarned = Math.round((meterFare + firstPickupBonus + noScratchBonus + fastDeliveryBonus + stuntBonus) * usedCombo);

    this.pendingPayout = {
      destName: this.targetLandmark.name,
      meterFare,
      firstPickupBonus,
      noScratchBonus,
      fastDeliveryBonus,
      stuntBonus,
      usedCombo,
      totalEarned,
    };

    // Anchor reverse exit choreography from right-side seat -> door -> sidewalk curb
    this._carRight.set(1, 0, 0).applyQuaternion(player.worldQuat);
    this._carFwd.set(0, 0, -1).applyQuaternion(player.worldQuat);
    this._seatPos.copy(player.pos).addScaledVector(this._carRight, 0.34).addScaledVector(this._carFwd, 0.04);
    this._seatPos.y = player.pos.y + 0.14;
    this._doorPos.copy(player.pos).addScaledVector(this._carRight, 1.52).addScaledVector(this._carFwd, -0.04);
    this._doorPos.y = player.pos.y;
    this._exitCurbPos.copy(this.curbPos);
    if (this._exitCurbPos.distanceToSquared(this._doorPos) > 64) {
      // Fallback sidewalk point cleanly to the right of the car if player stopped far from landmark curb
      this._exitCurbPos.copy(player.pos).addScaledVector(this._carRight, 3.6).addScaledVector(this._carFwd, 0.25);
      this._exitCurbPos.y = player.pos.y + 0.06;
    }

    this.passenger.position.copy(this._seatPos);
    this.passenger.lookAt(this._doorPos.x, this._seatPos.y, this._doorPos.z);
    this._setPassengerOpacity(0);
  }

  _nearestLandmark(u) {
    let best = TAXI_LANDMARKS[0];
    let minD = 99;
    for (const lm of TAXI_LANDMARKS) {
      let d = Math.abs(lm.u - u);
      if (d > 0.5) d = 1 - d;
      if (d < minD) {
        minD = d;
        best = lm;
      }
    }
    return best;
  }

  _updateRivalTaxis(clampedDt, player, darkness) {
    const totalLen = this.track.totalLength;
    const playerLat = player.lastTrackSample ? player.lastTrackSample.lateral : 0;

    for (let i = 0; i < this.rivalTaxis.length; i++) {
      const rt = this.rivalTaxis[i];
      if (!rt.active) continue;
      rt.model.root.visible = true;

      let duTarget = this.targetU - rt.u;
      if (duTarget > 0.5) duTarget -= 1;
      if (duTarget < -0.5) duTarget += 1;
      const distToBay = duTarget * totalLen;

      // In pickup phase, rival taxis race toward the VIP bay (fair, beatable speed) and aim for its lane near arrival
      let targetSpd = rt.baseSpeed;
      let desiredLat = rt.baseLane;
      if (this.phase === 'pickup') {
        if (distToBay > 0 && distToBay < 38) {
          targetSpd = Math.max(24, rt.baseSpeed * (0.45 + (distToBay / 38) * 0.55));
          desiredLat = this.targetLat;
        } else if (distToBay > 38 && distToBay < 110) {
          desiredLat = THREE.MathUtils.lerp(rt.baseLane, this.targetLat, 0.5);
        }
      } else {
        // During drop-off, cruise smoothly on outer highway lanes clear of the drop-off bay
        targetSpd = 42 + i * 5;
        desiredLat = i === 0 ? -5.8 : -2.2;
      }

      // Clean avoidance around player car
      let duP = player.trackU - rt.u;
      if (duP > 0.5) duP -= 1;
      if (duP < -0.5) duP += 1;
      const distP = duP * totalLen;
      if (distP > -10 && distP < 22 && Math.abs(playerLat - rt.lateral) < 3.4) {
        desiredLat = playerLat >= 0 ? -4.8 : 4.8;
      }

      rt.speed += (targetSpd - rt.speed) * Math.min(1, clampedDt * 2.8);
      rt.u = (((rt.u + (rt.speed * clampedDt) / totalLen) % 1) + 1) % 1;
      const latDelta = THREE.MathUtils.clamp(desiredLat, -8.5, 8.5) - rt.lateral;
      const latStep = latDelta * Math.min(1, clampedDt * 3.0);
      rt.lateral = THREE.MathUtils.clamp(rt.lateral + latStep, -9.0, 9.0);
      rt.steerVisual = THREE.MathUtils.clamp(-latDelta * 0.08, -0.4, 0.4);

      const laneYaw = THREE.MathUtils.clamp(-latStep / Math.max(0.25, rt.speed * clampedDt), -0.16, 0.16);
      this._placeRivalTaxiTransform(rt, laneYaw);

      const fNow = this.track.getFrameAtU(rt.u);
      rt.model.updateVisuals(clampedDt, {
        forwardSpeed: rt.speed,
        speedKmh: rt.speed * 3.6,
        steerAngle: rt.steerVisual,
        braking: targetSpd < rt.speed - 5,
        driftSlip: 0,
        nitroActive: false,
        grounded: true,
        suspensionHeave: 0,
        pitchAngle: 0,
        rollAngle: THREE.MathUtils.clamp(-rt.steerVisual * 0.1, -0.05, 0.05),
        inTunnel: fNow.inTunnel,
        darkness,
      });

      // Check if an AI Rival Taxi steals the VIP pickup first!
      if (this.phase === 'pickup' && rt.pos.distanceTo(this.targetPos) < 8.5) {
        this.combo = 1;
        if (this.cb.onRivalStoleFare) this.cb.onRivalStoleFare(rt.name);
        this._spawnPickup(player.trackU);
        return;
      }

      // Clean elastic bump if player collides with a rival taxi
      if (Math.abs(distP) < 4.5 && Math.abs(playerLat - rt.lateral) < 2.08) {
        const pushSign = playerLat >= rt.lateral ? 1 : -1;
        player.lateralSpeed += pushSign * 4.5;
        rt.lateral = THREE.MathUtils.clamp(rt.lateral - pushSign * 1.1, -9.0, 9.0);
        this.notifyScrape();
      }
    }
  }

  update(dt, player, darkness = 0) {
    if (!this.active) return;
    const clampedDt = Math.min(dt, 0.05);
    this.clock += clampedDt;
    if (this.scrapeDebounce > 0) this.scrapeDebounce = Math.max(0, this.scrapeDebounce - clampedDt);
    if (this.slowHintCooldown > 0) this.slowHintCooldown = Math.max(0, this.slowHintCooldown - clampedDt);

    // Subtle ground ring pulse + floating VIP badge gentle hover
    if (this.ringGroup.visible) {
      const pulse = 1.0 + Math.sin(this.clock * 3.4) * 0.03;
      this.ringGroup.scale.set(pulse, 1.0, pulse);
      const bob = Math.sin(this.clock * 3.2) * 0.14;
      this.pinGroup.position.y = 1.25 + bob;
      this.pinGroup.rotation.y = this.clock * 1.5;
      this.badgeSprite.position.y = 2.38 + bob;
    }

    // Update 2 AI Rival Taxis racing on the loop
    this._updateRivalTaxis(clampedDt, player, darkness);

    // --- PHASE: FULL PICKUP BOARDING CHOREOGRAPHY (~1.60s) ---
    if (this.phase === 'boarding') {
      this.seqTimer += clampedDt;
      const t = this.seqTimer;

      // Gently bring supercar to a poised standstill in Gear 1 while passenger boards
      player.forwardSpeed *= Math.exp(-9.0 * clampedDt);
      player.lateralSpeed *= Math.exp(-10.0 * clampedDt);
      if (Math.abs(player.forwardSpeed) < 0.08) player.forwardSpeed = 0;

      // Refresh right-side door & seat world anchors as car settles
      this._carRight.set(1, 0, 0).applyQuaternion(player.worldQuat);
      this._carFwd.set(0, 0, -1).applyQuaternion(player.worldQuat);
      this._doorPos.copy(player.pos).addScaledVector(this._carRight, 1.48).addScaledVector(this._carFwd, -0.04);
      this._doorPos.y = player.pos.y;
      this._seatPos.copy(player.pos).addScaledVector(this._carRight, 0.34).addScaledVector(this._carFwd, 0.04);
      this._seatPos.y = player.pos.y + 0.14;

      if (t < 0.58) {
        // 0.00 - 0.58s: Passenger walks smoothly from sidewalk curb to right-side passenger door
        const w = t / 0.58;
        const easeW = w * w * (3 - 2 * w);
        this.passenger.position.lerpVectors(this.curbPos, this._doorPos, easeW);
        this.passenger.lookAt(this._doorPos.x, this.passenger.position.y, this._doorPos.z);
        const stride = Math.sin(t * 16.5);
        this.paxLeftLeg.rotation.x = stride * 0.54;
        this.paxRightLeg.rotation.x = -stride * 0.54;
        this.paxLeftArm.rotation.set(-stride * 0.40, 0, 0.08);
        this.paxRightArm.rotation.set(stride * 0.40, 0, -0.08);
        this.paxUpper.rotation.x = 0.08;
        this.paxUpper.position.y = 0.85 + Math.abs(stride) * 0.028;
        this._setPassengerOpacity(1.0);
      } else if (t < 1.18) {
        // 0.58 - 1.18s: Passenger bends & steps smoothly into seat and fades into cockpit
        const e = (t - 0.58) / 0.60;
        const easeE = e * e * (3 - 2 * e);
        this.passenger.position.lerpVectors(this._doorPos, this._seatPos, easeE);
        this.passenger.lookAt(this._seatPos.x, this.passenger.position.y, this._seatPos.z);
        this.paxLeftLeg.rotation.x = -easeE * 0.55;
        this.paxRightLeg.rotation.x = -easeE * 0.35;
        this.paxUpper.rotation.x = 0.12 + easeE * 0.58;
        this.paxUpper.position.y = 0.85 - easeE * 0.25;
        this._setPassengerOpacity(1.0 - Math.pow(e, 1.35));
      } else {
        this._setPassengerOpacity(0);
      }

      // Hinged door swings open (0.30..0.64s) -> holds open (0.64..1.18s) -> swings shut (1.18..1.54s)
      if (t < 0.30) this.doorOpen = 0;
      else if (t < 0.64) this.doorOpen = (t - 0.30) / 0.34;
      else if (t < 1.18) this.doorOpen = 1.0;
      else if (t < 1.54) this.doorOpen = 1.0 - (t - 1.18) / 0.36;
      else this.doorOpen = 0;

      if (!this.seqDoorSoundFired && t >= 1.50) {
        this.seqDoorSoundFired = true;
        if (this.cb.onDoorThud) this.cb.onDoorThud(true);
      }

      if (t >= this.seqDuration) {
        this.doorOpen = 0;
        this._setPassengerOpacity(0);
        this._spawnDropoff(player.trackU);
      }
      return;
    }

    // --- PHASE: FULL REVERSE DROP-OFF CHOREOGRAPHY (~1.60s) ---
    if (this.phase === 'exiting') {
      this.seqTimer += clampedDt;
      const t = this.seqTimer;

      player.forwardSpeed *= Math.exp(-9.5 * clampedDt);
      player.lateralSpeed *= Math.exp(-10.0 * clampedDt);
      if (Math.abs(player.forwardSpeed) < 0.08) player.forwardSpeed = 0;

      // Hinged door opens (0.00..0.32s) -> holds open while stepping out (0.32..0.78s) -> swings shut (0.78..1.12s)
      if (t < 0.32) this.doorOpen = t / 0.32;
      else if (t < 0.78) this.doorOpen = 1.0;
      else if (t < 1.12) this.doorOpen = 1.0 - (t - 0.78) / 0.34;
      else this.doorOpen = 0;

      if (!this.seqDoorSoundFired && t >= 1.08) {
        this.seqDoorSoundFired = true;
        if (this.cb.onDoorThud) this.cb.onDoorThud(false);
      }

      if (t < 0.24) {
        this._setPassengerOpacity(0);
      } else if (t < 0.78) {
        // 0.24 - 0.78s: Passenger steps out of cockpit seat beside right-side door & straightens up
        const u = (t - 0.24) / 0.54;
        const easeU = u * u * (3 - 2 * u);
        this.passenger.position.lerpVectors(this._seatPos, this._doorPos, easeU);
        this.passenger.lookAt(this._doorPos.x, this.passenger.position.y, this._doorPos.z);
        this.paxLeftLeg.rotation.x = -(1 - easeU) * 0.48;
        this.paxRightLeg.rotation.x = -(1 - easeU) * 0.30;
        this.paxUpper.rotation.x = (1 - easeU) * 0.54;
        this.paxUpper.position.y = 0.85 - (1 - easeU) * 0.22;
        this.paxLeftArm.rotation.set(0, 0, 0.08);
        this.paxRightArm.rotation.set(0, 0, -0.08);
        this._setPassengerOpacity(Math.min(1.0, u * 2.4));
      } else {
        // 0.78 - 1.60s: Door shuts as passenger walks smoothly onto the sidewalk curb and fades out cleanly
        const w = Math.min(1, (t - 0.78) / 0.80);
        const easeW = w * w * (3 - 2 * w);
        this.passenger.position.lerpVectors(this._doorPos, this._exitCurbPos, easeW);
        this.passenger.lookAt(this._exitCurbPos.x, this.passenger.position.y, this._exitCurbPos.z);
        const stride = Math.sin((t - 0.78) * 16.0);
        this.paxLeftLeg.rotation.x = stride * 0.50;
        this.paxRightLeg.rotation.x = -stride * 0.50;
        this.paxLeftArm.rotation.set(-stride * 0.38, 0, 0.08);
        this.paxRightArm.rotation.set(stride * 0.38, 0, -0.08);
        this.paxUpper.rotation.x = 0.06;
        this.paxUpper.position.y = 0.85 + Math.abs(stride) * 0.025;
        const fadeAlpha = w < 0.42 ? 1.0 : Math.max(0, 1.0 - (w - 0.42) / 0.58);
        this._setPassengerOpacity(fadeAlpha);
      }

      if (t >= this.seqDuration) {
        this.doorOpen = 0;
        this._setPassengerOpacity(0);
        const pay = this.pendingPayout;
        this.pendingPayout = null;
        if (pay) {
          this.cash += pay.totalEarned;
          this.completedTrips += 1;
          this.combo = Math.min(5, this.combo + 1);
          if (this.cb.onDropoff) {
            this.cb.onDropoff(pay, this.cash);
          }
        }
        this._spawnPickup(player.trackU);
      }
      return;
    }

    // --- ACTIVE DRIVING PHASES: PICKUP & DROPOFF ---
    const dx = this.targetPos.x - player.pos.x;
    const dz = this.targetPos.z - player.pos.z;
    const directDist = Math.hypot(dx, dz);
    let du = ((this.targetU - player.trackU) % 1 + 1) % 1;
    if (du > 0.85) du = 0;
    this.distanceM = Math.round(Math.min(directDist, du * this.track.totalLength + 20));

    if (this.phase === 'pickup') {
      // Waiting passenger waves smoothly on the sidewalk curb facing the approaching supercar!
      this.passenger.lookAt(player.pos.x, this.curbPos.y, player.pos.z);
      const wave = Math.sin(this.clock * 6.0);
      this.paxRightArm.rotation.set(0, 0, -2.52 + wave * 0.34);
      this.paxLeftArm.rotation.set(0, 0, 0.08 + Math.sin(this.clock * 2.0) * 0.04);
      this.paxUpper.position.y = 0.85 + Math.sin(this.clock * 3.0) * 0.014;

      if (directDist < 10.6) {
        if (player.speedKmh < 58) {
          this._beginBoarding(player);
        } else if (this.slowHintCooldown <= 0) {
          this.slowHintCooldown = 1.6;
          if (this.cb.onSlowDownHint) this.cb.onSlowDownHint('SLOW DOWN TO CLAIM VIP PICKUP');
        }
      }
      return;
    }

    if (this.phase === 'dropoff') {
      let movedM = 0;
      if (this._hasPrevPos) {
        movedM = this._prevPlayerPos.distanceTo(player.pos);
        if (movedM > 15) movedM = 0;
      }
      this._prevPlayerPos.copy(player.pos);
      this._hasPrevPos = true;

      this.liveMeter += movedM * 0.30 + clampedDt * 1.4;

      if (player.isDrifting) {
        this.tripBonus += clampedDt * 45 * player.driftSlip;
      }
      if (!player.grounded) {
        this.tripBonus += clampedDt * 95;
      }

      this.timer = Math.max(0, this.timer - clampedDt);
      if (this.timer <= 0) {
        this.combo = 1;
        if (this.cb.onFareExpired) this.cb.onFareExpired();
        this._spawnPickup(player.trackU);
        return;
      }

      if (directDist < 10.8) {
        if (player.speedKmh < 65) {
          this._beginExiting(player);
        } else if (this.slowHintCooldown <= 0) {
          this.slowHintCooldown = 1.6;
          if (this.cb.onSlowDownHint) this.cb.onSlowDownHint('SLOW DOWN IN GOLD BAY TO DROP OFF');
        }
      }
    }
  }
}

// Sparse Single-Lane Highway Traffic Manager:
// Strictly 6 widely-spaced civilian sports cars (~590m apart) on outer lanes (±6.4m) so ≥2 wide clear lanes
// are ALWAYS open (never walling off the highway!) + thrilling risk/reward collision & NEAR MISS! combo!
export class TrafficManager {
  constructor(scene, track, callbacks = {}) {
    this.scene = scene;
    this.track = track;
    this.cb = callbacks;
    this.cars = [];
    this.active = true;
    this.nearMissCombo = 0;
    this.nearMissComboTimer = 0;

    this._tFwd = new THREE.Vector3();
    this._tRight = new THREE.Vector3();
    this._tNegFwd = new THREE.Vector3();
    this._tRotMat = new THREE.Matrix4();

    const specs = [
      { paint: 'silver', lane: -6.4, speed: 30, u: 0.12 },
      { paint: 'sapphire', lane: 6.4, speed: 33, u: 0.28 },
      { paint: 'emerald', lane: -6.4, speed: 29, u: 0.45 },
      { paint: 'carbon', lane: 6.4, speed: 34, u: 0.61 },
      { paint: 'silver', lane: -6.4, speed: 31, u: 0.77 },
      { paint: 'rosso', lane: 6.4, speed: 32, u: 0.93 },
    ];

    for (let i = 0; i < specs.length; i++) {
      const sp = specs[i];
      const model = new HyperSupercar(sp.paint, { isAI: true });
      this.scene.add(model.root);
      this.cars.push({
        id: i,
        model,
        u: sp.u,
        baseU: sp.u,
        lateral: sp.lane,
        speed: sp.speed,
        pos: new THREE.Vector3(),
        nearMissCd: 0,
        hitCd: 0,
      });
    }
    this.reset(0.004);
  }

  reset(playerU = 0.004) {
    this.nearMissCombo = 0;
    this.nearMissComboTimer = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      // Space evenly around the loop starting >= 150m ahead of player
      c.u = (playerU + 0.055 + (i / this.cars.length) * 0.92) % 1;
      c.nearMissCd = 0;
      c.hitCd = 0;
      this._placeCar(c);
    }
  }

  _placeCar(c) {
    const s = c.u * this.track.totalLength;
    const f = this.track.getFrameAtU(c.u);
    const pt = this.track.getTrackPoint(s, c.lateral);
    const norm = this.track.getTrackNormal(s, c.lateral);
    c.pos.copy(pt);
    c.model.root.position.copy(pt);

    const fwd = this._tFwd.copy(f.tangent);
    fwd.addScaledVector(norm, -fwd.dot(norm)).normalize();
    const right = this._tRight.crossVectors(fwd, norm).normalize();
    this._tNegFwd.copy(fwd).negate();
    this._tRotMat.makeBasis(right, norm, this._tNegFwd);
    c.model.root.quaternion.setFromRotationMatrix(this._tRotMat);
  }

  update(dt, player, darkness = 0, taxiTargetU = -1) {
    if (!this.active) return;
    const clampedDt = Math.min(dt, 0.04);
    const totalLen = this.track.totalLength;
    const playerLat = player.lastTrackSample ? player.lastTrackSample.lateral : 0;

    if (this.nearMissComboTimer > 0) {
      this.nearMissComboTimer = Math.max(0, this.nearMissComboTimer - clampedDt);
      if (this.nearMissComboTimer <= 0) this.nearMissCombo = 0;
    }

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.nearMissCd > 0) c.nearMissCd = Math.max(0, c.nearMissCd - clampedDt);
      if (c.hitCd > 0) c.hitCd = Math.max(0, c.hitCd - clampedDt);

      c.u = (((c.u + (c.speed * clampedDt) / totalLen) % 1) + 1) % 1;

      // Keep active TAXI pickup/drop-off bay completely clear of traffic cars
      let hideNearBay = false;
      if (taxiTargetU >= 0) {
        let duBay = c.u - taxiTargetU;
        if (duBay > 0.5) duBay -= 1;
        if (duBay < -0.5) duBay += 1;
        if (Math.abs(duBay * totalLen) < 38) hideNearBay = true;
      }
      c.model.root.visible = !hideNearBay;
      if (hideNearBay) continue;

      this._placeCar(c);

      const fNow = this.track.getFrameAtU(c.u);
      c.model.updateVisuals(clampedDt, {
        forwardSpeed: c.speed,
        speedKmh: c.speed * 3.6,
        steerAngle: 0,
        braking: false,
        driftSlip: 0,
        nitroActive: false,
        grounded: true,
        suspensionHeave: 0,
        pitchAngle: 0,
        rollAngle: 0,
        inTunnel: fNow.inTunnel,
        darkness,
      });

      let duP = player.trackU - c.u;
      if (duP > 0.5) duP -= 1;
      if (duP < -0.5) duP += 1;
      const distAlong = duP * totalLen;
      const latDiff = playerLat - c.lateral;
      const absAlong = Math.abs(distAlong);
      const absLat = Math.abs(latDiff);

      // Risky Traffic Collision: noticeable elastic bounce + brief ~28% speed drop + combo reset!
      if (absAlong < 4.4 && absLat < 2.02) {
        const pushSign = latDiff >= 0 ? 1 : -1;
        player.pos.addScaledVector(fNow.right, pushSign * (2.08 - absLat + 0.16));
        player.lateralSpeed += pushSign * 7.2;
        if (c.hitCd <= 0) {
          c.hitCd = 0.85;
          player.forwardSpeed *= 0.72;
          player.speedKmh = Math.abs(player.forwardSpeed) * 3.6;
          this.nearMissCombo = 0;
          this.nearMissComboTimer = 0;
          if (this.cb.onTrafficCollision) this.cb.onTrafficCollision(c.pos);
        }
      } else if (c.nearMissCd <= 0 && absAlong < 5.5 && absLat >= 2.15 && absLat <= 4.35 && player.speedKmh > 135) {
        // High-Reward Clean NEAR MISS! Big +28% N2O refill + escalating combo boost!
        c.nearMissCd = 3.5;
        this.nearMissCombo = Math.min(5, this.nearMissCombo + 1);
        this.nearMissComboTimer = 5.0;
        const n2oGain = Math.min(0.38, 0.28 + (this.nearMissCombo - 1) * 0.025);
        const pts = 150 * this.nearMissCombo;
        player.nitro = Math.min(1.0, player.nitro + n2oGain);
        player.totalScore += pts;
        if (this.cb.onNearMiss) this.cb.onNearMiss(c.pos, this.nearMissCombo, pts);
      }
    }
  }
}



