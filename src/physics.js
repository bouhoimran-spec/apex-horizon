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
      this.lateralSpeed = -side * Math.min(1.6, 0.45 + impactFactor * 1.1);
      this.forwardSpeed *= 1.0 - Math.min(0.12, clampedDt * 1.2 + impactFactor * 0.06);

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
    this.nearestApproachSpeed = 0;
    this.proximityDanger = 0; // 0..1 ramps up as interceptors close within 38m
    this.maxUnits = 4;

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
        const heatMult = 1.0 + (this.wantedLevel - 1) * 0.08;
        const maxCopSpd = this.wantedLevel >= 4 ? 128 : 118;
        let desiredSpeed = Math.max(44, playerSpd + (7 + this.wantedLevel * 3.4));

        if (distAlong > 18) {
          // Aggressive catch-up surge escalating sharply across 1★-5★ heat levels
          desiredSpeed = Math.min(maxCopSpd, Math.max(66, playerSpd + (26 + this.wantedLevel * 4.2)));
        } else if (distAlong > 0) {
          // Pull right alongside & push into coordinated pincer/box-in formation
          desiredSpeed = Math.min(maxCopSpd - 4, Math.max(46, playerSpd + (8 + this.wantedLevel * 2.2)));
        } else if (distAlong > -18) {
          // Front rolling blocker pacing ahead & weaving aggressively at Heat 2★+
          desiredSpeed = Math.max(24, playerSpd - (this.wantedLevel >= 3 ? 2.5 : 4.5));
        } else {
          // Well ahead: slow down to set rolling roadblock trap
          desiredSpeed = Math.max(28, playerSpd - 14);
        }

        const accelRate = (desiredSpeed > unit.speed ? 4.0 : 4.8) * heatMult;
        unit.speed += (desiredSpeed - unit.speed) * Math.min(1, clampedDt * accelRate);

        // Escalating Tactical Steering: 1★ tailing -> 2★ rolling weave -> 3★+ pincer flank -> 4★-5★ coordinated box-in PIT!
        if (distAlong < -4 && distAlong > -68) {
          const weaveFreq = 2.4 + this.wantedLevel * 0.35;
          const weaveAmp = this.wantedLevel >= 3 ? 2.6 : 1.9;
          const weave = Math.sin(this.aiClock * weaveFreq + i * 2.1) * weaveAmp;
          unit.targetLateral = THREE.MathUtils.clamp(playerLat + weave, -9.0, 9.0);
        } else if (Math.abs(distAlong) <= 12) {
          // Coordinated left/right box-in & PIT maneuver pressure tighter at high heat
          const boxOffset = this.wantedLevel >= 4 ? 1.55 : 1.95;
          unit.targetLateral = THREE.MathUtils.clamp(playerLat + unit.flankSide * boxOffset, -9.2, 9.2);
        } else {
          // Closing from behind: flank both left & right lanes
          unit.targetLateral = THREE.MathUtils.clamp(playerLat + unit.flankSide * (this.wantedLevel >= 3 ? 2.3 : 3.0), -9.0, 9.0);
        }
      }

      // Advance along unified spline
      unit.u = (((unit.u + (unit.speed * clampedDt) / totalLen) % 1) + 1) % 1;
      const latDelta = unit.targetLateral - unit.lateral;
      const latStep = latDelta * Math.min(1, clampedDt * (3.4 + this.wantedLevel * 0.25));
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

      if (dist < 13.5) closeCopCount++;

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

    // Assign 4 high-intensity dynamic PointLights to nearest interceptors (casts vivid red/blue strobes across wet asphalt & nearby skyscrapers!)
    lightCandidates.sort((a, b) => a.dist - b.dist);
    for (let k = 0; k < this.sirenLightPool.length; k++) {
      const pl = this.sirenLightPool[k];
      const cand = lightCandidates[k];
      if (enableExtraLights && cand && cand.dist < 135) {
        pl.position.set(cand.pos.x, cand.pos.y + 2.6, cand.pos.z);
        pl.color.setHex(cand.hex);
        pl.intensity = (k < 2 ? 84 : 62) * cand.strength;
      } else {
        pl.intensity = 0;
      }
    }

    this.nearestDist = nearestDist;
    this.nearestApproachSpeed = nearestApproach;
    this.proximityDanger = THREE.MathUtils.clamp(1.0 - (nearestDist - 8.0) / 34.0, 0, 1);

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

      // Base racing speed (~255-335 km/h on straights, braking smoothly to ~205 km/h in sweepers)
      let targetSpeed = (94.0 - cornerFactor * 30.0) * r.skill;

      // Smart persistent pack rubber-banding so all 5 rivals stay active and competitive around the player
      const gapM = (playerProgress - r.progress) * totalLen;
      if (!this.finished) {
        if (gapM > 40) {
          targetSpeed = Math.min(112, targetSpeed + Math.min(24, (gapM - 40) * 0.19));
        } else if (gapM < -75) {
          targetSpeed = Math.max(52, targetSpeed - Math.min(18, (-gapM - 75) * 0.13));
        }
      }

      // Rival N2O burst on long open straights when chasing
      r.nitroActive = !this.finished && cornerFactor < 0.08 && gapM > 28 && r.speed > 55 && Math.sin(this.aiClock * 0.9 + r.phaseSeed) > 0.35;
      if (r.nitroActive) targetSpeed += 10.5;

      const accel = targetSpeed > r.speed ? 22.0 : 32.0;
      r.braking = targetSpeed < r.speed - 4.5;
      r.speed += Math.sign(targetSpeed - r.speed) * Math.min(Math.abs(targetSpeed - r.speed), accel * clampedDt);
      r.speed = Math.max(12, Math.min(112, r.speed));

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
// Sleek flat glowing ground ring (height <= 0.35m, opacity <= 0.25) + minimal floating pin
// + realistic waiting passenger on sidewalk curb + ~1.5s hinged-door boarding & ~0.95s exit sequences
// + 30-45s distance-scaled mission countdown + live ticking fare meter + On-Time & Smooth-Drive tip bonuses!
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
    this.estFare = 280;
    this.liveMeter = 0;
    this.distanceM = 0;
    this.targetLandmark = TAXI_LANDMARKS[0];
    this.targetPos = new THREE.Vector3();
    this.curbPos = new THREE.Vector3();
    this.targetU = 0.04;
    this.targetLat = 5.8;
    this.tripBonus = 0;
    this.scrapeCount = 0;
    this.scrapeDebounce = 0;
    this.slowHintCooldown = 0;
    this.clock = 0;

    // Boarding / exit choreography state
    this.doorOpen = 0; // 0..1 synced to player supercar hinged door
    this.seqTimer = 0;
    this.seqDuration = 1.52;
    this.seqDoorSoundFired = false;
    this.pendingPayout = null;

    // Scratch vectors (zero per-frame GC allocations)
    this._up = new THREE.Vector3(0, 1, 0);
    this._doorPos = new THREE.Vector3();
    this._seatPos = new THREE.Vector3();
    this._exitCurbPos = new THREE.Vector3();
    this._carRight = new THREE.Vector3();
    this._carFwd = new THREE.Vector3();
    this._paxTmp = new THREE.Vector3();
    this._prevPlayerPos = new THREE.Vector3();
    this._hasPrevPos = false;

    this._buildVisuals();
  }

  _buildVisuals() {
    this.group = new THREE.Group();
    this.group.visible = false;
    this.scene.add(this.group);

    // 1. Sleek Flat Glowing Ground Ring + Soft Low Vertical-Fade Rim Halo (height 0.32m <= 0.35m, opacity 0.22 <= 0.25)
    this.ringGroup = new THREE.Group();
    this.markerColor = new THREE.Color(0x28ff86);

    // Crisp outer glowing flat ground ring on road
    this.ringMat = new THREE.MeshBasicMaterial({
      color: this.markerColor.clone(),
      transparent: true,
      opacity: 0.80,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(3.48, 3.72, 48), this.ringMat);
    outerRing.rotation.x = -Math.PI * 0.5;
    outerRing.position.y = 0.06;
    this.ringGroup.add(outerRing);

    // Delicate inner accent hairline ring
    this.innerRingMat = new THREE.MeshBasicMaterial({
      color: this.markerColor.clone(),
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const innerRing = new THREE.Mesh(new THREE.RingGeometry(2.82, 2.91, 48), this.innerRingMat);
    innerRing.rotation.x = -Math.PI * 0.5;
    innerRing.position.y = 0.055;
    this.ringGroup.add(innerRing);

    // Ultra-subtle low fading rim halo (height = 0.30m, top at y = 0.33m <= 0.35m, max opacity = 0.22 <= 0.25)
    this.haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: this.markerColor.clone() },
        uMaxOpacity: { value: 0.22 },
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
          float fade = pow(clamp(1.0 - vH, 0.0, 1.0), 2.2);
          gl_FragColor = vec4(uColor, fade * uMaxOpacity);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloGeo = new THREE.CylinderGeometry(3.61, 3.60, 0.30, 48, 1, true);
    const halo = new THREE.Mesh(haloGeo, this.haloMat);
    halo.position.y = 0.18;
    this.ringGroup.add(halo);

    // 2. Tiny Minimal Floating Pin Arrow cleanly above ring (never blocks road or scenery)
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
    const pinTip = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.48, 16), this.pinMat);
    pinTip.rotation.x = Math.PI;
    pinTip.position.y = 0.0;
    this.pinGroup.add(pinTip);

    const pinCap = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.036, 10, 22), this.pinMat);
    pinCap.position.y = 0.42;
    this.pinGroup.add(pinCap);

    this.pinGroup.position.y = 1.65;
    this.ringGroup.add(this.pinGroup);

    this.group.add(this.ringGroup);

    // 3. Well-Proportioned Waiting VIP Passenger (smooth sculpted limbs, coat, waving arm, transparent-ready for smooth seat fade)
    this._buildPassenger();
  }

  _buildPassenger() {
    this.passenger = new THREE.Group();
    this.paxMaterials = [];

    const makePaxMat = (color, roughness = 0.55, metalness = 0.08, emissive = 0x000000, emissiveIntensity = 0) => {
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

    const suitMat = makePaxMat(0x1f2838, 0.52, 0.12);
    const trouserMat = makePaxMat(0x161b26, 0.60, 0.08);
    const shirtMat = makePaxMat(0xeef2f8, 0.42, 0.04, 0x222830, 0.18);
    const skinMat = makePaxMat(0xdca988, 0.58, 0.04);
    const hairMat = makePaxMat(0x1a1514, 0.65, 0.10);
    const shoeMat = makePaxMat(0x121216, 0.36, 0.22);
    const badgeMat = makePaxMat(0xffd268, 0.25, 0.78, 0xffaa28, 0.55);

    // Subtle ground contact shadow under shoes
    const shadMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.paxMaterials.push(shadMat);
    const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.36, 18), shadMat);
    shadowDisc.rotation.x = -Math.PI * 0.5;
    shadowDisc.position.y = 0.025;
    this.passenger.add(shadowDisc);

    // Legs (articulated hip pivots for natural walking stride)
    const legGeo = new THREE.CapsuleGeometry(0.068, 0.64, 6, 10);
    const shoeGeo = new THREE.SphereGeometry(0.075, 10, 8);
    shoeGeo.scale(0.88, 0.52, 1.55);

    this.paxLeftLeg = new THREE.Group();
    this.paxLeftLeg.position.set(-0.105, 0.84, 0);
    const lLeg = new THREE.Mesh(legGeo, trouserMat);
    lLeg.position.y = -0.38;
    const lShoe = new THREE.Mesh(shoeGeo, shoeMat);
    lShoe.position.set(0, -0.79, 0.04);
    this.paxLeftLeg.add(lLeg, lShoe);
    this.passenger.add(this.paxLeftLeg);

    this.paxRightLeg = new THREE.Group();
    this.paxRightLeg.position.set(0.105, 0.84, 0);
    const rLeg = new THREE.Mesh(legGeo, trouserMat);
    rLeg.position.y = -0.38;
    const rShoe = new THREE.Mesh(shoeGeo, shoeMat);
    rShoe.position.set(0, -0.79, 0.04);
    this.paxRightLeg.add(rLeg, rShoe);
    this.passenger.add(this.paxRightLeg);

    // Upper body pivot (bends smoothly forward when stepping into low supercar cockpit!)
    this.paxUpper = new THREE.Group();
    this.paxUpper.position.set(0, 0.86, 0);
    this.passenger.add(this.paxUpper);

    // Tapered tailored coat torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.155, 0.56, 14), suitMat);
    torso.scale.set(1.0, 1.0, 0.66);
    torso.position.y = 0.28;
    this.paxUpper.add(torso);

    // Crisp white shirt collar V-front + subtle gold lapel pin
    const shirt = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.045, 0.22, 10), shirtMat);
    shirt.position.set(0, 0.44, 0.095);
    this.paxUpper.add(shirt);

    const lapelPin = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), badgeMat);
    lapelPin.position.set(0.08, 0.43, 0.125);
    this.paxUpper.add(lapelPin);

    // Rounded shoulders
    const shoulderGeo = new THREE.SphereGeometry(0.078, 10, 8);
    const lSh = new THREE.Mesh(shoulderGeo, suitMat);
    lSh.position.set(-0.21, 0.51, 0);
    const rSh = new THREE.Mesh(shoulderGeo, suitMat);
    rSh.position.set(0.21, 0.51, 0);
    this.paxUpper.add(lSh, rSh);

    // Neck + Head + Sculpted Hair
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.09, 10), skinMat);
    neck.position.y = 0.60;
    this.paxUpper.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.112, 14, 12), skinMat);
    head.scale.set(0.92, 1.06, 0.96);
    head.position.y = 0.74;
    this.paxUpper.add(head);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.116, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hair.scale.set(0.95, 1.04, 1.0);
    hair.position.set(0, 0.755, -0.012);
    this.paxUpper.add(hair);

    // Articulated Left Arm (relaxed / walking swing)
    const armGeo = new THREE.CapsuleGeometry(0.048, 0.46, 6, 8);
    const handGeo = new THREE.SphereGeometry(0.046, 8, 8);

    this.paxLeftArm = new THREE.Group();
    this.paxLeftArm.position.set(-0.23, 0.50, 0);
    const lArm = new THREE.Mesh(armGeo, suitMat);
    lArm.position.y = -0.25;
    const lHand = new THREE.Mesh(handGeo, skinMat);
    lHand.position.y = -0.52;
    this.paxLeftArm.add(lArm, lHand);
    this.paxUpper.add(this.paxLeftArm);

    // Articulated Right Arm (waves smoothly to hail the supercar taxi!)
    this.paxRightArm = new THREE.Group();
    this.paxRightArm.position.set(0.23, 0.50, 0);
    const rArm = new THREE.Mesh(armGeo, suitMat);
    rArm.position.y = -0.25;
    const rHand = new THREE.Mesh(handGeo, skinMat);
    rHand.position.y = -0.52;
    this.paxRightArm.add(rArm, rHand);
    this.paxUpper.add(this.paxRightArm);

    this.group.add(this.passenger);
  }

  _setPassengerOpacity(alpha) {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    this.passenger.visible = a > 0.01;
    for (let i = 0; i < this.paxMaterials.length; i++) {
      const m = this.paxMaterials[i];
      // Contact shadow stays capped at 0.42
      m.opacity = i === 0 ? a * 0.42 : a;
    }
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

    // Place sidewalk curb anchor beside the ring on top of the beveled concrete curb
    const sideSign = lat >= 0 ? 1 : -1;
    const curbLat = sideSign * (this.track.halfWidth + 0.34);
    this.curbPos.copy(this.track.getTrackPoint(s, curbLat));
    this.curbPos.y += 0.07;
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
    this._hasPrevPos = false;
    this._spawnPickup(playerU);
  }

  _spawnPickup(playerU) {
    this.phase = 'pickup';
    this.timer = 34.0;
    this.timerMax = 34.0;
    this.liveMeter = 0;
    this.tripBonus = 0;
    this.scrapeCount = 0;
    this.doorOpen = 0;

    // Place pickup ~140-175m ahead along the right curb so passenger boards cleanly on the passenger door (+X) side!
    const aheadU = (playerU + 0.054) % 1;
    this.targetU = aheadU;
    this.targetLat = 5.8;
    this.targetLandmark = this._nearestLandmark(aheadU);

    this._applyMarkerColor(0x28ff86);
    this._placeMarkerOnRoad(this.targetU, this.targetLat);

    // Stand waiting passenger cleanly on the sidewalk curb beside the pickup ring, facing the road
    this.passenger.position.copy(this.curbPos);
    this.passenger.lookAt(this.targetPos.x, this.curbPos.y, this.targetPos.z);
    this.paxUpper.rotation.set(0, 0, 0);
    this.paxUpper.position.y = 0.86;
    this.paxLeftLeg.rotation.x = 0;
    this.paxRightLeg.rotation.x = 0;
    this.paxLeftArm.rotation.set(0, 0, 0.08);
    this._setPassengerOpacity(1.0);
    this.ringGroup.visible = true;
  }

  _beginBoarding(player) {
    this.phase = 'boarding';
    this.seqTimer = 0;
    this.seqDuration = 1.52;
    this.seqDoorSoundFired = false;
    this.doorOpen = 0;
    this.ringGroup.visible = false;

    // Compute world coordinates for passenger-side (+X) door entry & interior seat
    this._carRight.set(1, 0, 0).applyQuaternion(player.worldQuat);
    this._carFwd.set(0, 0, -1).applyQuaternion(player.worldQuat);
    this._doorPos.copy(player.pos).addScaledVector(this._carRight, 1.48).addScaledVector(this._carFwd, -0.05);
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

    // Pick next named landmark 0.16..0.42 ahead around the coastal loop
    let chosen = TAXI_LANDMARKS[0];
    let bestDu = 99;
    for (const lm of TAXI_LANDMARKS) {
      const du = ((lm.u - playerU) % 1 + 1) % 1;
      if (du >= 0.16 && du < bestDu) {
        bestDu = du;
        chosen = lm;
      }
    }
    if (bestDu > 1) bestDu = 0.24;

    const tripDistM = Math.round(bestDu * this.track.totalLength);
    // Fixed realistic countdown: 30s-45s scaled cleanly by route distance
    this.timerMax = Math.round(THREE.MathUtils.clamp(28 + (tripDistM - 420) * 0.022, 30, 45));
    this.timer = this.timerMax;
    this.estFare = Math.round(60 + tripDistM * 0.34);
    this.liveMeter = 60.0; // Base flag-drop fare

    this.targetLandmark = chosen;
    this.targetU = chosen.u;
    this.targetLat = chosen.lat;

    this._applyMarkerColor(0xffcf46);
    this._placeMarkerOnRoad(this.targetU, this.targetLat);
    this.ringGroup.visible = true;
    this._setPassengerOpacity(0);

    if (this.cb.onTripStart) {
      this.cb.onTripStart(this.targetLandmark.name, this.timerMax, this.estFare);
    }
  }

  _beginExiting(player) {
    this.phase = 'exiting';
    this.seqTimer = 0;
    this.seqDuration = 0.95;
    this.seqDoorSoundFired = false;
    this.doorOpen = 0;
    this.ringGroup.visible = false;

    // Calculate live meter + On-Time bonus + Smooth-Drive VIP tip!
    const meterFare = Math.round(this.liveMeter);
    const onTimeBonus = Math.round(this.timer * 7.5);
    const smoothTip = this.scrapeCount === 0
      ? Math.round(meterFare * 0.30)
      : (this.scrapeCount === 1 ? Math.round(meterFare * 0.12) : 0);
    const stuntBonus = Math.round(this.tripBonus);
    const usedCombo = this.combo;
    const totalEarned = Math.round((meterFare + onTimeBonus + smoothTip + stuntBonus) * usedCombo);

    this.pendingPayout = {
      destName: this.targetLandmark.name,
      meterFare,
      onTimeBonus,
      smoothTip,
      stuntBonus,
      usedCombo,
      totalEarned,
    };

    // Anchor exit positions on passenger side (+X) stepping cleanly out toward sidewalk
    this._carRight.set(1, 0, 0).applyQuaternion(player.worldQuat);
    this._carFwd.set(0, 0, -1).applyQuaternion(player.worldQuat);
    this._seatPos.copy(player.pos).addScaledVector(this._carRight, 0.36).addScaledVector(this._carFwd, 0.04);
    this._seatPos.y = player.pos.y + 0.12;
    this._doorPos.copy(player.pos).addScaledVector(this._carRight, 1.55).addScaledVector(this._carFwd, -0.05);
    this._doorPos.y = player.pos.y;
    this._exitCurbPos.copy(player.pos).addScaledVector(this._carRight, 3.15).addScaledVector(this._carFwd, 0.15);
    this._exitCurbPos.y = player.pos.y;

    this.passenger.position.copy(this._seatPos);
    this.passenger.lookAt(this._exitCurbPos.x, this._seatPos.y, this._exitCurbPos.z);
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

  update(dt, player) {
    if (!this.active) return;
    const clampedDt = Math.min(dt, 0.05);
    this.clock += clampedDt;
    if (this.scrapeDebounce > 0) this.scrapeDebounce = Math.max(0, this.scrapeDebounce - clampedDt);
    if (this.slowHintCooldown > 0) this.slowHintCooldown = Math.max(0, this.slowHintCooldown - clampedDt);

    // Subtle ground ring pulse + tiny floating pin bob
    if (this.ringGroup.visible) {
      const pulse = 1.0 + Math.sin(this.clock * 3.4) * 0.03;
      this.ringGroup.scale.set(pulse, 1.0, pulse);
      this.pinGroup.position.y = 1.65 + Math.sin(this.clock * 3.2) * 0.15;
      this.pinGroup.rotation.y = this.clock * 1.4;
    }

    // --- PHASE: BOARDING (~1.52s) ---
    if (this.phase === 'boarding') {
      this.seqTimer += clampedDt;
      const t = this.seqTimer;

      // Gently bring supercar to a poised standstill while passenger boards
      player.forwardSpeed *= Math.exp(-8.5 * clampedDt);
      player.lateralSpeed *= Math.exp(-10.0 * clampedDt);
      if (Math.abs(player.forwardSpeed) < 0.08) player.forwardSpeed = 0;

      // Refresh door/seat anchors in case car eased to final stop
      this._carRight.set(1, 0, 0).applyQuaternion(player.worldQuat);
      this._carFwd.set(0, 0, -1).applyQuaternion(player.worldQuat);
      this._doorPos.copy(player.pos).addScaledVector(this._carRight, 1.46).addScaledVector(this._carFwd, -0.05);
      this._doorPos.y = player.pos.y;
      this._seatPos.copy(player.pos).addScaledVector(this._carRight, 0.34).addScaledVector(this._carFwd, 0.04);
      this._seatPos.y = player.pos.y + 0.12;

      if (t < 0.56) {
        // 0.00 - 0.56s: Passenger walks briskly from sidewalk curb to passenger door
        const w = t / 0.56;
        const easeW = w * w * (3 - 2 * w);
        this.passenger.position.lerpVectors(this.curbPos, this._doorPos, easeW);
        this.passenger.lookAt(this._doorPos.x, this.passenger.position.y, this._doorPos.z);
        const stride = Math.sin(t * 17.0);
        this.paxLeftLeg.rotation.x = stride * 0.55;
        this.paxRightLeg.rotation.x = -stride * 0.55;
        this.paxLeftArm.rotation.set(-stride * 0.42, 0, 0.08);
        this.paxRightArm.rotation.set(stride * 0.42, 0, -0.08);
        this.paxUpper.rotation.x = 0.08;
        this.paxUpper.position.y = 0.86 + Math.abs(stride) * 0.03;
        this._setPassengerOpacity(1.0);
      } else if (t < 1.12) {
        // 0.56 - 1.12s: Passenger bends down, enters cockpit & fades cleanly into seat
        const e = (t - 0.56) / 0.56;
        const easeE = e * e * (3 - 2 * e);
        this.passenger.position.lerpVectors(this._doorPos, this._seatPos, easeE);
        this.passenger.lookAt(this._seatPos.x, this.passenger.position.y, this._seatPos.z);
        this.paxLeftLeg.rotation.x = -easeE * 0.55;
        this.paxRightLeg.rotation.x = -easeE * 0.35;
        this.paxUpper.rotation.x = 0.12 + easeE * 0.58;
        this.paxUpper.position.y = 0.86 - easeE * 0.26;
        this._setPassengerOpacity(1.0 - Math.pow(e, 1.35));
      } else {
        this._setPassengerOpacity(0);
      }

      // Hinged door choreography: open (0.30..0.64s) -> hold open (0.64..1.12s) -> swing shut (1.12..1.48s)
      if (t < 0.30) {
        this.doorOpen = 0;
      } else if (t < 0.64) {
        this.doorOpen = (t - 0.30) / 0.34;
      } else if (t < 1.12) {
        this.doorOpen = 1.0;
      } else if (t < 1.48) {
        this.doorOpen = 1.0 - (t - 1.12) / 0.36;
      } else {
        this.doorOpen = 0;
      }

      if (!this.seqDoorSoundFired && t >= 1.44) {
        this.seqDoorSoundFired = true;
        if (this.cb.onDoorThud) this.cb.onDoorThud(true);
      }

      if (t >= this.seqDuration) {
        this.doorOpen = 0;
        this._spawnDropoff(player.trackU);
      }
      return;
    }

    // --- PHASE: EXITING (~0.95s) ---
    if (this.phase === 'exiting') {
      this.seqTimer += clampedDt;
      const t = this.seqTimer;

      player.forwardSpeed *= Math.exp(-9.0 * clampedDt);
      player.lateralSpeed *= Math.exp(-10.0 * clampedDt);
      if (Math.abs(player.forwardSpeed) < 0.08) player.forwardSpeed = 0;

      // Door swings open (0..0.26s) -> holds (0.26..0.62s) -> closes (0.62..0.90s)
      if (t < 0.26) {
        this.doorOpen = t / 0.26;
      } else if (t < 0.62) {
        this.doorOpen = 1.0;
      } else if (t < 0.90) {
        this.doorOpen = 1.0 - (t - 0.62) / 0.28;
      } else {
        this.doorOpen = 0;
      }

      // Passenger emerges from seat, steps out toward curb & fades smoothly
      if (t >= 0.16 && t <= 0.84) {
        const u = (t - 0.16) / 0.68;
        this.passenger.position.lerpVectors(this._seatPos, this._exitCurbPos, u);
        this.passenger.lookAt(this._exitCurbPos.x, this.passenger.position.y, this._exitCurbPos.z);
        const stride = Math.sin(u * Math.PI * 3.5);
        this.paxLeftLeg.rotation.x = stride * 0.45;
        this.paxRightLeg.rotation.x = -stride * 0.45;
        this.paxUpper.rotation.x = Math.max(0, (1 - u * 2.2) * 0.48);
        this.paxUpper.position.y = 0.86 - Math.max(0, (1 - u * 2.2) * 0.22);
        const fadeIn = Math.min(1, u * 3.2);
        const fadeOut = Math.min(1, (1 - u) * 2.5);
        this._setPassengerOpacity(Math.min(fadeIn, fadeOut));
      } else {
        this._setPassengerOpacity(0);
      }

      if (!this.seqDoorSoundFired && t >= 0.86) {
        this.seqDoorSoundFired = true;
        if (this.cb.onDoorThud) this.cb.onDoorThud(false);
      }

      if (t >= this.seqDuration) {
        this.doorOpen = 0;
        const pay = this.pendingPayout;
        this.pendingPayout = null;
        if (pay) {
          this.cash += pay.totalEarned;
          this.completedTrips += 1;
          this.combo = Math.min(5, this.combo + 1);
          if (this.cb.onDropoff) {
            this.cb.onDropoff(
              pay.destName,
              pay.totalEarned,
              pay.onTimeBonus,
              pay.smoothTip,
              pay.usedCombo,
              this.cash
            );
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
      // Waiting passenger waves gracefully on the sidewalk curb facing the approaching supercar!
      this.passenger.lookAt(player.pos.x, this.curbPos.y, player.pos.z);
      const wave = Math.sin(this.clock * 6.2);
      this.paxRightArm.rotation.set(0, 0, -2.55 + wave * 0.34);
      this.paxLeftArm.rotation.set(0, 0, 0.08 + Math.sin(this.clock * 2.0) * 0.04);
      this.paxUpper.position.y = 0.86 + Math.sin(this.clock * 3.1) * 0.015;

      // Trigger ~1.5s boarding sequence when player slows/stops inside green pickup ring
      if (directDist < 10.2) {
        if (player.speedKmh < 52) {
          this._beginBoarding(player);
        } else if (this.slowHintCooldown <= 0) {
          this.slowHintCooldown = 1.6;
          if (this.cb.onSlowDownHint) this.cb.onSlowDownHint('SLOW DOWN TO PICK UP PASSENGER');
        }
      }
      return;
    }

    if (this.phase === 'dropoff') {
      // Live ticking taxi fare meter (distance driven + elapsed ride time)
      let movedM = 0;
      if (this._hasPrevPos) {
        movedM = this._prevPlayerPos.distanceTo(player.pos);
        if (movedM > 15) movedM = 0; // ignore teleports
      }
      this._prevPlayerPos.copy(player.pos);
      this._hasPrevPos = true;

      this.liveMeter += movedM * 0.32 + clampedDt * 1.35;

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

      // Trigger ~0.95s exit sequence when player slows/stops gently inside golden drop-off ring
      if (directDist < 10.5) {
        if (player.speedKmh < 62) {
          this._beginExiting(player);
        } else if (this.slowHintCooldown <= 0) {
          this.slowHintCooldown = 1.6;
          if (this.cb.onSlowDownHint) this.cb.onSlowDownHint('SLOW DOWN TO DROP OFF PASSENGER');
        }
      }
    }
  }
}


