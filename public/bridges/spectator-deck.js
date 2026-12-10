/**
 * SpectatorDeck — Reusable Chaos Director UI for Spectators
 * Mounted inside portal controllers (gamepad/racing/trackpad) when role === "spectator"
 * AND inside host-controller.html modal when spectating native AirConsole games.
 */
(function (global) {
  "use strict";

  const CARDS = [
    { id: "ink_splat",     icon: "🦑", cost: 35, needsTarget: false, color: "#a855f7", en: "Ink Splat",     vi: "Ném Mực",       descEn: "Splash TV 5s",    descVi: "Phủ mực TV 5s" },
    { id: "screen_quake",  icon: "🌋", cost: 35, needsTarget: false, color: "#f97316", en: "Screen Quake",  vi: "Động Đất",      descEn: "Shake TV 3.5s",   descVi: "Rung lắc 3.5s" },
    { id: "fog_blind",     icon: "🌫️", cost: 45, needsTarget: false, color: "#38bdf8", en: "Fog Blind",     vi: "Sương Mù",      descEn: "Blur edges 5s",   descVi: "Mờ màn hình 5s" },
    { id: "flip_controls", icon: "🌀", cost: 60, needsTarget: true,  color: "#c084fc", en: "Flip Keys",     vi: "Đảo Phím",      descEn: "Swap dirs 5s",    descVi: "Đảo nút 5s" },
    { id: "freeze_action", icon: "🧊", cost: 50, needsTarget: true,  color: "#22d3ee", en: "Freeze Btn",    vi: "Đóng Băng",     descEn: "Lock action 2.5s",descVi: "Khóa nút 2.5s" },
  ];

  const STICKER_MAP = {
    fox:     { glyph: "🦊", bg: "linear-gradient(135deg, #f97316, #ea580c)" },
    cat:     { glyph: "🐱", bg: "linear-gradient(135deg, #f59e0b, #d97706)" },
    panda:   { glyph: "🐼", bg: "linear-gradient(135deg, #475569, #1e293b)" },
    frog:    { glyph: "🐸", bg: "linear-gradient(135deg, #22c55e, #15803d)" },
    lion:    { glyph: "🦁", bg: "linear-gradient(135deg, #eab308, #b45309)" },
    monkey:  { glyph: "🐵", bg: "linear-gradient(135deg, #a16207, #713f12)" },
    robot:   { glyph: "🤖", bg: "linear-gradient(135deg, #06b6d4, #0369a1)" },
    alien:   { glyph: "👽", bg: "linear-gradient(135deg, #84cc16, #15803d)" },
    ghost:   { glyph: "👻", bg: "linear-gradient(135deg, #8b5cf6, #5b21b6)" },
    dino:    { glyph: "🦖", bg: "linear-gradient(135deg, #10b981, #047857)" },
    unicorn: { glyph: "🦄", bg: "linear-gradient(135deg, #ec4899, #9333ea)" },
    flame:   { glyph: "🔥", bg: "linear-gradient(135deg, #ef4444, #f97316)" },
  };
  const DATA_IMG_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

  function buildTargetAvatarEl(avatar, color) {
    if (!avatar || typeof avatar !== "string") return null;
    const badge = document.createElement("span");
    badge.className = "sd-target-avatar";
    Object.assign(badge.style, {
      display: "inline-grid",
      placeItems: "center",
      width: "20px",
      height: "20px",
      borderRadius: "50%",
      overflow: "hidden",
      flexShrink: "0",
      background: color || "#437505",
      border: "1.5px solid rgba(255,255,255,0.28)",
      fontSize: "12px",
      lineHeight: "1",
    });
    if (avatar.startsWith("sticker:")) {
      const s = STICKER_MAP[avatar.slice(8)];
      if (!s) return null;
      badge.style.background = s.bg;
      badge.textContent = s.glyph;
      return badge;
    }
    if (avatar.length <= 12288 && DATA_IMG_RE.test(avatar)) {
      const img = document.createElement("img");
      img.src = avatar;
      img.alt = "";
      Object.assign(img.style, { width: "100%", height: "100%", objectFit: "cover", display: "block" });
      badge.appendChild(img);
      return badge;
    }
    return null;
  }

  function injectStyles() {
    if (document.getElementById("spectator-deck-styles")) return;
    const style = document.createElement("style");
    style.id = "spectator-deck-styles";
    style.textContent = `
      .sd-wrap {
        width: 100%; height: 100%;
        background: radial-gradient(circle at 50% 0%, #2a1d3d 0%, #19191f 68%);
        color: #ffffff;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
        display: flex; flex-direction: column;
        padding: 10px max(14px, env(safe-area-inset-right, 0px)) max(12px, env(safe-area-inset-bottom, 0px)) max(14px, env(safe-area-inset-left, 0px));
        gap: 10px;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        touch-action: pan-y;
        overscroll-behavior: contain;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
        box-sizing: border-box;
      }
      .sd-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
        flex-shrink: 0;
      }
      .native-chaos-modal .sd-head {
        padding-right: 46px;
      }
      .sd-badge {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 4px 11px; border-radius: 999px;
        background: linear-gradient(135deg, #9333ea, #ec4899);
        font-size: 12px; font-weight: 900; letter-spacing: 0.04em;
        box-shadow: 0 3px 12px rgba(147, 51, 234, 0.45);
        white-space: nowrap; flex-shrink: 0;
      }
      .sd-energy-box {
        display: flex; align-items: center; gap: 8px; flex: 1; min-width: 140px; max-width: 280px;
      }
      .sd-energy-track {
        flex: 1; height: 12px; border-radius: 999px;
        background: rgba(255,255,255,0.12); overflow: hidden;
        border: 1px solid rgba(255,255,255,0.16);
      }
      .sd-energy-fill {
        height: 100%; width: 50%;
        background: linear-gradient(90deg, #facc15, #f97316, #ec4899);
        border-radius: 999px;
        transition: width 0.12s linear;
      }
      .sd-energy-text {
        font-size: 13px; font-weight: 900; color: #fde047; min-width: 66px; text-align: right; white-space: nowrap;
      }
      .sd-targets {
        display: flex; align-items: center; gap: 7px; flex-wrap: wrap;
        flex-shrink: 0;
      }
      .sd-targets-lbl {
        font-size: 11.5px; font-weight: 800; color: #b4b4c4; text-transform: uppercase; letter-spacing: 0.05em;
        white-space: nowrap; flex-shrink: 0;
      }
      .sd-target-chip {
        border: 1.5px solid rgba(255,255,255,0.18);
        background: #2b2b34; color: #ffffff;
        border-radius: 999px; padding: 5px 11px;
        font-size: 12px; font-weight: 800; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        white-space: nowrap; flex-shrink: 0;
      }
      .sd-target-chip.selected {
        background: #35c255; color: #07140a; border-color: #7bf094;
      }
      .sd-cheer-btn {
        margin-left: auto;
        border: 0; border-radius: 999px; padding: 6px 12px;
        background: #3b3b48; color: #fde047;
        font-size: 12px; font-weight: 800; cursor: pointer;
        box-shadow: 0 3px 0 #1f1f27;
        white-space: nowrap; flex-shrink: 0;
      }
      .sd-cheer-btn.cheering {
        background: #f59e0b; color: #1a0f00;
      }
      .sd-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
        gap: 9px;
        flex: 1;
        min-height: 0;
        align-content: start;
      }
      .sd-card {
        position: relative;
        border: 1.5px solid color-mix(in srgb, var(--c) 60%, transparent);
        border-radius: 16px;
        background: linear-gradient(180deg, rgba(46, 46, 58, 0.96), rgba(30, 30, 38, 0.98));
        color: #ffffff;
        padding: 20px 8px 9px;
        display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
        cursor: pointer;
        box-shadow: 0 5px 0 rgba(0,0,0,0.45);
        transition: transform 0.07s ease, opacity 0.15s ease, filter 0.15s ease;
        min-height: 86px;
        min-width: 0;
      }
      .sd-card:active:not(:disabled) {
        transform: translateY(3px);
        box-shadow: 0 2px 0 rgba(0,0,0,0.45);
        filter: brightness(1.18);
      }
      .sd-card:disabled {
        opacity: 0.42; cursor: not-allowed; filter: grayscale(0.35);
      }
      .sd-card-icon { font-size: 25px; line-height: 1; }
      .sd-card-name { font-size: 12.5px; font-weight: 900; text-align: center; line-height: 1.15; }
      .sd-card-desc { font-size: 10.5px; color: #b7b7c6; text-align: center; line-height: 1.15; }
      .sd-card-cost {
        position: absolute; top: 5px; right: 6px;
        padding: 2px 6px; border-radius: 999px;
        background: rgba(0,0,0,0.6); color: #fde047;
        font-size: 10px; font-weight: 900;
        line-height: 1.1;
      }
      .sd-notice {
        font-size: 12px; font-weight: 700; color: #fca5a5;
        text-align: center; min-height: 16px; flex-shrink: 0;
      }
      @media (max-height: 440px) {
        .sd-wrap {
          padding: 6px max(10px, env(safe-area-inset-right, 0px)) max(6px, env(safe-area-inset-bottom, 0px)) max(10px, env(safe-area-inset-left, 0px));
          gap: 6px;
        }
        .sd-head { flex-wrap: nowrap; gap: 8px; }
        .sd-badge { padding: 3px 9px; font-size: 11px; }
        .sd-energy-box { min-width: 110px; max-width: 240px; }
        .sd-energy-track { height: 10px; }
        .sd-energy-text { font-size: 12px; min-width: 58px; }
        .sd-targets {
          flex-wrap: nowrap;
          overflow-x: auto;
          touch-action: pan-x;
          scrollbar-width: none;
          gap: 6px;
          padding-bottom: 1px;
        }
        .sd-targets::-webkit-scrollbar { display: none; }
        .sd-target-chip { padding: 4px 9px; font-size: 11.5px; }
        .sd-cheer-btn { padding: 5px 10px; font-size: 11.5px; }
        .sd-card { min-height: 68px; padding: 18px 6px 7px; gap: 2px; border-radius: 13px; box-shadow: 0 4px 0 rgba(0,0,0,0.45); }
        .sd-card-icon { font-size: 20px; }
        .sd-card-name { font-size: 11.5px; }
        .sd-card-desc { font-size: 9.5px; }
        .sd-card-cost { top: 4px; right: 5px; font-size: 9.5px; padding: 1px 5px; }
        .sd-notice { font-size: 11px; min-height: 14px; }
      }
      @media (min-width: 500px) and (max-height: 440px) {
        .sd-grid {
          grid-template-columns: none;
          grid-auto-flow: column;
          grid-auto-columns: minmax(0, 1fr);
          gap: 7px;
          align-content: stretch;
          align-items: stretch;
        }
        .sd-card { max-height: 136px; }
      }
    `;
    document.head.appendChild(style);
  }

  function mount(container, opts = {}) {
    injectStyles();
    const isVi = Boolean(opts.isVi);
    const state = {
      energy: 50,
      maxEnergy: 100,
      regenPerSec: 10,
      lastTick: Date.now(),
      chaosEnabled: true,
      targets: [],
      selectedTargetId: null,
      cheeredTargetId: null,
      nativeOnly: Boolean(opts.nativeOnly),
    };

    container.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "sd-wrap";
    wrap.innerHTML = `
      <div class="sd-head">
        <span class="sd-badge">${isVi ? "🎭 KHÁN GIẢ PHÁ ĐÁM" : "🎭 CHAOS DIRECTOR"}</span>
        <div class="sd-energy-box">
          <div class="sd-energy-track"><div class="sd-energy-fill" id="sd-fill"></div></div>
          <span class="sd-energy-text" id="sd-energy-text">⚡ 50/100</span>
        </div>
      </div>
      <div class="sd-targets" id="sd-targets"></div>
      <div class="sd-grid" id="sd-grid"></div>
      <div class="sd-notice" id="sd-notice"></div>
    `;
    container.appendChild(wrap);

    const fillEl = wrap.querySelector("#sd-fill");
    const energyTextEl = wrap.querySelector("#sd-energy-text");
    const targetsEl = wrap.querySelector("#sd-targets");
    const gridEl = wrap.querySelector("#sd-grid");
    const noticeEl = wrap.querySelector("#sd-notice");
    let noticeTimer = null;

    function showNotice(msg, isOk = false) {
      clearTimeout(noticeTimer);
      noticeEl.textContent = msg || "";
      noticeEl.style.color = isOk ? "#86efac" : "#fca5a5";
      if (msg) {
        noticeTimer = setTimeout(() => { noticeEl.textContent = ""; }, 2600);
      }
    }

    const cardButtons = new Map();
    for (const c of CARDS) {
      if (state.nativeOnly && c.needsTarget) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sd-card";
      btn.dataset.cardId = c.id;
      btn.style.setProperty("--c", c.color);
      btn.innerHTML = `
        <span class="sd-card-cost">${c.cost}⚡</span>
        <span class="sd-card-icon">${c.icon}</span>
        <span class="sd-card-name">${isVi ? c.vi : c.en}</span>
        <span class="sd-card-desc">${isVi ? c.descVi : c.descEn}</span>
      `;
      btn.addEventListener("click", () => {
        if (!state.chaosEnabled) {
          showNotice(isVi ? "Chủ phòng đang tắt Chế độ Phá Đám." : "Chaos Mode is turned OFF by Master.");
          return;
        }
        if (state.energy < c.cost) {
          showNotice(isVi ? `Cần ${c.cost}⚡ năng lượng!` : `Needs ${c.cost}⚡ energy!`);
          return;
        }
        const targetId = c.needsTarget ? state.selectedTargetId : undefined;
        if (c.needsTarget && !targetId) {
          showNotice(isVi ? "Chưa có mục tiêu đang chơi!" : "No active target player!");
          return;
        }
        if (typeof opts.onSabotage === "function") {
          opts.onSabotage(c.id, targetId);
        }
      });
      gridEl.appendChild(btn);
      cardButtons.set(c.id, { btn, card: c });
    }

    function renderTargets() {
      targetsEl.innerHTML = "";
      const lbl = document.createElement("span");
      lbl.className = "sd-targets-lbl";
      lbl.textContent = isVi ? "Mục tiêu:" : "Target:";
      targetsEl.appendChild(lbl);

      if (!state.targets.length) {
        const empty = document.createElement("span");
        empty.style.fontSize = "12px";
        empty.style.color = "#8c8c9a";
        empty.textContent = isVi ? "Đang chờ người chơi..." : "Waiting for players...";
        targetsEl.appendChild(empty);
        return;
      }

      if (!state.targets.some((t) => t.deviceId === state.selectedTargetId)) {
        state.selectedTargetId = state.targets[0].deviceId;
      }

      for (const t of state.targets) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "sd-target-chip" + (t.deviceId === state.selectedTargetId ? " selected" : "");
        chip.dataset.targetId = String(t.deviceId);
        const av = buildTargetAvatarEl(t.avatar, t.color);
        if (av) chip.appendChild(av);
        const label = document.createElement("span");
        label.textContent = `P${(t.slot || 0) + 1} ${t.nickname || "Player"}`;
        chip.appendChild(label);
        chip.addEventListener("click", () => {
          state.selectedTargetId = t.deviceId;
          renderTargets();
        });
        targetsEl.appendChild(chip);
      }

      const cheerBtn = document.createElement("button");
      cheerBtn.type = "button";
      cheerBtn.className = "sd-cheer-btn" + (state.cheeredTargetId === state.selectedTargetId ? " cheering" : "");
      cheerBtn.id = "sd-btn-cheer";
      cheerBtn.textContent = state.cheeredTargetId === state.selectedTargetId
        ? (isVi ? "📣 Đang cổ vũ (+25%⚡)" : "📣 Cheering (+25%⚡)")
        : (isVi ? "📣 Cổ vũ (+25%⚡)" : "📣 Cheer (+25%⚡)");
      cheerBtn.addEventListener("click", () => {
        if (!state.selectedTargetId) return;
        state.cheeredTargetId = state.selectedTargetId;
        state.regenPerSec = 12.5;
        renderTargets();
        if (typeof opts.onCheer === "function") opts.onCheer(state.selectedTargetId);
      });
      targetsEl.appendChild(cheerBtn);
    }

    function renderEnergyAndCards() {
      const pct = Math.max(0, Math.min(100, Math.round((state.energy / state.maxEnergy) * 100)));
      fillEl.style.width = `${pct}%`;
      energyTextEl.textContent = `⚡ ${Math.floor(state.energy)}/${state.maxEnergy}`;
      for (const { btn, card } of cardButtons.values()) {
        const blocked = !state.chaosEnabled || state.energy < card.cost || (card.needsTarget && !state.selectedTargetId);
        btn.disabled = blocked;
      }
      if (!state.chaosEnabled && !noticeEl.textContent) {
        noticeEl.textContent = isVi ? "Chế độ Phá Đám đang TẮT bởi chủ phòng" : "Chaos Mode is paused by Master";
        noticeEl.style.color = "#9ca3af";
      }
    }

    const timer = setInterval(() => {
      const now = Date.now();
      const dt = Math.max(0, (now - state.lastTick) / 1000);
      state.lastTick = now;
      if (state.chaosEnabled && state.energy < state.maxEnergy) {
        state.energy = Math.min(state.maxEnergy, state.energy + dt * state.regenPerSec);
      }
      renderEnergyAndCards();
    }, 150);

    renderTargets();
    renderEnergyAndCards();

    return {
      update(patch = {}) {
        if (typeof patch.chaosEnabled === "boolean") {
          state.chaosEnabled = patch.chaosEnabled;
          if (state.chaosEnabled) noticeEl.textContent = "";
        }
        if (Array.isArray(patch.targets)) {
          state.targets = patch.targets;
          renderTargets();
        }
        if (typeof patch.energy === "number") {
          state.energy = Math.max(0, Math.min(state.maxEnergy, patch.energy));
          state.lastTick = Date.now();
        }
        if (patch.notice) showNotice(patch.notice, Boolean(patch.noticeOk));
        renderEnergyAndCards();
      },
      destroy() {
        clearInterval(timer);
        clearTimeout(noticeTimer);
        container.innerHTML = "";
      },
    };
  }

  global.SpectatorDeck = { CARDS, mount };
})(window);
