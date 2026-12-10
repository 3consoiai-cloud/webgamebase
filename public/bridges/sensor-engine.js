/**
 * ACSensorEngine — Cross-Platform Phone Sensor & Voice Controller Engine
 * - Gyro Steering (landscape-aware axis detection, EMA smoothing, deadzone + hysteresis, 1-tap Calibrate)
 * - Wii-style Shake / Swing-to-Skill (linear acceleration + gravity high-pass fallback + cooldown)
 * - Local-only Scream-to-Jump Voice Trigger (Web Audio AnalyserNode RMS, 3 sensitivity presets, 0 audio sent to server)
 * - iOS Safari 13+ permission handling + deterministic test hook window.__GAME_SENSOR_ENGINE__
 */
(function (global) {
  "use strict";

  const VOICE_THRESHOLDS = {
    low: 0.10,   // Quiet room / Nhạy
    med: 0.18,   // Normal / Vừa
    high: 0.28,  // Loud cafe / Quán ồn
  };

  let motionPermissionGranted = false;

  async function requestMotionPermissions() {
    if (motionPermissionGranted) return { ok: true };
    try {
      if (
        typeof global.DeviceOrientationEvent !== "undefined" &&
        typeof global.DeviceOrientationEvent.requestPermission === "function"
      ) {
        const res = await global.DeviceOrientationEvent.requestPermission();
        if (res !== "granted") return { ok: false, reason: "denied" };
      }
      if (
        typeof global.DeviceMotionEvent !== "undefined" &&
        typeof global.DeviceMotionEvent.requestPermission === "function"
      ) {
        const res = await global.DeviceMotionEvent.requestPermission();
        if (res !== "granted") return { ok: false, reason: "denied" };
      }
      motionPermissionGranted = true;
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err && err.name ? err.name : "error" };
    }
  }

  function normalizeScreenAngle(raw) {
    const n = ((Math.round(Number(raw) || 0) % 360) + 360) % 360;
    if (n >= 45 && n < 135) return 90;
    if (n >= 135 && n < 225) return 180;
    if (n >= 225 && n < 315) return 270;
    return 0;
  }

  function getScreenAngle() {
    try {
      if (global.screen && global.screen.orientation && typeof global.screen.orientation.angle === "number") {
        return normalizeScreenAngle(global.screen.orientation.angle);
      }
    } catch {}
    try {
      if (global.top && global.top.screen && global.top.screen.orientation && typeof global.top.screen.orientation.angle === "number") {
        return normalizeScreenAngle(global.top.screen.orientation.angle);
      }
    } catch {}
    if (typeof global.orientation === "number") return normalizeScreenAngle(global.orientation);
    return global.innerWidth >= global.innerHeight ? 90 : 0;
  }

  function clampUnit(v) {
    return v < -1 ? -1 : v > 1 ? 1 : v;
  }

  /**
   * Gravity-vector projection onto the active screen's left-right axis.
   * Uses W3C Z-X'-Y'' Tait-Bryan Earth-UP components in device frame:
   *   u_x = -cos(beta)*sin(gamma), u_y = sin(beta), u_z = cos(beta)*cos(gamma)
   * Eliminates the ±180° beta jump & steering inversion when holding a landscape
   * phone past vertical (pitch > 90°) and eliminates portrait upright gimbal blowup.
   */
  function extractTiltDeg(evt, angleOverride) {
    const angle = typeof angleOverride === "number" ? normalizeScreenAngle(angleOverride) : getScreenAngle();
    const beta = Number(evt && evt.beta) || 0;
    const gamma = Number(evt && evt.gamma) || 0;
    const DEG2RAD = Math.PI / 180;
    const RAD2DEG = 180 / Math.PI;
    const bRad = beta * DEG2RAD;
    const gRad = gamma * DEG2RAD;
    if (angle === 90) {
      return Math.asin(clampUnit(Math.sin(bRad))) * RAD2DEG;
    }
    if (angle === 270) {
      return -Math.asin(clampUnit(Math.sin(bRad))) * RAD2DEG;
    }
    const portraitRoll = Math.asin(clampUnit(Math.cos(bRad) * Math.sin(gRad))) * RAD2DEG;
    if (angle === 180) return -portraitRoll;
    return portraitRoll;
  }

  function createController(opts = {}) {
    const deadzone = Math.max(3, Number(opts.deadzoneDeg) || 8);
    const hysteresis = Math.max(1, Number(opts.hysteresisDeg) || 2);
    const maxAngle = Math.max(15, Number(opts.maxAngleDeg) || 32);
    const emaAlpha = Number(opts.emaAlpha) || 0.35;
    const shakeThreshold = Math.max(8, Number(opts.shakeThreshold) || 16);
    const shakeCooldownMs = Math.max(250, Number(opts.shakeCooldownMs) || 750);
    const voiceCooldownMs = Math.max(200, Number(opts.voiceCooldownMs) || 450);

    const state = {
      gyroActive: false,
      shakeActive: false,
      voiceActive: false,
      zeroOffset: 0,
      rawTilt: 0,
      smoothTilt: 0,
      steerDir: 0, // -1 (left) | 0 | 1 (right)
      lastScreenAngle: getScreenAngle(),
      needsEmaReset: false,
      lastShakeAt: 0,
      lastVoiceAt: 0,
      voiceLevel: "med",
      lastRms: 0,
      // High-pass gravity estimator for devices without linear acceleration
      gx: 0,
      gy: 0,
      gz: 0,
      gInit: false,
    };

    let orientationHandler = null;
    let screenAngleHandler = null;
    let motionHandler = null;
    let voiceStream = null;
    let voiceCtx = null;
    let voiceAnalyser = null;
    let voiceData = null;
    let voiceRaf = null;

    function processTiltSample(rawDeg, bypassEma = false) {
      if (!state.gyroActive) return;
      state.rawTilt = Number(rawDeg) || 0;
      if (bypassEma) {
        state.smoothTilt = state.rawTilt;
      } else {
        state.smoothTilt = state.smoothTilt + emaAlpha * (state.rawTilt - state.smoothTilt);
      }
      const adj = state.smoothTilt - state.zeroOffset;
      const norm = Math.max(-1, Math.min(1, adj / maxAngle));

      let nextDir = state.steerDir;
      if (state.steerDir === 0) {
        if (adj <= -deadzone) nextDir = -1;
        else if (adj >= deadzone) nextDir = 1;
      } else if (state.steerDir === -1) {
        if (adj >= deadzone) nextDir = 1;
        else if (adj > -(deadzone - hysteresis)) nextDir = 0;
      } else if (state.steerDir === 1) {
        if (adj <= -deadzone) nextDir = -1;
        else if (adj < (deadzone - hysteresis)) nextDir = 0;
      }

      const changed = nextDir !== state.steerDir;
      state.steerDir = nextDir;
      if (typeof opts.onSteer === "function") {
        opts.onSteer({ dir: nextDir, changed, angleDeg: adj, norm });
      }
    }

    function processShakeMagnitude(mag) {
      if (!state.shakeActive) return;
      const now = Date.now();
      if (mag >= shakeThreshold && now - state.lastShakeAt >= shakeCooldownMs) {
        state.lastShakeAt = now;
        if (typeof opts.onShake === "function") {
          opts.onShake({ mag });
        }
      }
    }

    function processVoiceRms(rms) {
      if (!state.voiceActive) return;
      state.lastRms = rms;
      const threshold = VOICE_THRESHOLDS[state.voiceLevel] || VOICE_THRESHOLDS.med;
      if (typeof opts.onVoiceLevel === "function") {
        opts.onVoiceLevel({ rms, threshold, level: state.voiceLevel });
      }
      const now = Date.now();
      if (rms >= threshold && now - state.lastVoiceAt >= voiceCooldownMs) {
        state.lastVoiceAt = now;
        if (typeof opts.onVoiceTrigger === "function") {
          opts.onVoiceTrigger({ rms, threshold });
        }
      }
    }

    function handleScreenAngleChange(nextAngle) {
      const angle = typeof nextAngle === "number" ? normalizeScreenAngle(nextAngle) : getScreenAngle();
      if (angle === state.lastScreenAngle) return false;
      state.lastScreenAngle = angle;
      if (!state.gyroActive) return true;
      const prevDir = state.steerDir;
      state.zeroOffset = 0;
      state.rawTilt = 0;
      state.smoothTilt = 0;
      state.needsEmaReset = true;
      state.steerDir = 0;
      if (typeof opts.onSteer === "function") {
        opts.onSteer({ dir: 0, changed: prevDir !== 0, angleDeg: 0, norm: 0 });
      }
      return true;
    }

    async function startGyro() {
      const perm = await requestMotionPermissions();
      if (!perm.ok) return perm;
      if (state.gyroActive) return { ok: true };
      state.gyroActive = true;
      state.lastScreenAngle = getScreenAngle();
      state.smoothTilt = state.rawTilt;
      state.zeroOffset = state.rawTilt;
      state.needsEmaReset = false;
      state.steerDir = 0;
      orientationHandler = (e) => {
        if (e.beta === null && e.gamma === null) return;
        const curAngle = getScreenAngle();
        if (curAngle !== state.lastScreenAngle) {
          handleScreenAngleChange(curAngle);
        }
        const bypass = state.needsEmaReset;
        state.needsEmaReset = false;
        processTiltSample(extractTiltDeg(e, curAngle), bypass);
      };
      screenAngleHandler = () => {
        handleScreenAngleChange(getScreenAngle());
      };
      global.addEventListener("deviceorientation", orientationHandler);
      global.addEventListener("orientationchange", screenAngleHandler);
      try {
        if (global.screen && global.screen.orientation && typeof global.screen.orientation.addEventListener === "function") {
          global.screen.orientation.addEventListener("change", screenAngleHandler);
        }
      } catch {}
      return { ok: true };
    }

    function stopGyro() {
      if (orientationHandler) {
        global.removeEventListener("deviceorientation", orientationHandler);
        orientationHandler = null;
      }
      if (screenAngleHandler) {
        global.removeEventListener("orientationchange", screenAngleHandler);
        try {
          if (global.screen && global.screen.orientation && typeof global.screen.orientation.removeEventListener === "function") {
            global.screen.orientation.removeEventListener("change", screenAngleHandler);
          }
        } catch {}
        screenAngleHandler = null;
      }
      const prevDir = state.steerDir;
      state.gyroActive = false;
      state.needsEmaReset = false;
      state.steerDir = 0;
      if (typeof opts.onSteer === "function") {
        opts.onSteer({ dir: 0, changed: prevDir !== 0, angleDeg: 0, norm: 0 });
      }
    }

    function calibrateGyro() {
      state.zeroOffset = state.rawTilt;
      state.smoothTilt = state.rawTilt;
      const prevDir = state.steerDir;
      state.steerDir = 0;
      if (typeof opts.onSteer === "function") {
        opts.onSteer({ dir: 0, changed: prevDir !== 0, angleDeg: 0, norm: 0 });
      }
    }

    async function startShake() {
      const perm = await requestMotionPermissions();
      if (!perm.ok) return perm;
      if (state.shakeActive) return { ok: true };
      state.shakeActive = true;
      state.gInit = false;
      motionHandler = (e) => {
        let ax = 0, ay = 0, az = 0;
        const lin = e.acceleration;
        if (lin && (lin.x !== null || lin.y !== null || lin.z !== null)) {
          ax = Number(lin.x) || 0;
          ay = Number(lin.y) || 0;
          az = Number(lin.z) || 0;
        } else if (e.accelerationIncludingGravity) {
          const ag = e.accelerationIncludingGravity;
          const x = Number(ag.x) || 0;
          const y = Number(ag.y) || 0;
          const z = Number(ag.z) || 0;
          if (!state.gInit) {
            state.gx = x; state.gy = y; state.gz = z; state.gInit = true;
            return;
          }
          state.gx = 0.8 * state.gx + 0.2 * x;
          state.gy = 0.8 * state.gy + 0.2 * y;
          state.gz = 0.8 * state.gz + 0.2 * z;
          ax = x - state.gx;
          ay = y - state.gy;
          az = z - state.gz;
        }
        processShakeMagnitude(Math.hypot(ax, ay, az));
      };
      global.addEventListener("devicemotion", motionHandler);
      return { ok: true };
    }

    function stopShake() {
      if (motionHandler) {
        global.removeEventListener("devicemotion", motionHandler);
        motionHandler = null;
      }
      state.shakeActive = false;
    }

    async function startVoice(options = {}) {
      if (state.voiceActive) return { ok: true };
      if (options.mockMode) {
        state.voiceActive = true;
        return { ok: true, mock: true };
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        return { ok: false, reason: "unsupported" };
      }
      try {
        voiceStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
        const Ctx = global.AudioContext || global.webkitAudioContext;
        voiceCtx = new Ctx();
        if (voiceCtx.state === "suspended") await voiceCtx.resume().catch(() => {});
        const src = voiceCtx.createMediaStreamSource(voiceStream);
        voiceAnalyser = voiceCtx.createAnalyser();
        voiceAnalyser.fftSize = 512;
        voiceAnalyser.smoothingTimeConstant = 0.45;
        src.connect(voiceAnalyser);
        voiceData = new Uint8Array(voiceAnalyser.fftSize);
        state.voiceActive = true;

        const loop = () => {
          if (!state.voiceActive || !voiceAnalyser) return;
          voiceAnalyser.getByteTimeDomainData(voiceData);
          let sumSq = 0;
          for (let i = 0; i < voiceData.length; i++) {
            const v = (voiceData[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / voiceData.length);
          processVoiceRms(rms);
          voiceRaf = global.requestAnimationFrame(loop);
        };
        voiceRaf = global.requestAnimationFrame(loop);
        return { ok: true };
      } catch (err) {
        stopVoice();
        return { ok: false, reason: err && err.name ? err.name : "denied" };
      }
    }

    function stopVoice() {
      state.voiceActive = false;
      if (voiceRaf) {
        global.cancelAnimationFrame(voiceRaf);
        voiceRaf = null;
      }
      if (voiceStream) {
        try { voiceStream.getTracks().forEach((t) => t.stop()); } catch {}
        voiceStream = null;
      }
      if (voiceCtx) {
        try { voiceCtx.close(); } catch {}
        voiceCtx = null;
      }
      voiceAnalyser = null;
      voiceData = null;
      if (typeof opts.onVoiceLevel === "function") {
        opts.onVoiceLevel({ rms: 0, threshold: VOICE_THRESHOLDS[state.voiceLevel] || 0.18, level: state.voiceLevel });
      }
    }

    function setVoiceLevel(lvl) {
      if (VOICE_THRESHOLDS[lvl]) {
        state.voiceLevel = lvl;
        if (typeof opts.onVoiceLevel === "function") {
          opts.onVoiceLevel({ rms: state.lastRms, threshold: VOICE_THRESHOLDS[lvl], level: lvl });
        }
      }
    }

    function stopAll() {
      stopGyro();
      stopShake();
      stopVoice();
    }

    // Deterministic E2E test hook (allows injecting exact sensor values in headless Playwright)
    function injectTestSample(sample = {}) {
      if (typeof sample.screenAngle === "number") {
        handleScreenAngleChange(sample.screenAngle);
      }
      if (sample.deviceOrientation && typeof sample.deviceOrientation === "object") {
        const angle = typeof sample.deviceOrientation.angle === "number"
          ? normalizeScreenAngle(sample.deviceOrientation.angle)
          : state.lastScreenAngle;
        if (angle !== state.lastScreenAngle) {
          handleScreenAngleChange(angle);
        }
        const tilt = extractTiltDeg(sample.deviceOrientation, angle);
        state.needsEmaReset = false;
        processTiltSample(tilt, true);
      } else if (typeof sample.tiltDeg === "number") {
        state.needsEmaReset = false;
        processTiltSample(sample.tiltDeg, true);
      }
      if (typeof sample.shakeMag === "number") {
        processShakeMagnitude(sample.shakeMag);
      }
      if (typeof sample.voiceRms === "number") {
        if (!state.voiceActive && sample.autoEnableVoice) state.voiceActive = true;
        processVoiceRms(sample.voiceRms);
      }
    }

    global.addEventListener("pagehide", stopAll);
    if (global.document && typeof global.document.addEventListener === "function") {
      global.document.addEventListener("visibilitychange", () => {
        if (global.document.hidden) stopAll();
      });
    }

    const api = {
      startGyro,
      stopGyro,
      calibrateGyro,
      startShake,
      stopShake,
      startVoice,
      stopVoice,
      setVoiceLevel,
      stopAll,
      injectTestSample,
      getState: () => ({ ...state }),
    };

    global.__GAME_SENSOR_ENGINE__ = api;
    return api;
  }

  global.ACSensorEngine = {
    VOICE_THRESHOLDS,
    requestMotionPermissions,
    getScreenAngle,
    extractTiltDeg,
    createController,
  };
})(window);
