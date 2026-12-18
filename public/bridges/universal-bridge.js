/*
 * GameHub Universal Bridge (v1.0.0)
 *
 * Self-contained 1-line drop-in bridge for ANY external web game:
 *   <script src="https://<hub-origin>/bridges/universal-bridge.js"></script>
 *
 * Zero dependencies. Safely no-ops outside an iframe.
 * Inside a GameHub Screen iframe, automatically handshakes with the host,
 * tracks active phone controllers (skipping Screen index 0), and translates
 * incoming `universal_input` messages into:
 *   1. Real bubbling KeyboardEvent (`keydown`/`keyup`) & pointer events
 *   2. Standard virtual `navigator.getGamepads()` entries per player slot
 *   3. Optional JS listener API via `window.UniversalGameBridge`
 */
(function (global) {
  "use strict";

  if (global.UniversalGameBridge && global.UniversalGameBridge.__loaded) {
    return;
  }

  const VERSION = "1.0.0";
  const AXIS_PRESS_THRESHOLD = 0.32;
  const AXIS_RELEASE_THRESHOLD = 0.24;

  function parseHttpOrigin(raw) {
    if (!raw || typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {}
    return null;
  }

  function findBridgeScriptSrc() {
    try {
      const doc = global.document;
      if (!doc) return null;
      if (doc.currentScript && doc.currentScript.src) {
        return doc.currentScript.src;
      }
      const scripts = doc.getElementsByTagName("script");
      for (let i = scripts.length - 1; i >= 0; i--) {
        const src = scripts[i] && scripts[i].src;
        if (src && /universal-bridge\.js(?:[?#]|$)/i.test(src)) {
          return src;
        }
      }
    } catch {}
    return null;
  }

  function resolveHubOrigin() {
    try {
      const search = global.location && global.location.search ? global.location.search : "";
      if (search) {
        const params = new URLSearchParams(search);
        const queryOrigin = parseHttpOrigin(params.get("hubOrigin"));
        if (queryOrigin) return queryOrigin;
      }
    } catch {}

    const scriptOrigin = parseHttpOrigin(findBridgeScriptSrc());
    if (scriptOrigin) return scriptOrigin;

    try {
      const refOrigin = parseHttpOrigin(global.document && global.document.referrer);
      if (refOrigin) return refOrigin;
    } catch {}

    return "*";
  }

  function resolveInitialGameId() {
    try {
      const search = global.location && global.location.search ? global.location.search : "";
      if (search) {
        const params = new URLSearchParams(search);
        const id = params.get("gameId") || params.get("game");
        if (id) return String(id);
      }
    } catch {}
    return null;
  }

  // Default key mappings per player slot (0 = P1 .. 3 = P4)
  const GENERAL_PLAYER_KEYS = [
    {
      up: "KeyW",
      down: "KeyS",
      left: "KeyA",
      right: "KeyD",
      a: "Space",
      b: "ShiftLeft",
      x: "KeyE",
      y: "KeyQ",
      c: "Digit3",
      d: "Digit4",
      start: "Enter",
      select: "Tab",
      boost: "Space",
      brake: "KeyS",
    },
    {
      up: "ArrowUp",
      down: "ArrowDown",
      left: "ArrowLeft",
      right: "ArrowRight",
      a: "Enter",
      b: "ShiftRight",
      x: "Slash",
      y: "Period",
      c: "KeyN",
      d: "KeyM",
      start: "Backspace",
      select: "Backslash",
      boost: "Enter",
      brake: "ArrowDown",
    },
    {
      up: "KeyI",
      down: "KeyK",
      left: "KeyJ",
      right: "KeyL",
      a: "KeyU",
      b: "KeyO",
      x: "KeyY",
      y: "KeyH",
      c: "KeyP",
      d: "Semicolon",
      start: "Digit9",
      select: "Digit0",
      boost: "KeyU",
      brake: "KeyK",
    },
    {
      up: "Numpad8",
      down: "Numpad5",
      left: "Numpad4",
      right: "Numpad6",
      a: "Numpad0",
      b: "NumpadDecimal",
      x: "Numpad7",
      y: "Numpad9",
      c: "Numpad1",
      d: "Numpad2",
      start: "NumpadEnter",
      select: "NumpadAdd",
      boost: "Numpad0",
      brake: "Numpad5",
    },
  ];

  const PRESET_PLAYER_OVERRIDES = {
    quiz: [
      { a: "Digit1", b: "Digit2", c: "Digit3", d: "Digit4", start: "Enter" },
      { a: "Digit5", b: "Digit6", c: "Digit7", d: "Digit8", start: "Enter" },
      { a: "KeyQ", b: "KeyW", c: "KeyE", d: "KeyR", start: "Enter" },
      { a: "KeyU", b: "KeyI", c: "KeyO", d: "KeyP", start: "Enter" },
    ],
    racing: [
      { left: "KeyA", right: "KeyD", up: "KeyW", down: "KeyS", a: "KeyW", brake: "KeyS", boost: "Space", b: "KeyS", start: "Enter" },
      { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", a: "ArrowUp", brake: "ArrowDown", boost: "Enter", b: "ArrowDown", start: "NumpadEnter" },
    ],
  };

  function getDefaultPlayerMap(preset, slot) {
    const idx = Math.max(0, Math.min(GENERAL_PLAYER_KEYS.length - 1, Number(slot) || 0));
    const base = Object.assign({}, GENERAL_PLAYER_KEYS[idx]);
    const presetOverrides = PRESET_PLAYER_OVERRIDES[preset];
    if (presetOverrides && presetOverrides[idx]) {
      Object.assign(base, presetOverrides[idx]);
    }
    return base;
  }

  function normalizeConfig(raw) {
    const cfg = raw && typeof raw === "object" ? raw : {};
    const validPresets = { dpad: 1, arcade: 1, joystick: 1, racing: 1, quiz: 1, touchpad: 1 };
    const preset = validPresets[cfg.preset] ? cfg.preset : "dpad";
    const validBridge = { keyboard: 1, gamepad: 1, both: 1 };
    const bridgeMode = validBridge[cfg.bridgeMode] ? cfg.bridgeMode : "both";
    const orientation = cfg.orientation === "portrait" ? "portrait" : "landscape";
    const rawPlayers = Array.isArray(cfg.players) ? cfg.players : [];
    const players = [];
    const count = Math.max(4, rawPlayers.length);
    for (let i = 0; i < count; i++) {
      const merged = getDefaultPlayerMap(preset, i);
      if (rawPlayers[i] && typeof rawPlayers[i] === "object") {
        for (const k of Object.keys(rawPlayers[i])) {
          if (rawPlayers[i][k]) merged[k] = rawPlayers[i][k];
        }
      }
      players.push(merged);
    }
    return {
      preset,
      orientation,
      bridgeMode,
      buttons: Array.isArray(cfg.buttons) ? cfg.buttons.slice() : null,
      players,
    };
  }

  function cloneConfig(cfg) {
    return {
      preset: cfg.preset,
      orientation: cfg.orientation,
      bridgeMode: cfg.bridgeMode,
      buttons: cfg.buttons ? cfg.buttons.map((b) => Object.assign({}, b)) : null,
      players: cfg.players.map((p) => Object.assign({}, p)),
    };
  }

  // Comprehensive KeyboardEvent spec table
  const SPECIAL_KEYS_BY_CODE = {
    Space: { key: " ", code: "Space", keyCode: 32, location: 0 },
    Enter: { key: "Enter", code: "Enter", keyCode: 13, location: 0 },
    NumpadEnter: { key: "Enter", code: "NumpadEnter", keyCode: 13, location: 3 },
    Escape: { key: "Escape", code: "Escape", keyCode: 27, location: 0 },
    Tab: { key: "Tab", code: "Tab", keyCode: 9, location: 0 },
    Backspace: { key: "Backspace", code: "Backspace", keyCode: 8, location: 0 },
    ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37, location: 0 },
    ArrowUp: { key: "ArrowUp", code: "ArrowUp", keyCode: 38, location: 0 },
    ArrowRight: { key: "ArrowRight", code: "ArrowRight", keyCode: 39, location: 0 },
    ArrowDown: { key: "ArrowDown", code: "ArrowDown", keyCode: 40, location: 0 },
    ShiftLeft: { key: "Shift", code: "ShiftLeft", keyCode: 16, location: 1 },
    ShiftRight: { key: "Shift", code: "ShiftRight", keyCode: 16, location: 2 },
    ControlLeft: { key: "Control", code: "ControlLeft", keyCode: 17, location: 1 },
    ControlRight: { key: "Control", code: "ControlRight", keyCode: 17, location: 2 },
    AltLeft: { key: "Alt", code: "AltLeft", keyCode: 18, location: 1 },
    AltRight: { key: "Alt", code: "AltRight", keyCode: 18, location: 2 },
    MetaLeft: { key: "Meta", code: "MetaLeft", keyCode: 91, location: 1 },
    MetaRight: { key: "Meta", code: "MetaRight", keyCode: 92, location: 2 },
    Slash: { key: "/", code: "Slash", keyCode: 191, location: 0 },
    Period: { key: ".", code: "Period", keyCode: 190, location: 0 },
    Comma: { key: ",", code: "Comma", keyCode: 188, location: 0 },
    Semicolon: { key: ";", code: "Semicolon", keyCode: 186, location: 0 },
    Quote: { key: "'", code: "Quote", keyCode: 222, location: 0 },
    BracketLeft: { key: "[", code: "BracketLeft", keyCode: 219, location: 0 },
    BracketRight: { key: "]", code: "BracketRight", keyCode: 221, location: 0 },
    Backslash: { key: "\\", code: "Backslash", keyCode: 220, location: 0 },
    Minus: { key: "-", code: "Minus", keyCode: 189, location: 0 },
    Equal: { key: "=", code: "Equal", keyCode: 187, location: 0 },
    Backquote: { key: "`", code: "Backquote", keyCode: 192, location: 0 },
    NumpadDecimal: { key: ".", code: "NumpadDecimal", keyCode: 110, location: 3 },
    NumpadAdd: { key: "+", code: "NumpadAdd", keyCode: 107, location: 3 },
    NumpadSubtract: { key: "-", code: "NumpadSubtract", keyCode: 109, location: 3 },
    NumpadMultiply: { key: "*", code: "NumpadMultiply", keyCode: 106, location: 3 },
    NumpadDivide: { key: "/", code: "NumpadDivide", keyCode: 111, location: 3 },
    PageUp: { key: "PageUp", code: "PageUp", keyCode: 33, location: 0 },
    PageDown: { key: "PageDown", code: "PageDown", keyCode: 34, location: 0 },
    End: { key: "End", code: "End", keyCode: 35, location: 0 },
    Home: { key: "Home", code: "Home", keyCode: 36, location: 0 },
    Insert: { key: "Insert", code: "Insert", keyCode: 45, location: 0 },
    Delete: { key: "Delete", code: "Delete", keyCode: 46, location: 0 },
  };

  const KEY_TO_CODE_ALIAS = {
    " ": "Space",
    space: "Space",
    spacebar: "Space",
    enter: "Enter",
    return: "Enter",
    esc: "Escape",
    escape: "Escape",
    tab: "Tab",
    backspace: "Backspace",
    arrowleft: "ArrowLeft",
    left: "ArrowLeft",
    arrowup: "ArrowUp",
    up: "ArrowUp",
    arrowright: "ArrowRight",
    right: "ArrowRight",
    arrowdown: "ArrowDown",
    down: "ArrowDown",
    shift: "ShiftLeft",
    control: "ControlLeft",
    ctrl: "ControlLeft",
    alt: "AltLeft",
    meta: "MetaLeft",
    "/": "Slash",
    ".": "Period",
    ",": "Comma",
    ";": "Semicolon",
    "'": "Quote",
    "[": "BracketLeft",
    "]": "BracketRight",
    "\\": "Backslash",
    "-": "Minus",
    "=": "Equal",
    "`": "Backquote",
  };

  function resolveKeySpec(rawSpec) {
    if (!rawSpec) return null;
    let code = "";
    let key = "";
    let explicitKeyCode = 0;

    if (typeof rawSpec === "string") {
      const trimmed = rawSpec === " " ? " " : rawSpec.trim();
      if (!trimmed) return null;
      code = trimmed;
    } else if (typeof rawSpec === "object") {
      if (typeof rawSpec.code === "string" && rawSpec.code.trim()) code = rawSpec.code.trim();
      if (typeof rawSpec.key === "string" && rawSpec.key.length > 0) key = rawSpec.key;
      if (typeof rawSpec.keyCode === "number" && rawSpec.keyCode > 0) explicitKeyCode = rawSpec.keyCode;
      if (!code && key) code = key;
    }

    if (!code && !key) return null;

    // 1. Exact code match in special table
    if (SPECIAL_KEYS_BY_CODE[code]) {
      const entry = SPECIAL_KEYS_BY_CODE[code];
      return {
        key: key || entry.key,
        code: entry.code,
        keyCode: explicitKeyCode || entry.keyCode,
        which: explicitKeyCode || entry.keyCode,
        location: entry.location,
      };
    }

    // 2. KeyA..KeyZ
    const keyLetterMatch = /^Key([A-Z])$/.exec(code);
    if (keyLetterMatch) {
      const ch = keyLetterMatch[1];
      const kc = ch.charCodeAt(0);
      return {
        key: key || ch.toLowerCase(),
        code,
        keyCode: explicitKeyCode || kc,
        which: explicitKeyCode || kc,
        location: 0,
      };
    }

    // 3. Digit0..Digit9
    const digitMatch = /^Digit([0-9])$/.exec(code);
    if (digitMatch) {
      const d = digitMatch[1];
      const kc = 48 + Number(d);
      return {
        key: key || d,
        code,
        keyCode: explicitKeyCode || kc,
        which: explicitKeyCode || kc,
        location: 0,
      };
    }

    // 4. Numpad0..Numpad9
    const numpadMatch = /^Numpad([0-9])$/.exec(code);
    if (numpadMatch) {
      const d = numpadMatch[1];
      const kc = 96 + Number(d);
      return {
        key: key || d,
        code,
        keyCode: explicitKeyCode || kc,
        which: explicitKeyCode || kc,
        location: 3,
      };
    }

    // 5. Function keys F1..F12
    const fnMatch = /^F([1-9]|1[0-2])$/i.exec(code);
    if (fnMatch) {
      const n = Number(fnMatch[1]);
      const kc = 111 + n;
      const norm = "F" + n;
      return {
        key: key || norm,
        code: norm,
        keyCode: explicitKeyCode || kc,
        which: explicitKeyCode || kc,
        location: 0,
      };
    }

    // 6. Alias lookup (e.g. " ", "ArrowUp", "Enter", "shift", "/")
    const aliasKey = code === " " ? " " : code.toLowerCase();
    if (KEY_TO_CODE_ALIAS[aliasKey]) {
      const mappedCode = KEY_TO_CODE_ALIAS[aliasKey];
      const entry = SPECIAL_KEYS_BY_CODE[mappedCode];
      return {
        key: key || entry.key,
        code: entry.code,
        keyCode: explicitKeyCode || entry.keyCode,
        which: explicitKeyCode || entry.keyCode,
        location: entry.location,
      };
    }

    // 7. Single ASCII letter ("w", "W")
    if (/^[a-zA-Z]$/.test(code)) {
      const upper = code.toUpperCase();
      const kc = upper.charCodeAt(0);
      return {
        key: key || code.toLowerCase(),
        code: "Key" + upper,
        keyCode: explicitKeyCode || kc,
        which: explicitKeyCode || kc,
        location: 0,
      };
    }

    // 8. Single digit ("0".."9")
    if (/^[0-9]$/.test(code)) {
      const kc = 48 + Number(code);
      return {
        key: key || code,
        code: "Digit" + code,
        keyCode: explicitKeyCode || kc,
        which: explicitKeyCode || kc,
        location: 0,
      };
    }

    // 9. Generic fallback
    const fallbackKey = key || code;
    const fallbackKc = explicitKeyCode || (fallbackKey.length === 1 ? fallbackKey.toUpperCase().charCodeAt(0) : 0);
    return {
      key: fallbackKey,
      code,
      keyCode: fallbackKc,
      which: fallbackKc,
      location: 0,
    };
  }

  // Standard W3C Gamepad button index mapping
  const CONTROL_TO_GAMEPAD_BUTTON = {
    a: 0,
    b: 1,
    x: 2,
    c: 2,
    y: 3,
    d: 3,
    l1: 4,
    lb: 4,
    r1: 5,
    rb: 5,
    boost: 5,
    l2: 6,
    lt: 6,
    brake: 6,
    r2: 7,
    rt: 7,
    gas: 7,
    select: 8,
    back: 8,
    start: 9,
    l3: 10,
    r3: 11,
    up: 12,
    down: 13,
    left: 14,
    right: 15,
    home: 16,
  };

  const hubOrigin = resolveHubOrigin();
  const isEmbedded = Boolean(global.parent && global.parent !== global);

  // State container
  let config = normalizeConfig(null);
  let gameId = resolveInitialGameId();
  let paused = false;
  let devices = []; // index 0 = Screen; controller IDs >= 1
  const slotByDevice = new Map(); // deviceId -> 0-based playerSlot
  const deviceBySlot = new Map(); // playerSlot -> deviceId
  const heldByDevice = new Map(); // deviceId -> Map<code, { spec, controls: Set<string> }>
  const globalKeyHoldCount = new Map(); // code -> { count: number, spec }
  const axisDirStateByDevice = new Map(); // deviceId -> { left, right, up, down }
  const pointerStateByDevice = new Map(); // deviceId -> { x, y, buttons: Set<number> }
  const gamepadsBySlot = new Map(); // slot -> internal virtual gamepad state
  const inputListeners = new Set();

  // Safely no-op outside an iframe
  if (!isEmbedded) {
    global.UniversalGameBridge = {
      __loaded: true,
      version: VERSION,
      isEmbedded: false,
      getHubOrigin: () => hubOrigin,
      getGameId: () => gameId,
      getPlayers: () => [],
      getConfig: () => cloneConfig(config),
      onInput: (fn) => {
        if (typeof fn === "function") inputListeners.add(fn);
        return () => inputListeners.delete(fn);
      },
      offInput: (fn) => {
        inputListeners.delete(fn);
      },
    };
    return;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function getKeyboardDispatchTarget() {
    const doc = global.document;
    if (!doc) return global;
    const active = doc.activeElement;
    if (
      active &&
      active !== doc.body &&
      active !== doc.documentElement &&
      active.isConnected
    ) {
      return active;
    }
    const canvas = doc.querySelector && doc.querySelector("canvas");
    if (canvas && canvas.isConnected) return canvas;
    if (doc.body && doc.body.isConnected) return doc.body;
    return doc;
  }

  function dispatchSyntheticKeyboardEvent(type, spec) {
    if (!spec) return;
    let evt;
    try {
      evt = new global.KeyboardEvent(type, {
        key: spec.key,
        code: spec.code,
        location: spec.location || 0,
        repeat: false,
        bubbles: true,
        cancelable: true,
        composed: true,
        keyCode: spec.keyCode,
        which: spec.which,
      });
    } catch {
      evt = global.document && global.document.createEvent ? global.document.createEvent("Event") : null;
      if (!evt) return;
      evt.initEvent(type, true, true);
    }

    try {
      Object.defineProperty(evt, "keyCode", { configurable: true, get: () => spec.keyCode });
    } catch {}
    try {
      Object.defineProperty(evt, "which", { configurable: true, get: () => spec.which });
    } catch {}
    try {
      Object.defineProperty(evt, "charCode", { configurable: true, get: () => (type === "keypress" ? spec.keyCode : 0) });
    } catch {}
    try {
      Object.defineProperty(evt, "__universalBridge", { configurable: true, value: true });
    } catch {}

    const target = getKeyboardDispatchTarget();
    try {
      target.dispatchEvent(evt);
    } catch {
      try { global.dispatchEvent(evt); } catch {}
    }
  }

  function incrementGlobalKey(spec) {
    const existing = globalKeyHoldCount.get(spec.code);
    if (existing) {
      existing.count += 1;
      return;
    }
    globalKeyHoldCount.set(spec.code, { count: 1, spec });
    dispatchSyntheticKeyboardEvent("keydown", spec);
  }

  function decrementGlobalKey(code, fallbackSpec) {
    const existing = globalKeyHoldCount.get(code);
    if (!existing) return;
    existing.count -= 1;
    if (existing.count <= 0) {
      const spec = existing.spec || fallbackSpec;
      globalKeyHoldCount.delete(code);
      dispatchSyntheticKeyboardEvent("keyup", spec);
    }
  }

  function setDeviceControlKey(deviceId, controlId, spec, pressed) {
    if (!spec || !spec.code) return;
    let devMap = heldByDevice.get(deviceId);
    if (!devMap) {
      if (!pressed) return;
      devMap = new Map();
      heldByDevice.set(deviceId, devMap);
    }

    const code = spec.code;
    const ctrlKey = String(controlId || code);

    if (pressed) {
      let entry = devMap.get(code);
      if (!entry) {
        entry = { spec, controls: new Set([ctrlKey]) };
        devMap.set(code, entry);
        incrementGlobalKey(spec);
      } else if (!entry.controls.has(ctrlKey)) {
        entry.controls.add(ctrlKey);
      }
    } else {
      const entry = devMap.get(code);
      if (!entry) return;
      entry.controls.delete(ctrlKey);
      if (entry.controls.size === 0) {
        devMap.delete(code);
        decrementGlobalKey(code, entry.spec);
      }
      if (devMap.size === 0) {
        heldByDevice.delete(deviceId);
      }
    }
  }

  // Virtual Gamepad State & Shim
  function createVirtualGamepadState(slot) {
    const buttons = [];
    for (let i = 0; i < 17; i++) {
      buttons.push({ pressed: false, touched: false, value: 0 });
    }
    return {
      index: slot,
      id: "GameHub Universal Controller P" + (slot + 1) + " (STANDARD GAMEPAD)",
      connected: true,
      mapping: "standard",
      timestamp: typeof performance !== "undefined" && performance.now ? performance.now() : Date.now(),
      buttons,
      analogAxes: [0, 0, 0, 0],
      digitalDpad: { left: 0, right: 0, up: 0, down: 0 },
    };
  }

  function snapshotVirtualGamepad(state) {
    const ax0 = Math.abs(state.analogAxes[0]) > 0.05
      ? state.analogAxes[0]
      : (state.digitalDpad.right - state.digitalDpad.left);
    const ax1 = Math.abs(state.analogAxes[1]) > 0.05
      ? state.analogAxes[1]
      : (state.digitalDpad.down - state.digitalDpad.up);
    return {
      id: state.id,
      index: state.index,
      connected: state.connected,
      timestamp: state.timestamp,
      mapping: state.mapping,
      axes: [ax0, ax1, state.analogAxes[2], state.analogAxes[3]],
      buttons: state.buttons.map((b) => ({
        pressed: b.pressed,
        touched: b.touched,
        value: b.value,
      })),
      vibrationActuator: null,
    };
  }

  function emitGamepadLifecycleEvent(type, state) {
    try {
      const evt = new global.Event(type);
      Object.defineProperty(evt, "gamepad", {
        configurable: true,
        enumerable: true,
        value: snapshotVirtualGamepad(state),
      });
      global.dispatchEvent(evt);
    } catch {}
  }

  function resetVirtualGamepadSlot(slot) {
    const pad = gamepadsBySlot.get(slot);
    if (!pad) return;
    for (let i = 0; i < pad.buttons.length; i++) {
      pad.buttons[i].pressed = false;
      pad.buttons[i].touched = false;
      pad.buttons[i].value = 0;
    }
    pad.analogAxes[0] = 0;
    pad.analogAxes[1] = 0;
    pad.analogAxes[2] = 0;
    pad.analogAxes[3] = 0;
    pad.digitalDpad.left = 0;
    pad.digitalDpad.right = 0;
    pad.digitalDpad.up = 0;
    pad.digitalDpad.down = 0;
    pad.timestamp = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function updateVirtualGamepadButton(slot, control, pressed, value) {
    if (config.bridgeMode === "keyboard") return;
    let pad = gamepadsBySlot.get(slot);
    if (!pad) {
      pad = createVirtualGamepadState(slot);
      gamepadsBySlot.set(slot, pad);
      emitGamepadLifecycleEvent("gamepadconnected", pad);
    }
    const ctrl = String(control || "").toLowerCase();
    const btnIdx = CONTROL_TO_GAMEPAD_BUTTON[ctrl];
    if (btnIdx !== undefined && pad.buttons[btnIdx]) {
      const isDown = Boolean(pressed);
      const val = typeof value === "number" ? clamp(value, 0, 1) : (isDown ? 1 : 0);
      pad.buttons[btnIdx].pressed = isDown;
      pad.buttons[btnIdx].touched = isDown || val > 0;
      pad.buttons[btnIdx].value = val;
    }
    if (ctrl === "left") pad.digitalDpad.left = pressed ? 1 : 0;
    if (ctrl === "right") pad.digitalDpad.right = pressed ? 1 : 0;
    if (ctrl === "up") pad.digitalDpad.up = pressed ? 1 : 0;
    if (ctrl === "down") pad.digitalDpad.down = pressed ? 1 : 0;
    pad.timestamp = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function updateVirtualGamepadAxis(slot, x, y, whichAxis) {
    if (config.bridgeMode === "keyboard") return;
    let pad = gamepadsBySlot.get(slot);
    if (!pad) {
      pad = createVirtualGamepadState(slot);
      gamepadsBySlot.set(slot, pad);
      emitGamepadLifecycleEvent("gamepadconnected", pad);
    }
    const offset = whichAxis === "right" ? 2 : 0;
    if (typeof x === "number" && Number.isFinite(x)) {
      pad.analogAxes[offset] = clamp(x, -1, 1);
    }
    if (typeof y === "number" && Number.isFinite(y)) {
      pad.analogAxes[offset + 1] = clamp(y, -1, 1);
    }
    pad.timestamp = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function installGamepadShim() {
    const nav = global.navigator;
    if (!nav) return;
    const origGetGamepads =
      typeof nav.getGamepads === "function" ? nav.getGamepads.bind(nav) : null;

    const getGamepadsShim = function getGamepads() {
      let nativeList = [];
      if (origGetGamepads) {
        try {
          const res = origGetGamepads();
          if (res && typeof res.length === "number") {
            nativeList = Array.prototype.slice.call(res);
          }
        } catch {}
      }

      if (config.bridgeMode === "keyboard" || gamepadsBySlot.size === 0) {
        return nativeList;
      }

      let maxSlot = -1;
      for (const slot of gamepadsBySlot.keys()) {
        if (slot > maxSlot) maxSlot = slot;
      }

      const len = Math.max(4, nativeList.length, maxSlot + 1);
      const out = new Array(len).fill(null);
      for (let i = 0; i < nativeList.length; i++) {
        out[i] = nativeList[i] || null;
      }
      for (const [slot, state] of gamepadsBySlot.entries()) {
        if (state && state.connected) {
          out[slot] = snapshotVirtualGamepad(state);
        }
      }
      return out;
    };

    try {
      Object.defineProperty(nav, "getGamepads", {
        configurable: true,
        writable: true,
        value: getGamepadsShim,
      });
    } catch {
      try {
        if (global.Navigator && global.Navigator.prototype) {
          Object.defineProperty(global.Navigator.prototype, "getGamepads", {
            configurable: true,
            writable: true,
            value: getGamepadsShim,
          });
        }
      } catch {}
    }
  }

  // Virtual pointer synthesis (for touchpad preset)
  function getPointerBounds() {
    const doc = global.document;
    const canvas = doc && doc.querySelector ? doc.querySelector("canvas") : null;
    if (canvas && canvas.getBoundingClientRect) {
      const r = canvas.getBoundingClientRect();
      if (r.width > 10 && r.height > 10) return r;
    }
    return {
      left: 0,
      top: 0,
      width: Math.max(1, global.innerWidth || 800),
      height: Math.max(1, global.innerHeight || 600),
    };
  }

  function dispatchSyntheticPointer(type, x, y, button) {
    const doc = global.document;
    if (!doc) return;
    let target = null;
    try {
      if (typeof doc.elementFromPoint === "function") {
        target = doc.elementFromPoint(x, y);
      }
    } catch {}
    if (!target) {
      target = (doc.querySelector && doc.querySelector("canvas")) || doc.body || doc;
    }
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button: typeof button === "number" ? button : 0,
      buttons: type === "mousedown" || type === "pointerdown" ? (button === 2 ? 2 : 1) : 0,
      view: global,
    };
    try {
      if (type.startsWith("pointer") && typeof global.PointerEvent === "function") {
        target.dispatchEvent(new global.PointerEvent(type, Object.assign({ pointerId: 99, pointerType: "mouse", isPrimary: true }, common)));
      } else if (typeof global.MouseEvent === "function") {
        target.dispatchEvent(new global.MouseEvent(type, common));
      }
    } catch {}
  }

  function releaseDeviceInputs(deviceId) {
    // 1. Release all held keys for this device
    const devMap = heldByDevice.get(deviceId);
    if (devMap) {
      for (const [code, entry] of devMap.entries()) {
        decrementGlobalKey(code, entry.spec);
      }
      heldByDevice.delete(deviceId);
    }

    // 2. Clear axis hysteresis state
    axisDirStateByDevice.delete(deviceId);

    // 3. Release any held virtual pointer buttons
    const ptr = pointerStateByDevice.get(deviceId);
    if (ptr && ptr.buttons && ptr.buttons.size > 0) {
      for (const btn of ptr.buttons) {
        dispatchSyntheticPointer("pointerup", ptr.x, ptr.y, btn);
        dispatchSyntheticPointer("mouseup", ptr.x, ptr.y, btn);
      }
      ptr.buttons.clear();
    }

    // 4. Reset virtual gamepad for this device's slot
    const slot = slotByDevice.get(deviceId);
    if (slot !== undefined) {
      resetVirtualGamepadSlot(slot);
    }
  }

  function releaseAllInputs() {
    const devIds = Array.from(heldByDevice.keys());
    for (const id of devIds) {
      releaseDeviceInputs(id);
    }
    // Safety net: clear any orphaned global key holds
    if (globalKeyHoldCount.size > 0) {
      for (const [code, entry] of Array.from(globalKeyHoldCount.entries())) {
        globalKeyHoldCount.delete(code);
        dispatchSyntheticKeyboardEvent("keyup", entry.spec);
      }
    }
    axisDirStateByDevice.clear();
    for (const [devId, ptr] of pointerStateByDevice.entries()) {
      if (ptr && ptr.buttons && ptr.buttons.size > 0) {
        for (const btn of ptr.buttons) {
          dispatchSyntheticPointer("pointerup", ptr.x, ptr.y, btn);
          dispatchSyntheticPointer("mouseup", ptr.x, ptr.y, btn);
        }
        ptr.buttons.clear();
      }
    }
    for (const slot of gamepadsBySlot.keys()) {
      resetVirtualGamepadSlot(slot);
    }
  }

  function recomputePlayerSlots() {
    const activeIds = [];
    for (let id = 1; id < devices.length; id++) {
      if (devices[id]) activeIds.push(id);
    }

    const nextSlotByDevice = new Map();
    const nextDeviceBySlot = new Map();
    for (let slot = 0; slot < activeIds.length; slot++) {
      const devId = activeIds[slot];
      nextSlotByDevice.set(devId, slot);
      nextDeviceBySlot.set(slot, devId);
    }

    // Release keys for any disconnected device OR device whose slot shifted
    for (const [oldDevId, oldSlot] of slotByDevice.entries()) {
      const newSlot = nextSlotByDevice.get(oldDevId);
      if (newSlot === undefined || newSlot !== oldSlot) {
        releaseDeviceInputs(oldDevId);
      }
    }

    slotByDevice.clear();
    deviceBySlot.clear();
    for (const [devId, slot] of nextSlotByDevice.entries()) {
      slotByDevice.set(devId, slot);
      deviceBySlot.set(slot, devId);
    }

    // Sync virtual gamepads with active slots
    for (const [slot, pad] of Array.from(gamepadsBySlot.entries())) {
      if (!deviceBySlot.has(slot)) {
        resetVirtualGamepadSlot(slot);
        pad.connected = false;
        gamepadsBySlot.delete(slot);
        if (config.bridgeMode !== "keyboard") {
          emitGamepadLifecycleEvent("gamepaddisconnected", pad);
        }
      }
    }
    for (const slot of deviceBySlot.keys()) {
      if (!gamepadsBySlot.has(slot)) {
        const pad = createVirtualGamepadState(slot);
        gamepadsBySlot.set(slot, pad);
        if (config.bridgeMode !== "keyboard") {
          emitGamepadLifecycleEvent("gamepadconnected", pad);
        }
      }
    }
  }

  function resolvePlayerSlotForInput(fromDeviceId, msg) {
    const numericId = Number(fromDeviceId);
    if (Number.isFinite(numericId) && numericId > 0) {
      if (!slotByDevice.has(numericId)) {
        devices[numericId] = devices[numericId] || { nickname: "Player " + numericId };
        recomputePlayerSlots();
      }
      const mapped = slotByDevice.get(numericId);
      if (mapped !== undefined) return { deviceId: numericId, playerSlot: mapped };
    }
    const fallbackSlot = Number.isInteger(msg && msg.playerSlot) && msg.playerSlot >= 0 ? msg.playerSlot : 0;
    return { deviceId: Number.isFinite(numericId) && numericId > 0 ? numericId : fallbackSlot + 1, playerSlot: fallbackSlot };
  }

  function resolveKeyForControl(playerSlot, control, msg) {
    // 1. Explicit code or key on the message
    if (msg && (msg.code || msg.key)) {
      const explicit = resolveKeySpec({ code: msg.code, key: msg.key });
      if (explicit) return explicit;
    }

    // 2. Configured player map from controllerConfig
    const ctrlName = String(control || "").toLowerCase();
    const playerCfg = config.players[playerSlot];
    if (playerCfg && playerCfg[ctrlName]) {
      const configured = resolveKeySpec(playerCfg[ctrlName]);
      if (configured) return configured;
    }

    // 3. Preset/general default map
    const defaults = getDefaultPlayerMap(config.preset, playerSlot);
    if (defaults[ctrlName]) {
      return resolveKeySpec(defaults[ctrlName]);
    }
    return null;
  }

  function handleUniversalInput(fromDeviceId, msg) {
    const { deviceId, playerSlot } = resolvePlayerSlotForInput(fromDeviceId, msg);
    const kind = msg.kind || "btn";

    // Notify custom JS listeners first
    if (inputListeners.size > 0) {
      const eventObj = {
        deviceId,
        playerSlot,
        kind,
        input: msg,
        config: cloneConfig(config),
        timestamp: Date.now(),
      };
      for (const fn of Array.from(inputListeners)) {
        try { fn(eventObj); } catch (err) { setTimeout(() => { throw err; }, 0); }
      }
    }

    const useKeyboard = config.bridgeMode === "keyboard" || config.bridgeMode === "both";
    const useGamepad = config.bridgeMode === "gamepad" || config.bridgeMode === "both";

    if (kind === "btn") {
      const pressed = Boolean(msg.pressed);
      // While paused, allow key releases so nothing sticks, but drop fresh presses
      if (paused && pressed) return;
      const control = String(msg.control || "").toLowerCase();

      if (useKeyboard) {
        const spec = resolveKeyForControl(playerSlot, control, msg);
        if (spec) {
          setDeviceControlKey(deviceId, "btn:" + control, spec, pressed);
        }
      }
      if (useGamepad) {
        updateVirtualGamepadButton(playerSlot, control, pressed, msg.value);
      }
      return;
    }

    if (kind === "axis") {
      const rawX = typeof msg.x === "number" && Number.isFinite(msg.x) ? clamp(msg.x, -1, 1) : 0;
      const rawY = typeof msg.y === "number" && Number.isFinite(msg.y) ? clamp(msg.y, -1, 1) : 0;
      const x = paused ? 0 : rawX;
      const y = paused ? 0 : rawY;

      if (useGamepad) {
        updateVirtualGamepadAxis(playerSlot, x, y, msg.axis === "right" ? "right" : "left");
      }

      if (useKeyboard) {
        let dirState = axisDirStateByDevice.get(deviceId);
        if (!dirState) {
          dirState = { left: false, right: false, up: false, down: false };
          axisDirStateByDevice.set(deviceId, dirState);
        }

        const nextLeft = dirState.left ? x <= -AXIS_RELEASE_THRESHOLD : x <= -AXIS_PRESS_THRESHOLD;
        const nextRight = dirState.right ? x >= AXIS_RELEASE_THRESHOLD : x >= AXIS_PRESS_THRESHOLD;
        const nextUp = dirState.up ? y <= -AXIS_RELEASE_THRESHOLD : y <= -AXIS_PRESS_THRESHOLD;
        const nextDown = dirState.down ? y >= AXIS_RELEASE_THRESHOLD : y >= AXIS_PRESS_THRESHOLD;

        const updates = [
          ["left", nextLeft],
          ["right", nextRight],
          ["up", nextUp],
          ["down", nextDown],
        ];
        for (let i = 0; i < updates.length; i++) {
          const dir = updates[i][0];
          const active = updates[i][1];
          if (dirState[dir] !== active) {
            dirState[dir] = active;
            const spec = resolveKeyForControl(playerSlot, dir, null);
            if (spec) {
              setDeviceControlKey(deviceId, "axis:" + dir, spec, active);
            }
          }
        }
      }
      return;
    }

    if (kind === "pointer") {
      if (paused && (msg.pressed || msg.click)) return;
      const bounds = getPointerBounds();
      let ptr = pointerStateByDevice.get(deviceId);
      if (!ptr) {
        ptr = {
          x: bounds.left + bounds.width * 0.5,
          y: bounds.top + bounds.height * 0.5,
          buttons: new Set(),
        };
        pointerStateByDevice.set(deviceId, ptr);
      }

      let moved = false;
      if (typeof msg.dx === "number" || typeof msg.dy === "number") {
        const dx = Number(msg.dx) || 0;
        const dy = Number(msg.dy) || 0;
        ptr.x = clamp(ptr.x + dx, bounds.left, bounds.left + bounds.width);
        ptr.y = clamp(ptr.y + dy, bounds.top, bounds.top + bounds.height);
        moved = dx !== 0 || dy !== 0;
      } else if (typeof msg.x === "number" && typeof msg.y === "number") {
        ptr.x = clamp(bounds.left + msg.x * bounds.width, bounds.left, bounds.left + bounds.width);
        ptr.y = clamp(bounds.top + msg.y * bounds.height, bounds.top, bounds.top + bounds.height);
        moved = true;
      }

      if (useKeyboard && moved) {
        dispatchSyntheticPointer("pointermove", ptr.x, ptr.y, 0);
        dispatchSyntheticPointer("mousemove", ptr.x, ptr.y, 0);
      }

      if (msg.click === true || msg.control === "tap") {
        if (useKeyboard) {
          dispatchSyntheticPointer("pointerdown", ptr.x, ptr.y, 0);
          dispatchSyntheticPointer("mousedown", ptr.x, ptr.y, 0);
          dispatchSyntheticPointer("pointerup", ptr.x, ptr.y, 0);
          dispatchSyntheticPointer("mouseup", ptr.x, ptr.y, 0);
          dispatchSyntheticPointer("click", ptr.x, ptr.y, 0);
        }
        if (useGamepad) {
          updateVirtualGamepadButton(playerSlot, "a", true, 1);
          setTimeout(() => updateVirtualGamepadButton(playerSlot, "a", false, 0), 60);
        }
      } else if (typeof msg.pressed === "boolean") {
        const btn = typeof msg.button === "number" ? msg.button : (msg.control === "right_click" ? 2 : 0);
        if (useKeyboard) {
          if (msg.pressed) {
            ptr.buttons.add(btn);
            dispatchSyntheticPointer("pointerdown", ptr.x, ptr.y, btn);
            dispatchSyntheticPointer("mousedown", ptr.x, ptr.y, btn);
          } else {
            ptr.buttons.delete(btn);
            dispatchSyntheticPointer("pointerup", ptr.x, ptr.y, btn);
            dispatchSyntheticPointer("mouseup", ptr.x, ptr.y, btn);
            if (btn === 0) dispatchSyntheticPointer("click", ptr.x, ptr.y, 0);
          }
        }
        if (useGamepad) {
          updateVirtualGamepadButton(playerSlot, btn === 2 ? "b" : "a", msg.pressed, msg.pressed ? 1 : 0);
        }
      }
    }
  }

  function handleInboundMessage(event) {
    if (event.source !== global.parent) return;
    if (hubOrigin !== "*" && event.origin !== hubOrigin) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;

    const action = data.action;

    if (action === "ready") {
      devices = Array.isArray(data.devices) ? data.devices.slice() : [];
      recomputePlayerSlots();
      return;
    }

    if (action === "update") {
      const devId = Number(data.device_id);
      if (!Number.isFinite(devId) || devId <= 0) return; // skip Screen (0)
      if (data.device_data == null) {
        releaseDeviceInputs(devId);
        devices[devId] = null;
      } else {
        devices[devId] = data.device_data;
      }
      recomputePlayerSlots();
      return;
    }

    if (action === "connection_lost") {
      if (data.device_id !== undefined && data.device_id !== null) {
        const devId = Number(data.device_id);
        if (Number.isFinite(devId) && devId > 0) {
          releaseDeviceInputs(devId);
          devices[devId] = null;
          recomputePlayerSlots();
          return;
        }
      }
      releaseAllInputs();
      return;
    }

    if (action === "pause") {
      paused = true;
      releaseAllInputs();
      return;
    }

    if (action === "resume") {
      paused = false;
      return;
    }

    if (action === "message") {
      const msg = data.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "universal_config") {
        releaseAllInputs();
        if (msg.gameId) gameId = String(msg.gameId);
        config = normalizeConfig(msg.controllerConfig || msg.config || null);
        return;
      }

      if (msg.type === "universal_input") {
        handleUniversalInput(data.from, msg);
      }
    }
  }

  function getPlayers() {
    const out = [];
    for (const [slot, devId] of deviceBySlot.entries()) {
      const dev = devices[devId] || {};
      const heldMap = heldByDevice.get(devId);
      out.push({
        deviceId: devId,
        playerSlot: slot,
        nickname: dev.nickname || ("Player " + (slot + 1)),
        avatar: dev.avatar || null,
        premium: Boolean(dev.premium),
        heldKeys: heldMap ? Array.from(heldMap.keys()) : [],
      });
    }
    out.sort((a, b) => a.playerSlot - b.playerSlot);
    return out;
  }

  // Install listeners & virtual gamepad shim BEFORE sending ready
  installGamepadShim();
  global.addEventListener("message", handleInboundMessage);
  global.addEventListener("blur", releaseAllInputs);
  global.addEventListener("pagehide", releaseAllInputs);
  if (global.document && typeof global.document.addEventListener === "function") {
    global.document.addEventListener("visibilitychange", () => {
      if (global.document.hidden) releaseAllInputs();
    });
  }

  // Expose public bridge API
  global.UniversalGameBridge = {
    __loaded: true,
    version: VERSION,
    isEmbedded: true,
    getHubOrigin: () => hubOrigin,
    getGameId: () => gameId,
    getPlayers,
    getConfig: () => cloneConfig(config),
    onInput: (fn) => {
      if (typeof fn === "function") inputListeners.add(fn);
      return () => inputListeners.delete(fn);
    },
    offInput: (fn) => {
      inputListeners.delete(fn);
    },
  };

  // Auto-handshake with GameHub Screen host
  try {
    global.parent.postMessage(
      {
        action: "ready",
        version: "1.0",
        synchronize_time: true,
        location: "screen",
      },
      hubOrigin
    );
  } catch {}
})(window);
