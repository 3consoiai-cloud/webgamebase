/**
 * Universal AirConsole Screen Bridge for Portal Games
 * - Initializes unmodified AirConsole 1.12.0 SDK inside the proxied game screen
 * - Maps multi-player phone controller inputs (P1..P4) to synthetic KeyboardEvents
 *   compatible with Unity WebGL (Emscripten), Ruffle Flash, and HTML5 Canvas games
 * - Provides a glowing Virtual TV Cursor for Unity menus & Trackpad-driven games
 * - Auto-releases held keys on disconnect/pause and hides portal PC chrome cleanly
 */
(function () {
  "use strict";

  const CFG = window.AC_PORTAL_GAME || {};
  const KEY_MAPS = Array.isArray(CFG.keyMap) ? CFG.keyMap : [];
  const MAX_PLAYERS = Math.max(1, Number(CFG.maxPlayers) || 4);
  const PLAYER_COLORS = ["#437505", "#0084ff", "#e65100", "#d81b60", "#7c3aed", "#0d9488"];

  // 1. Hide portal-specific PC chrome/modals that clash with AirConsole TV framing
  if (Array.isArray(CFG.hideSelectors) && CFG.hideSelectors.length) {
    const style = document.createElement("style");
    style.id = "ac-portal-bridge-style";
    style.textContent =
      CFG.hideSelectors.join(", ") + " { display: none !important; visibility: hidden !important; pointer-events: none !important; }\n";
    (document.head || document.documentElement).appendChild(style);
  }

  // 2. Virtual Cursor DOM element (shown on Trackpad games or when Master toggles Menu Pointer)
  let cursorEl = null;
  const IS_ARENA_STICK = Boolean(CFG.controllerLayout && CFG.controllerLayout.arenaStick);
  const IS_BILLIARDS = CFG.controllerTemplate === "billiards";
  const cursor = {
    x: Math.round(window.innerWidth * 0.5),
    y: Math.round(window.innerHeight * 0.5),
    visible: CFG.controllerTemplate === "trackpad",
    aimOnly: IS_ARENA_STICK,
    pressed: false,
    ownerDeviceId: null,
  };

  function ensureCursorEl() {
    if (cursorEl) return cursorEl;
    cursorEl = document.createElement("div");
    cursorEl.id = "ac-virtual-cursor";
    cursorEl.setAttribute("aria-hidden", "true");
    Object.assign(cursorEl.style, {
      position: "fixed",
      left: "0px",
      top: "0px",
      width: "28px",
      height: "28px",
      marginLeft: "-14px",
      marginTop: "-14px",
      borderRadius: "50%",
      border: "3px solid #ffffff",
      background: "rgba(53, 194, 85, 0.72)",
      boxShadow: "0 0 0 2px rgba(0, 0, 0, 0.55), 0 4px 16px rgba(53, 194, 85, 0.65)",
      pointerEvents: "none",
      zIndex: "2147483646",
      transform: `translate3d(${cursor.x}px, ${cursor.y}px, 0)`,
      transition: "transform 0.03s linear, background 0.08s ease",
      display: (cursor.visible && !cursor.aimOnly) ? "block" : "none",
    });
    (document.body || document.documentElement).appendChild(cursorEl);
    return cursorEl;
  }

  function renderCursor() {
    const el = ensureCursorEl();
    const showDot = Boolean(cursor.visible && !cursor.aimOnly);
    el.style.display = showDot ? "block" : "none";
    el.style.transform = `translate3d(${Math.round(cursor.x)}px, ${Math.round(cursor.y)}px, 0) scale(${cursor.pressed ? 0.82 : 1})`;
    el.style.background = cursor.pressed ? "rgba(255, 255, 255, 0.92)" : "rgba(53, 194, 85, 0.72)";
  }

  function getC2Runtime() {
    try {
      return typeof window.cr_getC2Runtime === "function" ? window.cr_getC2Runtime() : null;
    } catch {
      return null;
    }
  }

  function getC2Layers() {
    const rt = getC2Runtime();
    return rt && rt.running_layout && Array.isArray(rt.running_layout.layers)
      ? rt.running_layout.layers
      : null;
  }

  function getC2Layer(name) {
    const layers = getC2Layers();
    if (!layers) return null;
    return layers.find((l) => l && l.name === name) || null;
  }

  function getC2CanvasRect() {
    const c2 = document.getElementById("c2canvas") || findGameTarget();
    const rect = c2 && typeof c2.getBoundingClientRect === "function"
      ? c2.getBoundingClientRect()
      : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    return {
      canvas: c2,
      left: rect.left || 0,
      top: rect.top || 0,
      width: rect.width > 0 ? rect.width : window.innerWidth,
      height: rect.height > 0 ? rect.height : window.innerHeight,
    };
  }

  function getC2InstancePoint(lay, inst) {
    if (!lay || !inst) return null;
    try {
      const sx = lay.layerToCanvas(inst.x, inst.y, true);
      const sy = lay.layerToCanvas(inst.x, inst.y, false);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
      const r = getC2CanvasRect();
      return {
        x: Math.max(0, Math.min(window.innerWidth - 1, Math.round(r.left + sx))),
        y: Math.max(0, Math.min(window.innerHeight - 1, Math.round(r.top + sy))),
        sx,
        sy,
        canvasW: r.width,
        canvasH: r.height,
        layer: lay.name,
        type: inst.type && inst.type.name ? inst.type.name : "",
        inst,
      };
    } catch {
      return null;
    }
  }

  function findC2Instance(layerName, typeName, predicate, opts = {}) {
    const lay = getC2Layer(layerName);
    if (!lay || !Array.isArray(lay.instances)) return null;
    if (!opts.allowHiddenLayer && !lay.visible) return null;
    for (const inst of lay.instances) {
      if (!inst || !inst.type || inst.type.name !== typeName) continue;
      if (!opts.allowHiddenInst && !inst.visible) continue;
      if (typeof predicate === "function" && !predicate(inst)) continue;
      const pt = getC2InstancePoint(lay, inst);
      if (pt) return pt;
    }
    return null;
  }

  function findC2GlobalInstance(typeName) {
    const rt = getC2Runtime();
    if (!rt || !Array.isArray(rt.types_by_index)) return null;
    const t = rt.types_by_index.find((x) => x && x.name === typeName);
    return t && Array.isArray(t.instances) && t.instances[0] ? t.instances[0] : null;
  }

  function findC2NicknameInput() {
    const layers = getC2Layers();
    if (layers) {
      for (const lay of layers) {
        if (!lay || !Array.isArray(lay.instances)) continue;
        for (const inst of lay.instances) {
          if (inst && inst.type && inst.type.name === "t8" && inst.elem && inst.elem.tagName === "INPUT") {
            return inst.elem;
          }
        }
      }
    }
    return document.querySelector('#c2canvasdiv input, input[type="text"], input');
  }

  function setC2Nickname(rawName) {
    const clean = String(rawName == null ? "" : rawName).replace(/[\r\n\t]+/g, " ").trim().slice(0, 15);
    if (!clean) return false;
    const inp = findC2NicknameInput();
    if (!inp) return false;
    try {
      inp.value = clean;
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    } catch {
      return false;
    }
  }

  function detectGameUiState() {
    try {
      const rt = getC2Runtime();
      const layout = rt && rt.running_layout;
      const layers = layout && Array.isArray(layout.layers) ? layout.layers : null;
      if (!layers) return null;
      const vis = (name) => {
        const l = layers.find((x) => x && x.name === name);
        return Boolean(l && l.visible);
      };
      if (vis("Disconnected")) return "disconnected";
      if (layout.name === "GamePreloader" || vis("Preloader")) return "loading";
      if (vis("Evolutions") || vis("EvolutionsHUD") || vis("Evolutions1") || vis("EvolutionsPC")) return "evolutions";
      if (vis("Credits") || vis("CreditsBg")) return "credits";
      if (vis("Share") || vis("ShareBg")) return "gameover";
      if (vis("Y8")) return "y8";
      if (vis("Menu")) return "menu";
      if (vis("HUD")) return "playing";
      const menuLay = layers.find((x) => x && x.name === "Menu");
      if (menuLay && !menuLay.visible) return "playing";
      return "menu";
    } catch {
      return null;
    }
  }

  function detectGameMeta() {
    try {
      const layers = getC2Layers();
      if (!layers) return null;
      const state = detectGameUiState();
      const t47 = findC2GlobalInstance("t47");
      const t47Vars = t47 && Array.isArray(t47.instance_vars) ? t47.instance_vars : null;
      const t98 = findC2Instance("Menu", "t98", null, { allowHiddenLayer: true, allowHiddenInst: true });
      const t99 = findC2Instance("Menu", "t99", null, { allowHiddenLayer: true, allowHiddenInst: true });
      const sfxOn = t47Vars && typeof t47Vars[5] === "number"
        ? Boolean(t47Vars[5])
        : (t98 && t98.inst ? Boolean(t98.inst.cur_frame) : null);
      const musicOn = t47Vars && typeof t47Vars[6] === "number"
        ? Boolean(t47Vars[6])
        : (t99 && t99.inst ? Boolean(t99.inst.cur_frame) : null);

      const inp = findC2NicknameInput();
      const playerName = inp && typeof inp.value === "string" ? inp.value.trim() : "";

      const t5Menu = findC2Instance("Menu", "t5", null, { allowHiddenLayer: true, allowHiddenInst: true });
      const playReady = state === "menu"
        ? Boolean(t5Menu && t5Menu.inst && t5Menu.inst.visible && t5Menu.inst.cur_frame === 0)
        : (state !== "loading");

      const upArrow = findC2Instance(
        "EvolutionsHUD",
        "t97",
        (i) => (Array.isArray(i.instance_vars) && i.instance_vars[0] === "EvolutionsUp") || (i.cur_animation && i.cur_animation.name === "Up"),
        { allowHiddenLayer: true, allowHiddenInst: true }
      );
      const downArrow = findC2Instance(
        "EvolutionsHUD",
        "t97",
        (i) => (Array.isArray(i.instance_vars) && i.instance_vars[0] === "EvolutionsDown") || (i.cur_animation && i.cur_animation.name === "Down"),
        { allowHiddenLayer: true, allowHiddenInst: true }
      );
      const evoCanUp = upArrow && upArrow.inst ? Number(upArrow.inst.opacity) > 0.5 : false;
      const evoCanDown = downArrow && downArrow.inst ? Number(downArrow.inst.opacity) > 0.5 : true;
      const t55 = findC2Instance("Evolutions", "t55", null, { allowHiddenLayer: true, allowHiddenInst: true });
      let evoPage = 1;
      if (t55 && t55.inst && Number.isFinite(t55.inst.y)) {
        evoPage = Math.max(1, Math.min(3, Math.round(Math.abs(t55.inst.y) / 500) + 1));
      } else if (!evoCanUp) {
        evoPage = 1;
      } else if (!evoCanDown) {
        evoPage = 3;
      } else {
        evoPage = 2;
      }

      let evoUnlocked = "";
      for (const ln of ["EvolutionsHUD", "Menu"]) {
        const lay = getC2Layer(ln);
        if (!lay || !Array.isArray(lay.instances)) continue;
        const badge = lay.instances.find((i) => i && i.type && i.type.name === "t67" && Array.isArray(i.instance_vars) && i.instance_vars[0] === "EvoUnlocked");
        if (badge) {
          const txt = (badge.elem && badge.elem.textContent) || badge.text || "";
          if (txt && String(txt).trim()) {
            evoUnlocked = String(txt).trim();
            break;
          }
        }
      }

      return {
        sfxOn,
        musicOn,
        playerName,
        playReady,
        canBack: state === "evolutions" || state === "credits" || state === "gameover",
        evoPage,
        evoTotalPages: 3,
        evoCanUp,
        evoCanDown,
        evoUnlocked,
      };
    } catch {
      return null;
    }
  }

  function findC2QuickPlayPoint() {
    const r = getC2CanvasRect();

    // 1. Exact Construct 2 EvoWars sprite lookup (100% resolution & HiDPI independent)
    const y8Offline = findC2Instance(
      "Y8",
      "t5",
      (i) => Array.isArray(i.instance_vars) && i.instance_vars[0] === "Offline"
    );
    if (y8Offline) return y8Offline;

    const sharePlayAgain = findC2Instance("Share", "t65");
    if (sharePlayAgain) return sharePlayAgain;

    const menuPlay = findC2Instance("Menu", "t5");
    if (menuPlay) return menuPlay;

    // 2. Generic Construct 2 heuristic fallback for any other C2 Arena game
    const layers = getC2Layers();
    if (layers) {
      const cw = r.width;
      const ch = r.height;
      const pickFromLayer = (layName, minXFrac, maxXFrac, minYFrac, maxYFrac, minW, preferLowest) => {
        const lay = layers.find((l) => l && l.name === layName && l.visible);
        if (!lay || !Array.isArray(lay.instances)) return null;
        let best = null;
        for (const inst of lay.instances) {
          if (!inst || !inst.visible || !(inst.width >= minW) || !(inst.height >= 28)) continue;
          if (inst.elem && inst.elem.tagName === "INPUT") continue;
          if (inst.height > ch * 0.25) continue;
          const pt = getC2InstancePoint(lay, inst);
          if (!pt) continue;
          if (pt.sx < cw * minXFrac || pt.sx > cw * maxXFrac) continue;
          if (pt.sy < ch * minYFrac || pt.sy > ch * maxYFrac) continue;
          const score = preferLowest ? (pt.sy * 1000 + inst.width) : (inst.width * inst.height);
          if (!best || score > best.score) best = { ...pt, score };
        }
        return best;
      };
      const y8Fallback = pickFromLayer("Y8", 0.55, 0.92, 0.72, 0.96, 120, true);
      if (y8Fallback) return y8Fallback;
      const shareFallback = pickFromLayer("Share", 0.34, 0.66, 0.45, 0.92, 120, true);
      if (shareFallback) return shareFallback;
      const menuFallback = pickFromLayer("Menu", 0.36, 0.64, 0.62, 0.75, 140, false);
      if (menuFallback) return menuFallback;
    }

    const cfgPt = CFG.controllerLayout && CFG.controllerLayout.playPoint;
    const fx = cfgPt && typeof cfgPt.x === "number" ? cfgPt.x : 0.5;
    const fy = cfgPt && typeof cfgPt.y === "number" ? cfgPt.y : 0.68;
    return {
      x: Math.max(0, Math.min(window.innerWidth - 1, Math.round(r.left + r.width * fx))),
      y: Math.max(0, Math.min(window.innerHeight - 1, Math.round(r.top + r.height * fy))),
    };
  }

  function dispatchDirectCanvasTap(pt, metaTag, onDone) {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      if (onDone) onDone(false);
      return;
    }
    const x = Math.max(0, Math.min(window.innerWidth - 1, Math.round(pt.x)));
    const y = Math.max(0, Math.min(window.innerHeight - 1, Math.round(pt.y)));
    const target = document.getElementById("c2canvas") || resolveDeepTargetAt(x, y) || findGameTarget() || document.body;
    if (!target) {
      if (onDone) onDone(false);
      return;
    }
    cursor.x = x;
    cursor.y = y;

    const fire = (Ctor, name, extra, whichVal) => {
      try {
        const ev = new Ctor(name, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view: window,
          clientX: x,
          clientY: y,
          screenX: x,
          screenY: y,
          button: 0,
          ...extra,
        });
        decorateMouseEvent(ev, { x, y }, whichVal);
        target.dispatchEvent(ev);
      } catch {}
    };

    fire(PointerEvent, "pointermove", { buttons: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }, 0);
    fire(MouseEvent, "mousemove", { buttons: 0 }, 0);
    fire(PointerEvent, "pointerdown", { buttons: 1, pointerId: 1, pointerType: "mouse", isPrimary: true }, 1);
    fire(MouseEvent, "mousedown", { buttons: 1 }, 1);
    lastEvents.push({ ts: Date.now(), type: "c2_tap", action: metaTag || "tap", layer: pt.layer || "", x, y });
    if (lastEvents.length > 40) lastEvents.shift();

    setTimeout(() => {
      fire(PointerEvent, "pointerup", { buttons: 0, pointerId: 1, pointerType: "mouse", isPrimary: true }, 1);
      fire(MouseEvent, "mouseup", { buttons: 0 }, 1);
      fire(MouseEvent, "click", { buttons: 0 }, 1);
      if (onDone) onDone(true);
    }, 65);
  }

  // 3. Target Focus, Virtual Pointer Lock & Synthetic Keyboard/Mouse Engine
  const heldByDevice = new Map(); // deviceId -> Map<code, keySpec>
  const globalKeyCount = new Map(); // code -> number
  const heldMouseByDevice = new Map(); // deviceId -> Set<number>
  const globalMouseCount = new Map(); // button -> number
  const lastEvents = [];
  const virtualPointerLock = { active: false, target: null };

  function findGameTarget() {
    const unity = document.getElementById("unity-canvas");
    if (unity) return unity;
    const ruffle = document.querySelector("ruffle-player, ruffle-embed, ruffle-object");
    if (ruffle) return ruffle;
    const canvases = Array.from(document.querySelectorAll("canvas"));
    if (canvases.length) {
      canvases.sort((a, b) => (b.width * b.height) - (a.width * a.height));
      return canvases[0];
    }
    return document.body || document.documentElement;
  }

  function focusGameTarget() {
    const target = findGameTarget();
    if (target && typeof target.focus === "function") {
      try {
        if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target.focus({ preventScroll: true });
      } catch {}
    }
    return target;
  }

  // Safely shim Pointer Lock API for FPS portal games so Unity WebGL / Three.js rotate camera smoothly
  const origPointerLockDesc =
    Object.getOwnPropertyDescriptor(Document.prototype, "pointerLockElement") ||
    Object.getOwnPropertyDescriptor(document, "pointerLockElement");
  const origExitPointerLock =
    typeof document.exitPointerLock === "function" ? document.exitPointerLock.bind(document) : null;

  function emitPointerLockChange() {
    try {
      document.dispatchEvent(new Event("pointerlockchange"));
    } catch {}
  }

  function enterVirtualPointerLock(el) {
    const target = el || findGameTarget() || document.body;
    const changed = !virtualPointerLock.active || virtualPointerLock.target !== target;
    virtualPointerLock.active = true;
    virtualPointerLock.target = target;
    if (changed) emitPointerLockChange();
    return target;
  }

  function exitVirtualPointerLock() {
    if (!virtualPointerLock.active) return;
    virtualPointerLock.active = false;
    virtualPointerLock.target = null;
    emitPointerLockChange();
  }

  if (CFG.controllerTemplate === "fps") {
    try {
      Object.defineProperty(document, "pointerLockElement", {
        configurable: true,
        get() {
          if (virtualPointerLock.active) {
            return virtualPointerLock.target || findGameTarget() || document.body;
          }
          return origPointerLockDesc && typeof origPointerLockDesc.get === "function"
            ? origPointerLockDesc.get.call(document)
            : null;
        },
      });
    } catch {}

    try {
      const shimRequestPointerLock = function () {
        enterVirtualPointerLock(this instanceof Element ? this : findGameTarget());
        return Promise.resolve();
      };
      if (typeof Element !== "undefined" && Element.prototype) {
        Element.prototype.requestPointerLock = shimRequestPointerLock;
        if ("mozRequestPointerLock" in Element.prototype) {
          Element.prototype.mozRequestPointerLock = shimRequestPointerLock;
        }
        if ("webkitRequestPointerLock" in Element.prototype) {
          Element.prototype.webkitRequestPointerLock = shimRequestPointerLock;
        }
      }
      document.exitPointerLock = function () {
        exitVirtualPointerLock();
        if (origExitPointerLock) {
          try { origExitPointerLock(); } catch {}
        }
      };
    } catch {}
  }

  function hasHeldCode(prefix) {
    for (const c of globalKeyCount.keys()) {
      if (c === prefix || c === prefix + "Left" || c === prefix + "Right") return true;
    }
    return false;
  }

  function inferKeyLocation(spec) {
    if (typeof spec.location === "number") return spec.location;
    const code = String(spec.code || "");
    if (/^Numpad/.test(code)) return 3;
    if (code.endsWith("Left")) return 1;
    if (code.endsWith("Right")) return 2;
    return 0;
  }

  function buildKeyboardEvent(type, spec) {
    const code = String(spec.code || "");
    const isDown = type === "keydown";
    const shiftKey = Boolean(spec.shiftKey) || hasHeldCode("Shift") || (isDown && /^Shift/.test(code));
    const ctrlKey = Boolean(spec.ctrlKey) || hasHeldCode("Control") || (isDown && /^Control/.test(code));
    const altKey = Boolean(spec.altKey) || hasHeldCode("Alt") || (isDown && /^Alt/.test(code));
    const metaKey = Boolean(spec.metaKey) || hasHeldCode("Meta") || (isDown && /^Meta/.test(code));

    const ev = new KeyboardEvent(type, {
      key: spec.key,
      code: spec.code,
      location: inferKeyLocation(spec),
      shiftKey,
      ctrlKey,
      altKey,
      metaKey,
      bubbles: true,
      cancelable: true,
      composed: true,
      repeat: false,
    });
    const kc = Number(spec.keyCode) || 0;
    try {
      Object.defineProperty(ev, "keyCode", { get: () => kc });
      Object.defineProperty(ev, "which", { get: () => kc });
      Object.defineProperty(ev, "charCode", { get: () => (type === "keypress" ? kc : 0) });
    } catch {}
    return ev;
  }

  function emitKey(type, spec) {
    if (!spec || !spec.code) return;
    const target = focusGameTarget();
    const ev = buildKeyboardEvent(type, spec);
    // Dispatching once on focused canvas/body with bubbles:true naturally reaches document & window
    try {
      (target || window).dispatchEvent(ev);
    } catch {
      try { window.dispatchEvent(ev); } catch {}
    }
    lastEvents.push({ ts: Date.now(), type, code: spec.code, key: spec.key });
    if (lastEvents.length > 40) lastEvents.shift();
  }

  function setDeviceKey(deviceId, spec, pressed) {
    if (!spec || !spec.code) return;
    let devMap = heldByDevice.get(deviceId);
    if (!devMap) {
      devMap = new Map();
      heldByDevice.set(deviceId, devMap);
    }
    const code = spec.code;
    if (pressed) {
      if (devMap.has(code)) return;
      devMap.set(code, spec);
      const next = (globalKeyCount.get(code) || 0) + 1;
      globalKeyCount.set(code, next);
      if (next === 1) emitKey("keydown", spec);
    } else {
      if (!devMap.has(code)) return;
      devMap.delete(code);
      const next = Math.max(0, (globalKeyCount.get(code) || 1) - 1);
      if (next === 0) {
        globalKeyCount.delete(code);
        emitKey("keyup", spec);
      } else {
        globalKeyCount.set(code, next);
      }
    }
  }

  function activeMouseButtonsMask(extraBtn) {
    let mask = 0;
    if ((globalMouseCount.get(0) || 0) > 0 || (cursor.pressed && globalMouseCount.size === 0)) mask |= 1;
    if ((globalMouseCount.get(2) || 0) > 0) mask |= 2;
    if ((globalMouseCount.get(1) || 0) > 0) mask |= 4;
    if (extraBtn === 0) mask |= 1;
    else if (extraBtn === 2) mask |= 2;
    else if (extraBtn === 1) mask |= 4;
    return mask;
  }

  function getTargetCenterPoint(target) {
    if (target && typeof target.getBoundingClientRect === "function") {
      const r = target.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return {
          x: Math.max(0, Math.min(window.innerWidth - 1, Math.round(r.left + r.width * 0.5))),
          y: Math.max(0, Math.min(window.innerHeight - 1, Math.round(r.top + r.height * 0.5))),
        };
      }
    }
    return {
      x: Math.round(window.innerWidth * 0.5),
      y: Math.round(window.innerHeight * 0.5),
    };
  }

  function resolveDeepTargetAt(x, y) {
    let el = document.elementFromPoint(x, y);
    let depth = 0;
    while (el && el.shadowRoot && typeof el.shadowRoot.elementFromPoint === "function" && depth < 8) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
      depth++;
    }
    return el || findGameTarget() || document.body;
  }

  function decorateMouseEvent(ev, pt, whichVal) {
    try {
      const pageX = pt.x + (window.scrollX || 0);
      const pageY = pt.y + (window.scrollY || 0);
      if (ev.pageX !== pageX) Object.defineProperty(ev, "pageX", { get: () => pageX });
      if (ev.pageY !== pageY) Object.defineProperty(ev, "pageY", { get: () => pageY });
      if (typeof whichVal === "number" && ev.which !== whichVal) {
        Object.defineProperty(ev, "which", { get: () => whichVal });
      }
    } catch {}
    return ev;
  }

  function dispatchSyntheticMouseButton(kind, button, opts = {}) {
    const target = virtualPointerLock.active
      ? (virtualPointerLock.target || findGameTarget() || document.body)
      : null;
    const pt = (cursor.visible && !virtualPointerLock.active)
      ? {
          x: Math.max(0, Math.min(window.innerWidth - 1, cursor.x)),
          y: Math.max(0, Math.min(window.innerHeight - 1, cursor.y)),
        }
      : getTargetCenterPoint(target || findGameTarget());
    let el = target || resolveDeepTargetAt(pt.x, pt.y);
    if (!el || !el.isConnected) el = findGameTarget() || document.body || document;
    if (!el) return;

    const buttons = activeMouseButtonsMask();
    const whichVal = button + 1;
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: pt.x,
      clientY: pt.y,
      screenX: pt.x,
      screenY: pt.y,
      button,
      buttons,
    };

    const fire = (Ctor, name, extra, overrideWhich) => {
      try {
        const ev = new Ctor(name, { ...common, ...extra });
        decorateMouseEvent(ev, pt, typeof overrideWhich === "number" ? overrideWhich : whichVal);
        el.dispatchEvent(ev);
      } catch {}
    };

    if (kind === "down") {
      if (typeof el.focus === "function" && el !== document.body && el !== document.documentElement) {
        try { el.focus({ preventScroll: true }); } catch {}
      } else {
        focusGameTarget();
      }
      fire(PointerEvent, "pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true });
      fire(MouseEvent, "mousedown", {});
      lastEvents.push({ ts: Date.now(), type: "mousedown", button, x: pt.x, y: pt.y });
      if (lastEvents.length > 40) lastEvents.shift();
    } else if (kind === "up") {
      fire(PointerEvent, "pointerup", { pointerId: 1, pointerType: "mouse", isPrimary: true });
      fire(MouseEvent, "mouseup", {});
      const shouldClick = button === 0 ? (opts.click !== false) : false;
      const shouldCtx = button === 2 ? (opts.contextmenu === true || (opts.contextmenu === undefined && opts.click !== false)) : false;
      if (shouldClick) fire(MouseEvent, "click", {}, 1);
      else if (shouldCtx) fire(MouseEvent, "contextmenu", {}, 3);
      lastEvents.push({ ts: Date.now(), type: "mouseup", button, x: pt.x, y: pt.y });
      if (lastEvents.length > 40) lastEvents.shift();
    }
  }

  function setDeviceMouseButton(deviceId, button, pressed, opts = {}) {
    const btn = Number(button);
    if (!Number.isFinite(btn) || btn < 0 || btn > 2) return;
    let devSet = heldMouseByDevice.get(deviceId);
    if (!devSet) {
      devSet = new Set();
      heldMouseByDevice.set(deviceId, devSet);
    }
    if (pressed) {
      if (devSet.has(btn)) return;
      devSet.add(btn);
      const next = (globalMouseCount.get(btn) || 0) + 1;
      globalMouseCount.set(btn, next);
      cursor.pressed = globalMouseCount.size > 0;
      if (cursor.visible) renderCursor();
      if (next === 1) dispatchSyntheticMouseButton("down", btn, opts);
    } else {
      if (!devSet.has(btn)) return;
      devSet.delete(btn);
      const next = Math.max(0, (globalMouseCount.get(btn) || 1) - 1);
      if (next === 0) {
        globalMouseCount.delete(btn);
        cursor.pressed = globalMouseCount.size > 0;
        if (cursor.visible) renderCursor();
        dispatchSyntheticMouseButton("up", btn, opts);
      } else {
        globalMouseCount.set(btn, next);
        cursor.pressed = globalMouseCount.size > 0;
        if (cursor.visible) renderCursor();
      }
    }
  }

  function releaseDeviceMouseButtons(deviceId) {
    const devSet = heldMouseByDevice.get(deviceId);
    if (!devSet) return;
    for (const btn of Array.from(devSet.values())) {
      setDeviceMouseButton(deviceId, btn, false, { click: false, contextmenu: false });
    }
    heldMouseByDevice.delete(deviceId);
  }

  function releaseDeviceKeys(deviceId) {
    const devMap = heldByDevice.get(deviceId);
    if (devMap) {
      for (const spec of Array.from(devMap.values())) {
        setDeviceKey(deviceId, spec, false);
      }
      heldByDevice.delete(deviceId);
    }
    releaseDeviceMouseButtons(deviceId);
  }

  function releaseAllKeys() {
    const allIds = new Set([...heldByDevice.keys(), ...heldMouseByDevice.keys()]);
    for (const devId of allIds) {
      releaseDeviceKeys(devId);
    }
  }

  // 4. Synthetic Pointer / Mouse / FPS Look Engine
  function dispatchFpsLook(dx, dy) {
    if (!dx && !dy) return;
    if (!virtualPointerLock.active && !cursor.visible) {
      enterVirtualPointerLock(findGameTarget());
    }
    const target = virtualPointerLock.target || findGameTarget() || document.body;
    const pt = getTargetCenterPoint(target);
    const buttons = activeMouseButtonsMask();
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: pt.x,
      clientY: pt.y,
      screenX: pt.x,
      screenY: pt.y,
      button: 0,
      buttons,
    };

    const decorateMove = (ev) => {
      try {
        Object.defineProperty(ev, "movementX", { get: () => dx });
        Object.defineProperty(ev, "movementY", { get: () => dy });
        Object.defineProperty(ev, "mozMovementX", { get: () => dx });
        Object.defineProperty(ev, "mozMovementY", { get: () => dy });
        Object.defineProperty(ev, "webkitMovementX", { get: () => dx });
        Object.defineProperty(ev, "webkitMovementY", { get: () => dy });
      } catch {}
      return ev;
    };

    const dispatchTarget = (target && target.isConnected) ? target : document;
    try {
      dispatchTarget.dispatchEvent(
        decorateMove(new PointerEvent("pointermove", { ...common, pointerId: 1, pointerType: "mouse", isPrimary: true }))
      );
    } catch {}
    try {
      dispatchTarget.dispatchEvent(decorateMove(new MouseEvent("mousemove", common)));
    } catch {}

    lastEvents.push({ ts: Date.now(), type: "fps_look", dx, dy });
    if (lastEvents.length > 40) lastEvents.shift();
  }

  function dispatchAimMove(target, x, y) {
    const cx = Math.max(0, Math.min(window.innerWidth - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(window.innerHeight - 1, Math.round(y)));
    const pt = { x: cx, y: cy };
    const el = (target && target.isConnected) ? target : (findGameTarget() || document.body || document);
    const buttons = activeMouseButtonsMask();
    const whichVal = (buttons & 1) ? 1 : (buttons & 2) ? 3 : (buttons & 4) ? 2 : 0;
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: cx,
      clientY: cy,
      screenX: cx,
      screenY: cy,
      button: 0,
      buttons,
    };
    const fireOn = (dest, Ctor, name, extra) => {
      try {
        const ev = new Ctor(name, { ...common, ...extra });
        decorateMouseEvent(ev, pt, whichVal);
        dest.dispatchEvent(ev);
      } catch {}
    };
    // Dispatching on connected game target bubbles straight to document (jQuery(document).mousemove + Touch pointermove)
    fireOn(el, PointerEvent, "pointermove", { pointerId: 1, pointerType: "mouse", isPrimary: true });
    fireOn(el, MouseEvent, "mousemove", {});
  }

  function dispatchPointerAt(kind, button = 0) {
    const x = Math.max(0, Math.min(window.innerWidth - 1, cursor.x));
    const y = Math.max(0, Math.min(window.innerHeight - 1, cursor.y));
    const pt = { x, y };
    let el = resolveDeepTargetAt(x, y);
    if (!el || !el.isConnected) el = findGameTarget() || document.body || document;
    if (!el) return;
    const buttons = activeMouseButtonsMask(cursor.pressed ? button : -1);
    const whichVal = kind === "move"
      ? ((buttons & 1) ? 1 : (buttons & 2) ? 3 : (buttons & 4) ? 2 : 0)
      : (button + 1);
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button,
      buttons,
    };

    const fire = (Ctor, name, extra) => {
      try {
        const ev = new Ctor(name, { ...common, ...extra });
        decorateMouseEvent(ev, pt, whichVal);
        el.dispatchEvent(ev);
      } catch {}
    };

    if (kind === "move") {
      fire(PointerEvent, "pointermove", { pointerId: 1, pointerType: "mouse", isPrimary: true });
      fire(MouseEvent, "mousemove", {});
    } else if (kind === "down") {
      if (typeof el.focus === "function") {
        try { el.focus({ preventScroll: true }); } catch {}
      }
      fire(PointerEvent, "pointerdown", { pointerId: 1, pointerType: "mouse", isPrimary: true });
      fire(MouseEvent, "mousedown", {});
    } else if (kind === "up") {
      fire(PointerEvent, "pointerup", { pointerId: 1, pointerType: "mouse", isPrimary: true });
      fire(MouseEvent, "mouseup", {});
    } else if (kind === "click") {
      fire(MouseEvent, "click", {});
    } else if (kind === "contextmenu") {
      fire(MouseEvent, "contextmenu", {});
    }
  }

  // 5. AirConsole SDK Lifecycle + Phase 1 Party / Split-Brain / Sabotage Engine
  if (typeof window.AirConsole !== "function") {
    console.warn("[AC Portal Bridge] AirConsole SDK not found.");
    return;
  }

  const FLIP_MAP = {
    left: "right",
    right: "left",
    up: "down",
    down: "up",
    gas: "brake",
    brake: "gas",
  };
  const FREEZE_ACTION_IDS = new Set([
    "jump", "attack", "skill", "skill1", "skill2",
    "ultimate", "assist", "drift", "hoverboard", "camera",
    "fire", "aim", "shoot", "reload", "interact", "sprint", "crouch", "boost", "action",
  ]);
  if (CFG.controllerLayout && Array.isArray(CFG.controllerLayout.buttons)) {
    for (const b of CFG.controllerLayout.buttons) {
      if (b && b.id) FREEZE_ACTION_IDS.add(b.id);
    }
  }

  const partyState = {
    chaosEnabled: true,
    splitBrainEnabled: true,
    seatOffset: 0,
  };
  const victimEffects = new Map(); // deviceId -> { flipUntil: 0, freezeUntil: 0 }

  function getVictimEffect(deviceId) {
    const eff = victimEffects.get(deviceId);
    const now = Date.now();
    return {
      flipped: Boolean(eff && eff.flipUntil > now),
      frozen: Boolean(eff && eff.freezeUntil > now),
      flipUntil: eff ? eff.flipUntil : 0,
      freezeUntil: eff ? eff.freezeUntil : 0,
    };
  }

  const ac = new window.AirConsole({
    orientation:
      CFG.orientation === "portrait"
        ? window.AirConsole.ORIENTATION_PORTRAIT
        : window.AirConsole.ORIENTATION_LANDSCAPE,
    silence_inactive_players: false,
  });

  function computeRoleRoster() {
    const ctrls = ac.getControllerDeviceIds();
    const masterId = ac.getMasterControllerDeviceId();
    const n = ctrls.length;
    const canSplit =
      MAX_PLAYERS === 1 &&
      Boolean(CFG.splitBrain && CFG.splitBrain.enabled && Array.isArray(CFG.splitBrain.roles) && CFG.splitBrain.roles.length >= 2) &&
      n >= 2;
    const splitActive = canSplit && Boolean(partyState.splitBrainEnabled);
    const effectiveMax = splitActive ? 2 : MAX_PLAYERS;
    const offset = n > 0 ? (((Number(partyState.seatOffset) || 0) % n) + n) % n : 0;

    const entries = ctrls.map((devId, rawIdx) => {
      const slot = n > 0 ? (((rawIdx - offset) % n) + n) % n : rawIdx;
      let role = "player";
      let splitRole = null;
      if (slot >= effectiveMax) {
        role = "spectator";
      } else if (splitActive) {
        role = slot === 0 ? "split_0" : "split_1";
        splitRole = CFG.splitBrain.roles[slot] || null;
      }
      const rawDev = ac.devices && ac.devices[devId];
      const avatar = rawDev && typeof rawDev.avatar === "string" ? rawDev.avatar : null;
      return {
        deviceId: devId,
        slot,
        role,
        splitRole,
        nickname: ac.getNickname(devId) || `Player ${slot + 1}`,
        color: PLAYER_COLORS[slot % PLAYER_COLORS.length],
        avatar,
        isMaster: devId === masterId,
      };
    });

    const activeTargets = entries
      .filter((e) => e.role !== "spectator")
      .sort((a, b) => a.slot - b.slot)
      .map((e) => ({
        deviceId: e.deviceId,
        slot: e.slot,
        nickname: e.nickname,
        color: e.color,
        avatar: e.avatar,
        role: e.role,
      }));

    return { entries, activeTargets, canSplit, splitActive, effectiveMax };
  }

  function getDeviceRoleInfo(deviceId) {
    const roster = computeRoleRoster();
    const found = roster.entries.find((e) => e.deviceId === deviceId);
    return {
      entry: found || null,
      roster,
    };
  }

  function broadcastBridgeState() {
    const { entries, activeTargets, canSplit, splitActive } = computeRoleRoster();
    const split0 = entries.find((e) => e.role === "split_0");
    const split1 = entries.find((e) => e.role === "split_1");
    const uiState = detectGameUiState();
    const gameMeta = detectGameMeta();

    for (const p of entries) {
      let partnerName = null;
      if (p.role === "split_0" && split1) partnerName = split1.nickname;
      if (p.role === "split_1" && split0) partnerName = split0.nickname;
      ac.message(p.deviceId, {
        type: "bridge_state",
        gameId: CFG.id || "",
        playerNumber: p.slot,
        role: p.role,
        splitRole: p.splitRole,
        partnerName,
        color: p.color,
        isMaster: p.isMaster,
        pointerVisible: cursor.visible && !cursor.aimOnly,
        gameUiState: uiState,
        gameMeta,
        totalPlayers: entries.length,
        activeTargets,
        chaosEnabled: partyState.chaosEnabled,
        splitBrainEnabled: splitActive,
        canToggleSplitBrain: canSplit,
        seatOffset: partyState.seatOffset,
      });
    }
  }

  function syncActivePlayers() {
    try {
      // Keep all connected phones unsilenced so Split-Brain P2 & Spectators receive bridge_state
      ac.setActivePlayers(Math.max(MAX_PLAYERS, 16));
    } catch {}
    broadcastBridgeState();
  }

  // Receive host-level Party Config & Input Sabotage directives from host-screen.html
  window.addEventListener("message", (evt) => {
    const msg = evt.data;
    if (!msg || typeof msg !== "object") return;

    if (msg.hostPartyBridge === "refresh_roster") {
      broadcastBridgeState();
      return;
    }

    if (msg.hostPartyBridge === "party_state") {
      const prevOffset = partyState.seatOffset;
      const prevSplit = partyState.splitBrainEnabled;
      if (typeof msg.chaosEnabled === "boolean") partyState.chaosEnabled = msg.chaosEnabled;
      if (typeof msg.splitBrainEnabled === "boolean") partyState.splitBrainEnabled = msg.splitBrainEnabled;
      if (typeof msg.seatOffset === "number") partyState.seatOffset = msg.seatOffset;
      if (prevOffset !== partyState.seatOffset || prevSplit !== partyState.splitBrainEnabled) {
        releaseAllKeys();
      }
      broadcastBridgeState();
      return;
    }

    if (msg.hostPartyBridge === "party_sabotage") {
      const targetId = Number(msg.targetDeviceId);
      const dur = Math.max(500, Number(msg.durationMs) || 4000);
      const expiresAt = Number(msg.expiresAt) || (Date.now() + dur);
      if (!targetId) return;
      const cur = victimEffects.get(targetId) || { flipUntil: 0, freezeUntil: 0 };
      if (msg.cardId === "flip_controls") {
        releaseDeviceKeys(targetId);
        cur.flipUntil = Math.max(cur.flipUntil, expiresAt);
        victimEffects.set(targetId, cur);
        setTimeout(() => {
          releaseDeviceKeys(targetId);
        }, Math.max(50, expiresAt - Date.now() + 20));
      } else if (msg.cardId === "freeze_action") {
        releaseDeviceKeys(targetId);
        cur.freezeUntil = Math.max(cur.freezeUntil, expiresAt);
        victimEffects.set(targetId, cur);
        setTimeout(() => {
          releaseDeviceKeys(targetId);
        }, Math.max(50, expiresAt - Date.now() + 20));
      }
    }
  });

  let lastGameUiState = null;
  let lastGameMetaSig = "";
  let autoNameSynced = false;
  let userEditedName = false;
  let activeQuickPlayRunId = 0;

  function maybeAutoSyncPlayerName() {
    if (!IS_ARENA_STICK || autoNameSynced || userEditedName) return false;
    const state = detectGameUiState();
    if (state !== "menu") return false;
    const inp = findC2NicknameInput();
    if (!inp) return false;
    const { activeTargets, entries } = computeRoleRoster();
    const primary = activeTargets[0] || entries[0];
    if (!primary) return false;
    const acNick = String(ac.getNickname(primary.deviceId) || "").trim();
    if (!acNick) return false;
    const curVal = String(inp.value || "").trim();
    const isDefault = !curVal || curVal === "Chiến Binh" || curVal === "Unnamed Warrior";
    autoNameSynced = true;
    if (isDefault) {
      return setC2Nickname(acNick);
    }
    return false;
  }

  function syncUiStateAndMeta(forceBroadcast) {
    const nextState = detectGameUiState();
    if (nextState === "menu") maybeAutoSyncPlayerName();
    const nextMeta = detectGameMeta();
    const nextMetaSig = nextMeta ? JSON.stringify(nextMeta) : "";
    if (forceBroadcast || (nextState && nextState !== lastGameUiState) || nextMetaSig !== lastGameMetaSig) {
      lastGameUiState = nextState;
      lastGameMetaSig = nextMetaSig;
      broadcastBridgeState();
    }
  }

  function scheduleUiSync() {
    setTimeout(() => syncUiStateAndMeta(false), 120);
    setTimeout(() => syncUiStateAndMeta(false), 400);
    setTimeout(() => syncUiStateAndMeta(false), 780);
  }

  function clickSharePlayAgain(onDone) {
    let attempts = 0;
    const step = () => {
      attempts++;
      const pt = findC2Instance("Share", "t65");
      if (pt && pt.sy >= 20 && pt.sy <= pt.canvasH - 10) {
        dispatchDirectCanvasTap(pt, "share_play_again", () => {
          scheduleUiSync();
          if (onDone) onDone(true);
        });
        return;
      }
      if (attempts < 12 && detectGameUiState() === "gameover") {
        setTimeout(step, 120);
      } else if (pt) {
        dispatchDirectCanvasTap(pt, "share_play_again", () => {
          scheduleUiSync();
          if (onDone) onDone(true);
        });
      } else if (onDone) {
        onDone(false);
      }
    };
    step();
  }

  function clickY8Offline(runId) {
    let y8Clicked = false;
    const tryConfirmY8 = () => {
      if (y8Clicked || runId !== activeQuickPlayRunId) return;
      const y8Pt = findC2Instance(
        "Y8",
        "t5",
        (i) => Array.isArray(i.instance_vars) && i.instance_vars[0] === "Offline"
      );
      if (y8Pt) {
        y8Clicked = true;
        dispatchDirectCanvasTap(y8Pt, "y8_offline", () => {
          scheduleUiSync();
          setTimeout(() => syncUiStateAndMeta(false), 1100);
        });
      } else {
        syncUiStateAndMeta(false);
      }
    };
    setTimeout(tryConfirmY8, 220);
    setTimeout(tryConfirmY8, 520);
    setTimeout(tryConfirmY8, 920);
    setTimeout(() => syncUiStateAndMeta(false), 1400);
  }

  function clickMenuPlayAndConfirm(runId) {
    let attempts = 0;
    const tryClickMenu = () => {
      if (runId !== activeQuickPlayRunId) return;
      attempts++;
      const st = detectGameUiState();
      if (st === "playing") {
        syncUiStateAndMeta(false);
        return;
      }
      if (st === "y8") {
        clickY8Offline(runId);
        return;
      }
      const pt = findC2Instance("Menu", "t5");
      if (pt && pt.inst && pt.inst.cur_frame === 0) {
        dispatchDirectCanvasTap(pt, "menu_play", () => {
          clickY8Offline(runId);
        });
        return;
      }
      if (attempts < 16 && (st === "menu" || st === "gameover")) {
        setTimeout(tryClickMenu, 180);
      } else if (pt) {
        dispatchDirectCanvasTap(pt, "menu_play", () => {
          clickY8Offline(runId);
        });
      }
    };
    tryClickMenu();
  }

  function handleArenaReconnect() {
    try {
      window.dispatchEvent(new Event("online"));
    } catch {}
    setTimeout(() => {
      if (detectGameUiState() === "disconnected") {
        try { window.location.reload(); } catch {}
      } else {
        syncUiStateAndMeta(true);
      }
    }, 650);
  }

  if (IS_ARENA_STICK) {
    setInterval(() => {
      syncUiStateAndMeta(false);
    }, 350);
  }

  ac.onReady = function () {
    if (cursor.visible) renderCursor();
    lastGameUiState = detectGameUiState();
    maybeAutoSyncPlayerName();
    const m = detectGameMeta();
    lastGameMetaSig = m ? JSON.stringify(m) : "";
    syncActivePlayers();
    // Request current host party state immediately on boot
    try {
      window.parent.postMessage({ hostPartyRequest: "sync_state" }, "*");
    } catch {}
  };

  ac.onConnect = function () {
    maybeAutoSyncPlayerName();
    syncActivePlayers();
  };

  ac.onDisconnect = function (deviceId) {
    releaseDeviceKeys(deviceId);
    victimEffects.delete(deviceId);
    if (cursor.ownerDeviceId === deviceId && cursor.pressed) {
      cursor.pressed = globalMouseCount.size > 0;
      renderCursor();
    }
    syncActivePlayers();
  };

  ac.onPause = function () {
    releaseAllKeys();
    exitVirtualPointerLock();
  };

  ac.onResume = function () {
    focusGameTarget();
  };

  ac.onMessage = function (from, data) {
    if (!data || typeof data !== "object") return;
    const masterId = ac.getMasterControllerDeviceId();

    // Deterministic handshake: whenever a controller iframe boots, re-send role/split/spectator state
    if (data.type === "bridge_hello") {
      maybeAutoSyncPlayerName();
      broadcastBridgeState();
      return;
    }

    // Master-only Navigate Home shortcut (always allowed regardless of seat rotation)
    if (data.type === "nav_home") {
      if (from === masterId) {
        releaseAllKeys();
        exitVirtualPointerLock();
        ac.navigateHome();
      }
      return;
    }

    const { entry } = getDeviceRoleInfo(from);
    if (!entry) return;

    // Spectators never emit gameplay inputs (they interact via Spectator Sabotage Deck)
    if (entry.role === "spectator") return;

    const eff = getVictimEffect(from);
    const isSplit = entry.role === "split_0" || entry.role === "split_1";
    const splitRole = entry.splitRole;

    // FPS relative camera look (movementX/Y + virtual Pointer Lock)
    if (data.type === "fps_look") {
      let dx = Number(data.dx) || 0;
      let dy = Number(data.dy) || 0;
      if (eff.flipped) {
        dx = -dx;
        dy = -dy;
      }
      if (cursor.visible) {
        cursor.visible = false;
        renderCursor();
      }
      dispatchFpsLook(dx, dy);
      return;
    }

    // 1-tap Play / Play Again / Reconnect trigger for Menu-driven Arena games (EvoWars C2 + Y8 Offline auto-confirm)
    if (data.type === "quick_play") {
      releaseDeviceMouseButtons(from);
      const runId = ++activeQuickPlayRunId;
      const st = detectGameUiState();
      if (st === "disconnected") {
        handleArenaReconnect();
        return;
      }
      if (st === "y8") {
        const y8Pt = findC2Instance(
          "Y8",
          "t5",
          (i) => Array.isArray(i.instance_vars) && i.instance_vars[0] === "Offline"
        );
        if (y8Pt) {
          dispatchDirectCanvasTap(y8Pt, "y8_offline", () => {
            scheduleUiSync();
            setTimeout(() => syncUiStateAndMeta(false), 1100);
          });
          return;
        }
      }
      if (st === "gameover") {
        clickSharePlayAgain((ok) => {
          if (ok) {
            setTimeout(() => clickMenuPlayAndConfirm(runId), 350);
          }
        });
        return;
      }
      if (st === "menu") {
        clickMenuPlayAndConfirm(runId);
        return;
      }
      // Fallback for generic Arena games
      const fallbackPt = findC2QuickPlayPoint();
      dispatchDirectCanvasTap(fallbackPt, "quick_play_fallback", () => {
        clickY8Offline(runId);
      });
      return;
    }

    // Complete 1-tap screen-aware Arena UI actions (Menu, Evolutions, Credits, Share, Y8, Disconnected, Nickname)
    if (data.type === "arena_action") {
      const action = String(data.action || "");
      if (!action) return;
      activeQuickPlayRunId++;
      releaseDeviceMouseButtons(from);
      const st = detectGameUiState();

      if (action === "set_name") {
        userEditedName = true;
        if (setC2Nickname(data.name)) {
          lastEvents.push({ ts: Date.now(), type: "arena_action", action: "set_name", name: String(data.name || "").trim().slice(0, 15) });
          if (lastEvents.length > 40) lastEvents.shift();
          syncUiStateAndMeta(true);
        }
        return;
      }

      if (action === "reconnect") {
        handleArenaReconnect();
        return;
      }

      if (action === "toggle_sfx") {
        const pt = findC2Instance("Menu", "t98");
        if (pt) {
          dispatchDirectCanvasTap(pt, "toggle_sfx", () => {
            setTimeout(() => syncUiStateAndMeta(true), 90);
            setTimeout(() => syncUiStateAndMeta(false), 260);
          });
        }
        return;
      }

      if (action === "toggle_music") {
        const pt = findC2Instance("Menu", "t99");
        if (pt) {
          dispatchDirectCanvasTap(pt, "toggle_music", () => {
            setTimeout(() => syncUiStateAndMeta(true), 90);
            setTimeout(() => syncUiStateAndMeta(false), 260);
          });
        }
        return;
      }

      if (action === "evolutions") {
        const openEvoFromMenu = () => {
          let tries = 0;
          const step = () => {
            tries++;
            const pt = findC2Instance("Menu", "t3");
            if (pt) {
              dispatchDirectCanvasTap(pt, "evolutions", () => scheduleUiSync());
              return;
            }
            if (tries < 10) setTimeout(step, 160);
          };
          step();
        };
        if (st === "gameover") {
          clickSharePlayAgain((ok) => {
            if (ok) setTimeout(openEvoFromMenu, 350);
          });
        } else if (st === "credits") {
          const closePt = findC2Instance("Credits", "t34");
          if (closePt) {
            dispatchDirectCanvasTap(closePt, "credits_close", () => setTimeout(openEvoFromMenu, 250));
          }
        } else {
          openEvoFromMenu();
        }
        return;
      }

      if (action === "back") {
        if (st === "evolutions") {
          const closeX = findC2Instance("EvolutionsHUD", "t9");
          if (closeX) {
            dispatchDirectCanvasTap(closeX, "evolutions_back", () => scheduleUiSync());
          }
        } else if (st === "credits") {
          const closeBtn = findC2Instance("Credits", "t34");
          if (closeBtn) {
            dispatchDirectCanvasTap(closeBtn, "credits_back", () => scheduleUiSync());
          }
        } else if (st === "gameover") {
          clickSharePlayAgain();
        } else if (st === "y8") {
          // Y8 layer has no back button; Offline starts immediately
          const y8Off = findC2Instance("Y8", "t5", (i) => Array.isArray(i.instance_vars) && i.instance_vars[0] === "Offline");
          if (y8Off) {
            dispatchDirectCanvasTap(y8Off, "y8_offline", () => scheduleUiSync());
          }
        }
        return;
      }

      if (action === "evo_prev" || action === "evo_scroll_up") {
        const upPt = findC2Instance(
          "EvolutionsHUD",
          "t97",
          (i) => (Array.isArray(i.instance_vars) && i.instance_vars[0] === "EvolutionsUp") || (i.cur_animation && i.cur_animation.name === "Up")
        );
        if (upPt && upPt.inst && Number(upPt.inst.opacity) > 0.5) {
          dispatchDirectCanvasTap(upPt, "evo_scroll_up", () => {
            setTimeout(() => syncUiStateAndMeta(true), 180);
            setTimeout(() => syncUiStateAndMeta(false), 680);
          });
        }
        return;
      }

      if (action === "evo_next" || action === "evo_scroll_down") {
        const downPt = findC2Instance(
          "EvolutionsHUD",
          "t97",
          (i) => (Array.isArray(i.instance_vars) && i.instance_vars[0] === "EvolutionsDown") || (i.cur_animation && i.cur_animation.name === "Down")
        );
        if (downPt && downPt.inst && Number(downPt.inst.opacity) > 0.5) {
          dispatchDirectCanvasTap(downPt, "evo_scroll_down", () => {
            setTimeout(() => syncUiStateAndMeta(true), 180);
            setTimeout(() => syncUiStateAndMeta(false), 680);
          });
        }
        return;
      }

      if (action === "y8_online") {
        const y8On = findC2Instance(
          "Y8",
          "t5",
          (i) => Array.isArray(i.instance_vars) && i.instance_vars[0] === "Online"
        );
        if (y8On) {
          dispatchDirectCanvasTap(y8On, "y8_online", () => scheduleUiSync());
        }
        return;
      }

      return;
    }

    // Virtual Pointer controls (Master in gamepad/racing/fps/billiards menu mode, or active player / Split-Brain role in trackpad games)
    if (data.type === "pointer_toggle") {
      if (from === masterId || CFG.controllerTemplate === "trackpad" || CFG.controllerTemplate === "fps" || IS_BILLIARDS) {
        const enableMenuCursor = Boolean(data.enabled);
        if (IS_ARENA_STICK) {
          cursor.visible = true;
          cursor.aimOnly = !enableMenuCursor;
        } else {
          cursor.visible = enableMenuCursor;
          cursor.aimOnly = false;
        }
        cursor.ownerDeviceId = from;
        if (enableMenuCursor) {
          exitVirtualPointerLock();
        } else {
          releaseDeviceMouseButtons(from);
          cursor.pressed = globalMouseCount.size > 0;
        }
        renderCursor();
        broadcastBridgeState();
      }
      return;
    }

    if (data.type === "pointer_aim") {
      if (isSplit && splitRole && splitRole.pointerOnly === "click") return;
      cursor.visible = true;
      if (IS_ARENA_STICK) cursor.aimOnly = true;
      cursor.ownerDeviceId = from;
      let nx = Number(data.nx) || 0;
      let ny = Number(data.ny) || 0;
      if (!Number.isFinite(nx)) nx = 0;
      if (!Number.isFinite(ny)) ny = 0;
      if (eff.flipped) {
        nx = -nx;
        ny = -ny;
      }
      const target = findGameTarget();
      const center = getTargetCenterPoint(target);
      const rect = target && typeof target.getBoundingClientRect === "function"
        ? target.getBoundingClientRect()
        : null;
      const vw = (rect && rect.width > 0) ? rect.width : window.innerWidth;
      const vh = (rect && rect.height > 0) ? rect.height : window.innerHeight;
      const mag = Math.hypot(nx, ny);
      if (mag > 0.05) {
        if (mag > 1) {
          nx /= mag;
          ny /= mag;
        }
        const radius = Math.round(0.32 * Math.min(vw, vh));
        cursor.x = Math.max(0, Math.min(window.innerWidth - 1, Math.round(center.x + nx * radius)));
        cursor.y = Math.max(0, Math.min(window.innerHeight - 1, Math.round(center.y + ny * radius)));
      } else {
        cursor.x = center.x;
        cursor.y = center.y;
      }
      renderCursor();
      dispatchAimMove(target, cursor.x, cursor.y);
      lastEvents.push({
        ts: Date.now(),
        type: "pointer_aim",
        nx: Number(nx.toFixed(3)),
        ny: Number(ny.toFixed(3)),
        x: cursor.x,
        y: cursor.y,
      });
      if (lastEvents.length > 40) lastEvents.shift();
      return;
    }

    if (data.type === "pointer_move") {
      if (isSplit && splitRole && splitRole.pointerOnly === "click") return;
      cursor.visible = true;
      cursor.aimOnly = false;
      cursor.ownerDeviceId = from;
      let dx = Number(data.dx) || 0;
      let dy = Number(data.dy) || 0;
      if (eff.flipped) {
        dx = -dx;
        dy = -dy;
      }
      cursor.x = Math.max(0, Math.min(window.innerWidth - 1, cursor.x + dx));
      cursor.y = Math.max(0, Math.min(window.innerHeight - 1, cursor.y + dy));
      renderCursor();
      dispatchPointerAt("move", 0);
      return;
    }

    if (data.type === "pointer_down") {
      if (isSplit && splitRole && splitRole.pointerOnly === "move") return;
      if (eff.frozen) return;
      cursor.visible = true;
      cursor.ownerDeviceId = from;
      const btn = Number(data.button) || 0;
      setDeviceMouseButton(from, btn, true);
      return;
    }

    if (data.type === "pointer_up") {
      if (isSplit && splitRole && splitRole.pointerOnly === "move") return;
      const btn = Number(data.button) || 0;
      const emitClick = data.click !== false && !eff.frozen;
      setDeviceMouseButton(from, btn, false, {
        click: btn === 0 ? emitClick : false,
        contextmenu: btn === 2 ? (data.click === true && !eff.frozen) : false,
      });
      return;
    }

    if (data.type === "pointer_click") {
      if (isSplit && splitRole && splitRole.pointerOnly === "move") return;
      if (eff.frozen) return;
      cursor.visible = true;
      cursor.ownerDeviceId = from;
      const btn = Number(data.button) || 0;
      dispatchPointerAt("move", 0);
      setDeviceMouseButton(from, btn, true);
      setTimeout(() => {
        setDeviceMouseButton(from, btn, false, {
          click: btn === 0,
          contextmenu: btn === 2,
        });
      }, 65);
      return;
    }

    // Dedicated 3consoi-8ballpool (Billiards) Bridge Adapter
    if (IS_BILLIARDS && typeof data.type === "string" && data.type.startsWith("pool_")) {
      handlePoolMessage(from, entry, masterId, data);
      return;
    }

    // Keyboard & mouse-button press/release or pulse tap
    if (data.type === "btn" || data.type === "tap") {
      if (!KEY_MAPS.length && CFG.controllerTemplate !== "fps") return;
      let btnId = String(data.id || "");
      if (!btnId) return;

      // Enforce Split-Brain ownership before mapping
      if (isSplit && splitRole && Array.isArray(splitRole.inputs)) {
        if (!splitRole.inputs.includes(btnId)) return;
      }

      // Freeze Action sabotage blocks pressing action buttons (always allow releases!)
      const isPress = data.type === "tap" || Boolean(data.pressed);
      if (eff.frozen && isPress && FREEZE_ACTION_IDS.has(btnId)) {
        return;
      }

      // Flip Controls sabotage swaps directions / gas-brake
      if (eff.flipped && FLIP_MAP[btnId]) {
        btnId = FLIP_MAP[btnId];
      }

      // Split-Brain roles both drive KEY_MAPS[0]; multi-player games use entry.slot
      const map = isSplit || KEY_MAPS.length === 1
        ? KEY_MAPS[0]
        : KEY_MAPS[Math.min(entry.slot, KEY_MAPS.length - 1)];
      let spec = map && map[btnId];
      if (!spec && CFG.controllerTemplate === "fps") {
        if (btnId === "fire") spec = { mouseButton: 0 };
        else if (btnId === "aim") spec = { mouseButton: 2 };
      }
      if (!spec) return;

      if (typeof spec.mouseButton === "number") {
        if (data.type === "tap") {
          setDeviceMouseButton(from, spec.mouseButton, true);
          setTimeout(() => setDeviceMouseButton(from, spec.mouseButton, false), 85);
        } else {
          setDeviceMouseButton(from, spec.mouseButton, Boolean(data.pressed));
        }
        return;
      }

      if (data.type === "tap") {
        setDeviceKey(from, spec, true);
        setTimeout(() => setDeviceKey(from, spec, false), 85);
      } else {
        setDeviceKey(from, spec, Boolean(data.pressed));
      }
    }
  };

  // 6. Dedicated 3consoi-8ballpool (Billiards) Screen Bridge Adapter
  let poolLastSig = "";
  let poolLastMatchCfg = { mode: "bots", botDifficulty: "medium", tableSize: "7ft" };
  let poolTargetCycleIdx = 0;
  let poolLangSynced = false;
  let poolPowerPreviewing = false;

  function poolNormalizeAngle(a) {
    let r = a;
    while (r > Math.PI) r -= Math.PI * 2;
    while (r < -Math.PI) r += Math.PI * 2;
    return r;
  }

  function poolWorldToClient(wx, wy) {
    const canvas = document.getElementById("pool-canvas") || findGameTarget();
    if (!canvas || typeof canvas.getBoundingClientRect !== "function") return null;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width || 0));
    const h = Math.max(120, Math.floor(rect.height || 0));
    const TABLE_W = 2.0;
    const TABLE_H = 1.0;
    const FRAME_PAD = 0.134;
    const GUTTER_GAP = 0.004;
    const GUTTER_W = 0.114;
    const totalTableW = TABLE_W + FRAME_PAD * 2;
    const totalTableH = TABLE_H + FRAME_PAD * 2;
    if (w >= h) {
      const padX = Math.max(8, w * 0.012);
      const padY = Math.max(6, h * 0.012);
      const totalWorldW = totalTableW + GUTTER_GAP + GUTTER_W;
      const scale = Math.max(40, Math.min((w - padX * 2) / totalWorldW, (h - padY * 2) / totalTableH));
      const leftEdge = (w - totalWorldW * scale) * 0.5;
      const originX = leftEdge + FRAME_PAD * scale;
      const originY = (h - TABLE_H * scale) * 0.5;
      return {
        canvas,
        x: rect.left + originX + wx * scale,
        y: rect.top + originY + wy * scale,
      };
    }
    const padX = Math.max(8, w * 0.02);
    const padY = Math.max(8, h * 0.02);
    const scale = Math.max(40, Math.min((w - padX * 2) / totalTableH, (h - padY * 2) / totalTableW));
    const bedCenterX = w * 0.5;
    const bedCenterY = h * 0.5;
    return {
      canvas,
      x: rect.left + bedCenterX + (wy - TABLE_H * 0.5) * scale,
      y: rect.top + bedCenterY - (wx - TABLE_W * 0.5) * scale,
    };
  }

  function poolAimToAngle(targetAngle) {
    const api = window.__POOL_DEBUG__;
    if (!api) return false;
    const st = api.getState();
    if (!st || st.view !== "game" || st.phase !== "aiming") return false;
    const cue = Array.isArray(st.balls) ? st.balls.find((b) => b.id === 0 && !b.pocketed) : null;
    if (!cue) return false;
    const ang = poolNormalizeAngle(targetAngle);
    const wx = cue.x + Math.cos(ang) * 0.32;
    const wy = cue.y + Math.sin(ang) * 0.32;
    const pt = poolWorldToClient(wx, wy);
    if (!pt || !pt.canvas) return false;
    const common = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: pt.x,
      clientY: pt.y,
      screenX: pt.x,
      screenY: pt.y,
      button: 0,
      pointerId: 41,
      pointerType: "mouse",
      isPrimary: true,
    };
    try {
      pt.canvas.dispatchEvent(new PointerEvent("pointerdown", { ...common, buttons: 1 }));
      pt.canvas.dispatchEvent(new PointerEvent("pointerup", { ...common, buttons: 0 }));
      return true;
    } catch {
      return false;
    }
  }

  function poolDetectTvModal() {
    const modalRoot = document.getElementById("modal-root");
    if (modalRoot && !modalRoot.classList.contains("hidden") && modalRoot.children.length > 0) {
      const titleEl = modalRoot.querySelector(".modal-title, h1, h2, h3");
      const title = (titleEl && titleEl.textContent ? titleEl.textContent : "Dialog").trim().slice(0, 48);
      const confirmBtn = modalRoot.querySelector(
        "[data-confirm], .btn-confirm, .modal-actions .danger-btn, .modal-actions .primary-btn, .modal-footer .danger-btn"
      );
      const isResults = Boolean(modalRoot.querySelector(".results-modal, [data-action='rematch'], #btn-rematch"));
      return {
        kind: isResults ? "results" : "modal",
        title,
        hasConfirm: Boolean(confirmBtn && !isResults),
      };
    }
    const musicDrawer = document.getElementById("music-drawer");
    if (musicDrawer && (musicDrawer.classList.contains("open") || musicDrawer.classList.contains("visible"))) {
      return { kind: "music", title: "Music Playlist", hasConfirm: false };
    }
    const openPop = document.querySelector(".popover-menu:not(.hidden), .settings-popover:not(.hidden), .volume-popover:not(.hidden)");
    if (openPop) {
      return { kind: "popover", title: "Settings / Audio", hasConfirm: false };
    }
    return null;
  }

  function poolCloseTvModal() {
    const api = window.__POOL_DEBUG__;
    const musicDrawer = document.getElementById("music-drawer");
    if (musicDrawer && (musicDrawer.classList.contains("open") || musicDrawer.classList.contains("visible"))) {
      if (api && typeof api.openMusicDrawer === "function") api.openMusicDrawer(false);
      else musicDrawer.classList.remove("open", "visible");
    }
    const modalRoot = document.getElementById("modal-root");
    if (modalRoot && !modalRoot.classList.contains("hidden")) {
      const closeBtn = modalRoot.querySelector(
        ".modal-close, .close-btn, [data-modal-close], [data-action='close'], [data-action='cancel'], .modal-actions .secondary-btn"
      );
      if (closeBtn && typeof closeBtn.click === "function") closeBtn.click();
      else modalRoot.click();
    }
    document.querySelectorAll(".popover-menu:not(.hidden), .settings-popover:not(.hidden), .volume-popover:not(.hidden)").forEach((el) => {
      el.classList.add("hidden");
    });
  }

  function poolConfirmTvModal() {
    const modalRoot = document.getElementById("modal-root");
    if (!modalRoot || modalRoot.classList.contains("hidden")) return;
    const confirmBtn = modalRoot.querySelector(
      "[data-confirm], .btn-confirm, .modal-actions .danger-btn, .modal-actions .primary-btn, .modal-footer .danger-btn"
    );
    if (confirmBtn && typeof confirmBtn.click === "function") confirmBtn.click();
  }

  function poolComputeLegalTargets(st) {
    if (!st || !st.matchState || !Array.isArray(st.balls)) return [];
    const ms = st.matchState;
    const group = Array.isArray(ms.playerGroups) ? ms.playerGroups[ms.activePlayer] : null;
    const alive = st.balls.filter((b) => b.id > 0 && !b.pocketed);
    if (!alive.length) return [];
    if (ms.breakShot || !group) {
      return alive.filter((b) => b.id !== 8).map((b) => b.id);
    }
    const own = alive.filter((b) => (group === "solids" ? (b.id >= 1 && b.id <= 7) : (b.id >= 9 && b.id <= 15)));
    if (own.length) return own.map((b) => b.id);
    return alive.filter((b) => b.id === 8).map((b) => b.id);
  }

  function poolBuildSnapshot() {
    const api = window.__POOL_DEBUG__;
    if (!api || typeof api.getState !== "function") {
      return { ready: false, view: "loading" };
    }
    if (!poolLangSynced && typeof api.setLanguage === "function") {
      poolLangSynced = true;
      try {
        const lang = (new URLSearchParams(location.search).get("lang") || localStorage.getItem("ac_lang") || "").toUpperCase();
        if (lang === "VI" || lang === "EN") api.setLanguage(lang);
      } catch {}
    }
    const st = api.getState();
    const ms = st.matchState || null;
    const foulEl = document.getElementById("foul-banner");
    const foulText = foulEl && !foulEl.classList.contains("hidden") ? (foulEl.textContent || "").trim().slice(0, 90) : "";
    const statusEl = document.getElementById("status-banner");
    const statusText = statusEl && !statusEl.classList.contains("hidden") ? (statusEl.textContent || "").trim().slice(0, 90) : "";
    const legalTargets = poolComputeLegalTargets(st);
    const tvModal = poolDetectTvModal();
    return {
      ready: true,
      view: st.view || "menu",
      phase: st.phase || "menu",
      mode: ms ? (ms.mode || poolLastMatchCfg.mode) : poolLastMatchCfg.mode,
      tableSize: ms ? (ms.tableSize || poolLastMatchCfg.tableSize) : poolLastMatchCfg.tableSize,
      botDifficulty: ms ? (ms.botDifficulty || poolLastMatchCfg.botDifficulty) : poolLastMatchCfg.botDifficulty,
      activePlayer: ms ? Number(ms.activePlayer || 0) : 0,
      playerNames: ms && Array.isArray(ms.playerNames) ? ms.playerNames : [],
      playerGroups: ms && Array.isArray(ms.playerGroups) ? ms.playerGroups : [null, null],
      turnTimeLeft: ms && typeof ms.turnTimeLeft === "number" ? Math.max(0, Math.ceil(ms.turnTimeLeft)) : 30,
      breakShot: Boolean(ms && ms.breakShot),
      ballInHand: Boolean(ms && ms.ballInHand),
      behindHeadString: Boolean(ms && ms.behindHeadString),
      callShotRequired: Boolean(ms && ms.callShotState && ms.callShotState.required),
      callShotState: ms && ms.callShotState ? {
        required: Boolean(ms.callShotState.required),
        ballId: ms.callShotState.ballId ?? null,
        pocketId: ms.callShotState.pocketId ?? null,
      } : null,
      legalTargets,
      aimAngle: Number((st.aimAngle || 0).toFixed(3)),
      power01: Number((st.power01 || 0).toFixed(2)),
      spinX: Number((st.spinX || 0).toFixed(2)),
      spinY: Number((st.spinY || 0).toFixed(2)),
      hintsRemaining: Number(st.hintsRemaining || 0),
      winner: ms && ms.winner !== undefined && ms.winner !== null ? ms.winner : null,
      winReason: ms && ms.winReason ? String(ms.winReason) : "",
      foulText,
      statusText,
      musicPlaying: Boolean(st.music && st.music.playing),
      xmasEnabled: Boolean(st.store && st.store.settings && st.store.settings.xmasEffects),
      tvModal,
    };
  }

  function broadcastPoolState(force) {
    if (!IS_BILLIARDS) return;
    const snap = poolBuildSnapshot();
    const sig = JSON.stringify(snap);
    if (!force && sig === poolLastSig) return;
    poolLastSig = sig;
    const { entries } = computeRoleRoster();
    for (const p of entries) {
      ac.message(p.deviceId, {
        type: "pool_state",
        slot: p.slot,
        isMaster: p.isMaster,
        role: p.role,
        totalPlayers: entries.length,
        state: snap,
      });
    }
  }

  function poolCanControlTurn(entry, snap) {
    if (!snap || snap.view !== "game") return false;
    if (snap.phase !== "aiming" && snap.phase !== "countdown") return false;
    if (snap.mode === "bots") {
      return entry.slot === 0 && snap.activePlayer === 0;
    }
    if (snap.mode === "practice") {
      return entry.slot === 0;
    }
    // 1v1 local multiplayer: P1 controls player 0, P2 controls player 1 (if only 1 phone connected, P1 can play both)
    const { entries } = computeRoleRoster();
    const activePlayers = entries.filter((e) => e.role !== "spectator");
    if (activePlayers.length <= 1) return entry.slot === 0;
    return entry.slot === snap.activePlayer;
  }

  function poolDispatchPowerBar(power01, release) {
    const bar = document.getElementById("power-bar");
    if (!bar || typeof bar.getBoundingClientRect !== "function") return;
    const r = bar.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const cx = r.left + r.width * 0.5;
    const cy = r.top + Math.max(0.02, Math.min(0.98, power01)) * r.height;
    const base = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, pointerId: 42, pointerType: "mouse", isPrimary: true };
    try {
      if (release) {
        if (poolPowerPreviewing) {
          bar.dispatchEvent(new PointerEvent("pointercancel", { ...base, buttons: 0 }));
          poolPowerPreviewing = false;
        }
        return;
      }
      if (!poolPowerPreviewing) {
        poolPowerPreviewing = true;
        bar.dispatchEvent(new PointerEvent("pointerdown", { ...base, clientY: r.top + 4, buttons: 1 }));
      }
      bar.dispatchEvent(new PointerEvent("pointermove", { ...base, buttons: 1 }));
    } catch {}
  }

  function handlePoolMessage(from, entry, masterId, data) {
    const api = window.__POOL_DEBUG__;
    const isMaster = from === masterId;
    if (data.type === "pool_sync") {
      broadcastPoolState(true);
      return;
    }
    if (!api) return;

    if (data.type === "pool_close_tv_modal") {
      if (isMaster) {
        poolCloseTvModal();
        setTimeout(() => broadcastPoolState(true), 80);
      }
      return;
    }
    if (data.type === "pool_confirm_tv_modal") {
      if (isMaster) {
        poolConfirmTvModal();
        setTimeout(() => broadcastPoolState(true), 120);
      }
      return;
    }
    if (data.type === "pool_toggle_music") {
      if (isMaster) {
        const cur = api.getState();
        if (cur && cur.music && cur.music.playing) api.pauseMusic();
        else api.playMusic();
        setTimeout(() => broadcastPoolState(true), 80);
      }
      return;
    }
    if (data.type === "pool_next_track") {
      if (isMaster && typeof api.nextTrack === "function") {
        api.nextTrack();
        setTimeout(() => broadcastPoolState(true), 80);
      }
      return;
    }
    if (data.type === "pool_toggle_xmas") {
      if (isMaster && typeof api.setXmasEffects === "function") {
        const cur = api.getState();
        const next = !(cur && cur.store && cur.store.settings && cur.store.settings.xmasEffects);
        api.setXmasEffects(next);
        setTimeout(() => broadcastPoolState(true), 80);
      }
      return;
    }
    if (data.type === "pool_start_match" || data.type === "pool_rematch") {
      if (!isMaster) return;
      const { entries } = computeRoleRoster();
      const p1 = entries.find((e) => e.slot === 0);
      const p2 = entries.find((e) => e.slot === 1);
      const mode = data.type === "pool_rematch"
        ? poolLastMatchCfg.mode
        : (["local", "bots", "practice"].includes(data.mode) ? data.mode : "bots");
      const botDifficulty = data.type === "pool_rematch"
        ? poolLastMatchCfg.botDifficulty
        : (["easy", "medium", "hard", "pro"].includes(data.botDifficulty) ? data.botDifficulty : "medium");
      const tableSize = data.type === "pool_rematch"
        ? poolLastMatchCfg.tableSize
        : (data.tableSize === "9ft" ? "9ft" : "7ft");
      poolLastMatchCfg = { mode, botDifficulty, tableSize };
      poolCloseTvModal();
      api.startMatch({
        mode,
        botDifficulty,
        tableSize,
        player1Name: (p1 && p1.nickname) || "Player 1",
        player2Name: mode === "local" ? ((p2 && p2.nickname) || "Player 2") : undefined,
      });
      setTimeout(() => broadcastPoolState(true), 120);
      return;
    }
    if (data.type === "pool_menu") {
      if (isMaster) {
        poolDispatchPowerBar(0, true);
        poolCloseTvModal();
        api.goToMenu();
        setTimeout(() => broadcastPoolState(true), 120);
      }
      return;
    }

    const snap = poolBuildSnapshot();
    if (!poolCanControlTurn(entry, snap)) return;

    if (data.type === "pool_aim_delta") {
      const delta = Number(data.delta) || 0;
      if (!Number.isFinite(delta) || Math.abs(delta) < 0.0001) return;
      const st = api.getState();
      const curAngle = Number(st && st.aimAngle) || 0;
      poolAimToAngle(curAngle + delta);
      return;
    }
    if (data.type === "pool_next_target") {
      const st = api.getState();
      const cue = Array.isArray(st && st.balls) ? st.balls.find((b) => b.id === 0 && !b.pocketed) : null;
      const targets = poolComputeLegalTargets(st);
      if (!cue || !targets.length) return;
      poolTargetCycleIdx = (poolTargetCycleIdx + 1) % targets.length;
      const ball = st.balls.find((b) => b.id === targets[poolTargetCycleIdx]);
      if (ball) {
        poolAimToAngle(Math.atan2(ball.y - cue.y, ball.x - cue.x));
        broadcastPoolState(true);
      }
      return;
    }
    if (data.type === "pool_place_cue") {
      const st = api.getState();
      const cue = Array.isArray(st && st.balls) ? st.balls.find((b) => b.id === 0) : null;
      if (!cue) return;
      const dx = Number(data.dx) || 0;
      const dy = Number(data.dy) || 0;
      api.placeCueBall(cue.x + dx, cue.y + dy);
      return;
    }
    if (data.type === "pool_spin") {
      const sx = Math.max(-0.78, Math.min(0.78, Number(data.sx) || 0));
      const sy = Math.max(-0.78, Math.min(0.78, Number(data.sy) || 0));
      api.setSpin(sx, sy);
      return;
    }
    if (data.type === "pool_power_preview") {
      const p = Math.max(0, Math.min(1, Number(data.power) || 0));
      poolDispatchPowerBar(p, p <= 0.01);
      return;
    }
    if (data.type === "pool_shoot") {
      const p = Math.max(0.08, Math.min(1, Number(data.power) || 0));
      poolDispatchPowerBar(0, true);
      const st = api.getState();
      api.shoot(Number(st && st.aimAngle) || 0, p, Number(st && st.spinX) || 0, Number(st && st.spinY) || 0);
      setTimeout(() => broadcastPoolState(true), 120);
      return;
    }
    if (data.type === "pool_call_shot") {
      const bId = Number(data.ballId);
      const pId = Number(data.pocketId);
      if (Number.isFinite(bId) && Number.isFinite(pId)) {
        api.callShot(bId, pId);
        setTimeout(() => broadcastPoolState(true), 80);
      }
      return;
    }
    if (data.type === "pool_hint") {
      emitKey("keydown", { key: "h", code: "KeyH", keyCode: 72 });
      setTimeout(() => {
        emitKey("keyup", { key: "h", code: "KeyH", keyCode: 72 });
        broadcastPoolState(true);
      }, 60);
      return;
    }
    if (data.type === "pool_forfeit") {
      poolDispatchPowerBar(0, true);
      api.forfeit();
      setTimeout(() => broadcastPoolState(true), 150);
      return;
    }
  }

  if (IS_BILLIARDS) {
    // Guard Element.prototype.setPointerCapture/releasePointerCapture for synthetic PointerEvents on #power-bar / #pool-canvas
    try {
      const origSetPC = Element.prototype.setPointerCapture;
      const origRelPC = Element.prototype.releasePointerCapture;
      if (typeof origSetPC === "function") {
        Element.prototype.setPointerCapture = function (id) {
          try { return origSetPC.call(this, id); } catch { return undefined; }
        };
      }
      if (typeof origRelPC === "function") {
        Element.prototype.releasePointerCapture = function (id) {
          try { return origRelPC.call(this, id); } catch { return undefined; }
        };
      }
    } catch {}
    setInterval(() => broadcastPoolState(false), 200);
  }

  // Expose live state for inspection & automated E2E verification
  window.__AC_PORTAL_BRIDGE__ = {
    config: CFG,
    airconsole: ac,
    cursor,
    getHeldKeys: () => Array.from(globalKeyCount.keys()),
    getHeldMouseButtons: () => Array.from(globalMouseCount.keys()),
    getPointerLockState: () => ({
      active: virtualPointerLock.active,
      targetTag: virtualPointerLock.target ? virtualPointerLock.target.tagName : null,
    }),
    getLastEvents: () => lastEvents.slice(-20),
    getGameUiState: () => detectGameUiState(),
    getGameMeta: () => detectGameMeta(),
    getPoolState: () => (IS_BILLIARDS ? poolBuildSnapshot() : null),
    getPartyState: () => ({
      ...partyState,
      roster: computeRoleRoster().entries,
      effects: Array.from(victimEffects.entries()),
    }),
  };
})();
