/**
 * PartyFX — TV-Side Viral Party Overlay Engine for AirConsole Host
 * - Live Emoji Cannon physics overlay (Lobby + Native Games + Portal Games)
 * - Zero-asset Web Audio API synthesized comedic soundboard (respects TV mute)
 * - TV Visual Sabotage Overlays: Ink Splat, Screen Quake, Fog Blind, Target Alert Banners
 */
(function (global) {
  "use strict";

  const EMOJI_PRESETS = {
    laugh:  { icon: "😂", en: "Haha!",       vi: "Haha!",         sfx: "laugh" },
    fire:   { icon: "🔥", en: "On Fire!",    vi: "Cháy quá!",     sfx: "airhorn" },
    tomato: { icon: "🍅", en: "Boo!",        vi: "Cà chua!",      sfx: "splat" },
    clap:   { icon: "👏", en: "GG!",         vi: "Vỗ tay!",       sfx: "clap" },
    skull:  { icon: "💀", en: "No way!",     vi: "Ảo thật đấy!",  sfx: "wah" },
    sos:    { icon: "🆘", en: "Help!",       vi: "Cứu tôi!",      sfx: "alert" },
    shock:  { icon: "😱", en: "Whoa!",       vi: "Hú hồn!",       sfx: "shock" },
    crown:  { icon: "👑", en: "MVP!",        vi: "Đỉnh nóc!",     sfx: "fanfare" },
  };

  const CARD_META = {
    ink_splat:     { icon: "🦑", en: "INK SPLAT",     vi: "NÉM MỰC",         color: "#a855f7" },
    screen_quake:  { icon: "🌋", en: "SCREEN QUAKE",  vi: "ĐỘNG ĐẤT",        color: "#f97316" },
    fog_blind:     { icon: "🌫️", en: "FOG BLIND",     vi: "SƯƠNG MÙ",        color: "#38bdf8" },
    flip_controls: { icon: "🌀", en: "FLIP CONTROLS", vi: "ĐẢO NGƯỢC PHÍM",  color: "#c084fc" },
    freeze_action: { icon: "🧊", en: "FREEZE ACTION", vi: "ĐÓNG BĂNG NÚT",   color: "#22d3ee" },
  };

  let layerEl = null;
  let emojiRoot = null;
  let fxRoot = null;
  let bannerRoot = null;
  let targetShakeEl = null;
  let getMutedFn = () => false;
  let getLangFn = () => "en";
  let audioCtx = null;
  let activeEmojiCount = 0;
  let activeInkTimers = [];
  let activeFogTimer = null;
  let activeQuakeTimer = null;
  const stats = { emojisSpawned: 0, sabotagesTriggered: 0, cheersSpawned: 0 };

  function injectStyles() {
    if (document.getElementById("party-fx-styles")) return;
    const style = document.createElement("style");
    style.id = "party-fx-styles";
    style.textContent = `
      #party-fx-layer {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        z-index: 35;
      }
      #party-fx-emojis, #party-fx-sabotage {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
      }
      #party-fx-banners {
        position: absolute;
        top: 14px;
        left: 50%;
        transform: translateX(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
        z-index: 42;
        pointer-events: none;
        width: min(92%, 620px);
      }
      .party-emoji-bullet {
        position: absolute;
        bottom: -24px;
        left: var(--x, 50%);
        display: inline-flex;
        flex-direction: column;
        align-items: center;
        gap: 3px;
        will-change: transform, opacity;
        animation: partyEmojiArc 2.45s cubic-bezier(0.18, 0.72, 0.28, 1) forwards;
      }
      .party-emoji-glyph {
        font-size: clamp(38px, 4.4vw, 58px);
        line-height: 1;
        filter: drop-shadow(0 6px 12px rgba(0,0,0,0.45));
      }
      .party-emoji-tag {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 10px;
        border-radius: 999px;
        background: rgba(16, 18, 24, 0.88);
        border: 1.5px solid var(--tag-color, #35c255);
        color: #ffffff;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
        font-size: 12.5px;
        font-weight: 800;
        white-space: nowrap;
        box-shadow: 0 4px 14px rgba(0,0,0,0.45);
      }
      .party-emoji-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--tag-color, #35c255);
      }
      @keyframes partyEmojiArc {
        0%   { transform: translate3d(-50%, 0, 0) scale(0.4) rotate(-8deg); opacity: 0; }
        12%  { transform: translate3d(calc(-50% + var(--drift-mid, 12px)), -26vh, 0) scale(1.18) rotate(6deg); opacity: 1; }
        65%  { transform: translate3d(calc(-50% + var(--drift-end, 24px)), -64vh, 0) scale(1.02) rotate(-4deg); opacity: 1; }
        100% { transform: translate3d(calc(-50% + var(--drift-end, 24px)), -82vh, 0) scale(0.84) rotate(8deg); opacity: 0; }
      }

      /* TV Alert Banners */
      .party-fx-banner {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 9px 18px;
        border-radius: 999px;
        background: rgba(14, 17, 24, 0.92);
        border: 2px solid var(--banner-color, #a855f7);
        color: #ffffff;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
        font-size: 14.5px;
        font-weight: 800;
        letter-spacing: 0.01em;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55), 0 0 18px color-mix(in srgb, var(--banner-color, #a855f7) 40%, transparent);
        animation: partyBannerIn 0.24s cubic-bezier(0.2, 0.9, 0.3, 1.15);
      }
      .party-fx-banner.leaving {
        opacity: 0;
        transform: translateY(-10px) scale(0.95);
        transition: opacity 0.25s ease, transform 0.25s ease;
      }
      @keyframes partyBannerIn {
        0% { opacity: 0; transform: translateY(-16px) scale(0.88); }
        100% { opacity: 1; transform: translateY(0) scale(1); }
      }

      /* Ink Splat Sabotage */
      .fx-ink-blot {
        position: absolute;
        width: var(--size, 220px);
        height: var(--size, 220px);
        left: var(--left, 50%);
        top: var(--top, 50%);
        transform: translate(-50%, -50%) rotate(var(--rot, 0deg)) scale(0.15);
        opacity: 0;
        filter: drop-shadow(0 8px 18px rgba(0,0,0,0.5));
        animation: partyInkPop 0.22s cubic-bezier(0.2, 1.2, 0.4, 1) forwards;
      }
      .fx-ink-blot.fading {
        opacity: 0 !important;
        transform: translate(-50%, -32%) rotate(var(--rot, 0deg)) scale(0.96) !important;
        transition: opacity 0.85s ease, transform 0.85s ease;
      }
      @keyframes partyInkPop {
        0%   { opacity: 0; transform: translate(-50%, -50%) rotate(var(--rot, 0deg)) scale(0.15); }
        100% { opacity: 0.94; transform: translate(-50%, -50%) rotate(var(--rot, 0deg)) scale(1); }
      }

      /* Fog Blind Sabotage */
      .fx-fog-overlay {
        position: absolute;
        inset: 0;
        backdrop-filter: blur(11px) saturate(0.5);
        -webkit-backdrop-filter: blur(11px) saturate(0.5);
        background: radial-gradient(circle 160px at var(--fx-x, 50%) var(--fx-y, 50%), rgba(15, 23, 42, 0.04) 0%, rgba(15, 23, 42, 0.88) 72%, rgba(8, 12, 22, 0.96) 100%);
        opacity: 0;
        transition: opacity 0.35s ease;
        animation: partyFogDrift 3.6s ease-in-out infinite alternate;
      }
      .fx-fog-overlay.active { opacity: 1; }
      @keyframes partyFogDrift {
        0%   { background-position: 0% 0%; transform: scale(1.02) translate(-12px, -6px); }
        100% { background-position: 100% 100%; transform: scale(1.04) translate(14px, 8px); }
      }

      /* Screen Quake Sabotage */
      .party-fx-quake {
        animation: partyQuakeShake 0.14s linear infinite !important;
      }
      @keyframes partyQuakeShake {
        0%   { transform: translate3d(0, 0, 0) rotate(0deg); }
        20%  { transform: translate3d(-11px, 7px, 0) rotate(-0.9deg); }
        40%  { transform: translate3d(10px, -8px, 0) rotate(0.9deg); }
        60%  { transform: translate3d(-9px, -6px, 0) rotate(-0.7deg); }
        80%  { transform: translate3d(9px, 8px, 0) rotate(0.8deg); }
        100% { transform: translate3d(0, 0, 0) rotate(0deg); }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureAudio() {
    if (getMutedFn()) return null;
    const Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      try { audioCtx = new Ctx(); } catch { return null; }
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx.state === "running" ? audioCtx : null;
  }

  function playSynthSfx(kind) {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (freqStart, freqEnd, dur, type = "sine", gainPeak = 0.12, delay = 0) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + delay);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + delay + dur);
      }
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    };

    try {
      if (kind === "laugh") {
        tone(520, 680, 0.09, "triangle", 0.10, 0);
        tone(580, 760, 0.09, "triangle", 0.10, 0.1);
        tone(640, 860, 0.12, "triangle", 0.11, 0.2);
      } else if (kind === "airhorn") {
        tone(440, 445, 0.32, "sawtooth", 0.08, 0);
        tone(554, 560, 0.32, "sawtooth", 0.07, 0);
      } else if (kind === "splat") {
        tone(220, 65, 0.18, "sawtooth", 0.14, 0);
        tone(140, 50, 0.22, "triangle", 0.11, 0.04);
      } else if (kind === "clap") {
        tone(900, 320, 0.06, "square", 0.06, 0);
        tone(950, 360, 0.06, "square", 0.06, 0.09);
        tone(1020, 380, 0.08, "square", 0.07, 0.18);
      } else if (kind === "wah") {
        tone(392, 370, 0.18, "sawtooth", 0.08, 0);
        tone(349, 311, 0.26, "sawtooth", 0.08, 0.18);
      } else if (kind === "alert") {
        tone(880, 880, 0.1, "square", 0.07, 0);
        tone(660, 660, 0.12, "square", 0.07, 0.11);
      } else if (kind === "shock") {
        tone(300, 920, 0.22, "sine", 0.12, 0);
      } else if (kind === "fanfare" || kind === "cheer") {
        tone(523, 523, 0.1, "triangle", 0.11, 0);
        tone(659, 659, 0.1, "triangle", 0.11, 0.09);
        tone(784, 1046, 0.22, "triangle", 0.13, 0.18);
      } else if (kind === "quake") {
        tone(95, 42, 0.45, "sawtooth", 0.15, 0);
        tone(75, 38, 0.45, "triangle", 0.14, 0.25);
      } else if (kind === "flip") {
        tone(680, 220, 0.16, "sine", 0.12, 0);
        tone(220, 740, 0.2, "sine", 0.12, 0.15);
      } else if (kind === "freeze") {
        tone(1240, 1760, 0.12, "sine", 0.09, 0);
        tone(1568, 2093, 0.18, "triangle", 0.09, 0.08);
      } else if (kind === "fog") {
        tone(280, 160, 0.35, "sine", 0.08, 0);
      }
    } catch {}
  }

  function showBanner(text, color, durationMs = 2800) {
    if (!bannerRoot) return;
    const el = document.createElement("div");
    el.className = "party-fx-banner";
    el.style.setProperty("--banner-color", color || "#a855f7");
    el.textContent = text;
    bannerRoot.appendChild(el);
    while (bannerRoot.children.length > 3) {
      bannerRoot.firstElementChild.remove();
    }
    setTimeout(() => {
      el.classList.add("leaving");
      setTimeout(() => el.remove(), 260);
    }, Math.max(900, durationMs));
  }

  function makeInkSvg(fill) {
    return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
      <path fill="${fill}" d="M98,22 C116,14 134,36 146,44 C162,54 185,55 184,76 C183,95 162,102 166,122 C170,141 182,162 162,172 C143,182 128,159 111,164 C94,169 86,192 66,184 C47,176 54,151 42,138 C28,123 12,119 16,98 C20,78 44,77 52,61 C61,44 76,32 98,22 Z"/>
      <circle cx="32" cy="44" r="11" fill="${fill}"/>
      <circle cx="176" cy="36" r="8" fill="${fill}"/>
      <circle cx="164" cy="186" r="7" fill="${fill}"/>
      <ellipse cx="102" cy="84" rx="18" ry="10" fill="rgba(255,255,255,0.14)" transform="rotate(-18 102 84)"/>
    </svg>`;
  }

  function init(opts = {}) {
    injectStyles();
    const container = opts.container || document.getElementById("stage") || document.body;
    targetShakeEl = opts.shakeTarget || document.getElementById("game-frame") || container;
    if (typeof opts.isMuted === "function") getMutedFn = opts.isMuted;
    if (typeof opts.getLang === "function") getLangFn = opts.getLang;

    if (layerEl) layerEl.remove();
    layerEl = document.createElement("div");
    layerEl.id = "party-fx-layer";
    layerEl.setAttribute("aria-hidden", "true");

    fxRoot = document.createElement("div");
    fxRoot.id = "party-fx-sabotage";
    emojiRoot = document.createElement("div");
    emojiRoot.id = "party-fx-emojis";
    bannerRoot = document.createElement("div");
    bannerRoot.id = "party-fx-banners";

    layerEl.appendChild(fxRoot);
    layerEl.appendChild(emojiRoot);
    layerEl.appendChild(bannerRoot);
    container.appendChild(layerEl);

    // Unlock audio context smoothly on first TV click/keypress
    const unlock = () => {
      ensureAudio();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
  }

  function spawnEmoji({ presetId, nickname, color, avatar }) {
    if (!emojiRoot) return;
    const preset = EMOJI_PRESETS[presetId] || EMOJI_PRESETS.laugh;
    if (activeEmojiCount >= 24 && emojiRoot.firstElementChild) {
      emojiRoot.firstElementChild.remove();
      activeEmojiCount = Math.max(0, activeEmojiCount - 1);
    }

    const lang = getLangFn() === "vi" ? "vi" : "en";
    const el = document.createElement("div");
    el.className = "party-emoji-bullet";
    el.dataset.preset = presetId;
    const xPct = 14 + Math.random() * 72;
    const driftMid = (Math.random() - 0.5) * 70;
    const driftEnd = driftMid + (Math.random() - 0.5) * 90;
    el.style.setProperty("--x", `${xPct.toFixed(1)}%`);
    el.style.setProperty("--drift-mid", `${driftMid.toFixed(0)}px`);
    el.style.setProperty("--drift-end", `${driftEnd.toFixed(0)}px`);
    el.style.setProperty("--tag-color", color || "#35c255");

    const glyph = document.createElement("div");
    glyph.className = "party-emoji-glyph";
    glyph.textContent = preset.icon;

    const tag = document.createElement("div");
    tag.className = "party-emoji-tag";
    if (avatar && global.ACAvatarStudio && global.ACAvatarStudio.isSafeAvatar(avatar)) {
      const avWrap = document.createElement("span");
      avWrap.innerHTML = global.ACAvatarStudio.createAvatarHtml({ avatar, nickname, color, size: 22 });
      if (avWrap.firstElementChild) tag.appendChild(avWrap.firstElementChild);
    } else {
      const dot = document.createElement("span");
      dot.className = "party-emoji-dot";
      tag.appendChild(dot);
    }
    const label = document.createElement("span");
    label.textContent = `${nickname || "Player"}: ${preset[lang]}`;
    tag.appendChild(label);

    el.appendChild(glyph);
    el.appendChild(tag);
    emojiRoot.appendChild(el);
    activeEmojiCount++;
    stats.emojisSpawned++;
    playSynthSfx(preset.sfx);

    setTimeout(() => {
      if (el.parentNode) el.remove();
      activeEmojiCount = Math.max(0, activeEmojiCount - 1);
    }, 2550);
  }

  function spawnCheer({ fromName, targetName, color }) {
    if (!bannerRoot) return;
    const isVi = getLangFn() === "vi";
    const msg = isVi
      ? `📣 ${fromName} cổ vũ hết mình cho ${targetName}! (+25% ⚡)`
      : `📣 ${fromName} is cheering for ${targetName}! (+25% ⚡)`;
    stats.cheersSpawned++;
    playSynthSfx("cheer");
    showBanner(msg, color || "#35c255", 2600);
  }

  function triggerSabotage({ cardId, fromName, targetName, durationMs }) {
    if (!fxRoot) return;
    const meta = CARD_META[cardId];
    if (!meta) return;
    const isVi = getLangFn() === "vi";
    const dur = Math.max(1500, Number(durationMs) || 4000);
    const secs = (dur / 1000).toFixed(1).replace(/\.0$/, "");
    stats.sabotagesTriggered++;

    if (cardId === "ink_splat") {
      playSynthSfx("splat");
      const positions = [
        { l: 24, t: 30, s: 210 },
        { l: 52, t: 44, s: 255 },
        { l: 74, t: 32, s: 220 },
        { l: 38, t: 66, s: 195 },
        { l: 64, t: 64, s: 205 },
      ];
      const fills = ["#1a102b", "#2a0d47", "#111827", "#3b0764", "#18181b"];
      const blots = positions.map((p, idx) => {
        const b = document.createElement("div");
        b.className = "fx-ink-blot";
        b.style.setProperty("--left", `${p.l + (Math.random() - 0.5) * 10}%`);
        b.style.setProperty("--top", `${p.t + (Math.random() - 0.5) * 10}%`);
        b.style.setProperty("--size", `${p.s}px`);
        b.style.setProperty("--rot", `${Math.round(Math.random() * 360)}deg`);
        b.innerHTML = makeInkSvg(fills[idx % fills.length]);
        fxRoot.appendChild(b);
        return b;
      });
      const fadeTimer = setTimeout(() => {
        blots.forEach((b) => b.classList.add("fading"));
        setTimeout(() => blots.forEach((b) => b.remove()), 900);
      }, Math.max(800, dur - 800));
      activeInkTimers.push(fadeTimer);

      showBanner(
        isVi ? `🦑 ${fromName} vừa NÉM MỰC lên TV! (${secs}s)` : `🦑 ${fromName} threw INK SPLAT on TV! (${secs}s)`,
        meta.color,
        2800
      );
      return;
    }

    if (cardId === "screen_quake") {
      playSynthSfx("quake");
      if (targetShakeEl) {
        targetShakeEl.classList.add("party-fx-quake");
        clearTimeout(activeQuakeTimer);
        activeQuakeTimer = setTimeout(() => {
          targetShakeEl.classList.remove("party-fx-quake");
        }, dur);
      }
      showBanner(
        isVi ? `🌋 ${fromName} kích hoạt ĐỘNG ĐẤT! (${secs}s)` : `🌋 ${fromName} triggered SCREEN QUAKE! (${secs}s)`,
        meta.color,
        2800
      );
      return;
    }

    if (cardId === "fog_blind") {
      playSynthSfx("fog");
      let fog = fxRoot.querySelector(".fx-fog-overlay");
      if (!fog) {
        fog = document.createElement("div");
        fog.className = "fx-fog-overlay";
        fxRoot.appendChild(fog);
        requestAnimationFrame(() => fog.classList.add("active"));
      }
      clearTimeout(activeFogTimer);
      activeFogTimer = setTimeout(() => {
        if (!fog) return;
        fog.classList.remove("active");
        setTimeout(() => fog.remove(), 380);
      }, dur);
      showBanner(
        isVi ? `🌫️ ${fromName} thả SƯƠNG MÙ che màn hình! (${secs}s)` : `🌫️ ${fromName} summoned FOG BLIND! (${secs}s)`,
        meta.color,
        2800
      );
      return;
    }

    if (cardId === "flip_controls") {
      playSynthSfx("flip");
      showBanner(
        isVi
          ? `🌀 ${fromName} ĐẢO NGƯỢC PHÍM của ${targetName || "Player"}! (${secs}s)`
          : `🌀 ${fromName} FLIPPED ${targetName || "Player"}'s controls! (${secs}s)`,
        meta.color,
        dur
      );
      return;
    }

    if (cardId === "freeze_action") {
      playSynthSfx("freeze");
      showBanner(
        isVi
          ? `🧊 ${fromName} ĐÓNG BĂNG nút của ${targetName || "Player"}! (${secs}s)`
          : `🧊 ${fromName} FROZE ${targetName || "Player"}'s buttons! (${secs}s)`,
        meta.color,
        dur
      );
    }
  }

  function clearAllSabotage() {
    for (const t of activeInkTimers) clearTimeout(t);
    activeInkTimers = [];
    clearTimeout(activeFogTimer);
    clearTimeout(activeQuakeTimer);
    if (targetShakeEl) targetShakeEl.classList.remove("party-fx-quake");
    if (fxRoot) fxRoot.innerHTML = "";
  }

  global.PartyFX = {
    EMOJI_PRESETS,
    CARD_META,
    init,
    spawnEmoji,
    spawnCheer,
    triggerSabotage,
    clearAllSabotage,
    getStats: () => ({ ...stats, activeEmojiCount }),
  };
})(window);
