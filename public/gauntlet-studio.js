/**
 * ACGauntletStudio — Phase 3 Party Gauntlet, Crowd Game Vote & 60fps Punishment Wheel
 * Shared across host-screen.html (TV Overlay) and host-controller.html (Phone Modal).
 * Zero external dependencies, 100% Web Audio SFX + HTML5 Canvas wheel + XSS-safe DOM rendering.
 */
(function (global) {
  "use strict";

  const PRESETS = [
    {
      id: "quick_3",
      rounds: 3,
      en: "⚡ Quick Party (3 Rounds)",
      vi: "⚡ Tiệc Nhanh (3 Vòng)",
      descEn: "EvoWars.io → 8-Ball Pool → Demo Arena",
      descVi: "EvoWars → Bi-a 8 Bóng → Demo Arena",
    },
    {
      id: "mega_5",
      rounds: 5,
      en: "🔥 Mega Gauntlet (5 Rounds)",
      vi: "🔥 Đại Chiến Tiệc (5 Vòng)",
      descEn: "5 hit games back-to-back to the Grand Podium",
      descVi: "5 game cực cháy liên hoàn tới Chung Kết",
    },
    {
      id: "random_4",
      rounds: 4,
      en: "🎲 Chaos Shuffle (4 Rounds)",
      vi: "🎲 Ngẫu Nhiên Hỗn Loạn (4 Vòng)",
      descEn: "4 surprise games picked at random",
      descVi: "Bốc ngẫu nhiên 4 trò chơi bất ngờ",
    },
  ];

  const DEFAULT_PUNISHMENTS_VI = [
    "Mời trà sữa 🧋",
    "Hít đất 10 cái 💪",
    "Hát 1 đoạn điệp khúc 🎤",
    "Uống 1 ly nước đầy 💧",
    "Cả phòng ném cà chua 🍅",
    "Đổi chỗ ngồi 🔄",
    "Vòng tới Hét nhảy 🗣️",
    "Miễn phạt may mắn 🍀",
  ];

  const DEFAULT_PUNISHMENTS_EN = [
    "Buy Milk Tea 🧋",
    "10 Push-ups 💪",
    "Sing a Chorus 🎤",
    "Drink a Full Glass 💧",
    "Tomato Shower 🍅",
    "Swap Seats 🔄",
    "Scream-Jump Next 🗣️",
    "Lucky Immunity 🍀",
  ];

  const WHEEL_COLORS = [
    "#ef4444", "#f97316", "#eab308", "#22c55e",
    "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899",
    "#14b8a6", "#f43f5e", "#84cc16", "#6366f1",
  ];

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let audioCtx = null;
  function playWheelTone(kind, isMuted) {
    if (isMuted) return;
    const Ctx = global.AudioContext || global.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      if (audioCtx.state !== "running") return;
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      if (kind === "tick") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(760, now);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.032);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now);
        osc.stop(now + 0.04);
      } else if (kind === "win") {
        [523, 659, 784, 1046].forEach((freq, idx) => {
          const o = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          o.type = "triangle";
          o.frequency.setValueAtTime(freq, now + idx * 0.08);
          g.gain.setValueAtTime(0.11, now + idx * 0.08);
          g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.08 + 0.24);
          o.connect(g);
          g.connect(audioCtx.destination);
          o.start(now + idx * 0.08);
          o.stop(now + idx * 0.08 + 0.26);
        });
      }
    } catch {}
  }

  function avatarBadgeHtml(player, size = 28) {
    if (global.ACAvatarStudio) {
      return global.ACAvatarStudio.createAvatarHtml({
        avatar: player && player.avatar,
        nickname: (player && player.nickname) || "P",
        color: (player && player.color) || "#35c255",
        size,
      });
    }
    const ch = escapeHtml((String((player && player.nickname) || "P").trim().charAt(0) || "P").toUpperCase());
    return `<span style="display:inline-grid;place-items:center;width:${size}px;height:${size}px;border-radius:50%;background:${escapeHtml((player && player.color) || "#35c255")};color:#fff;font-weight:900;font-size:${Math.round(size * 0.5)}px;">${ch}</span>`;
  }

  function injectStyles() {
    if (document.getElementById("ac-gauntlet-styles")) return;
    const style = document.createElement("style");
    style.id = "ac-gauntlet-styles";
    style.textContent = `
      .gs-backdrop {
        position: absolute; inset: 0; z-index: 48;
        background: radial-gradient(circle at 50% 0%, rgba(42, 24, 72, 0.96), rgba(11, 15, 26, 0.98));
        color: #ffffff;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
        display: none; flex-direction: column; align-items: center; justify-content: flex-start;
        padding: max(18px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
        overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; box-sizing: border-box;
      }
      .gs-backdrop.visible { display: flex; }
      .gs-card {
        width: min(980px, 100%);
        background: rgba(24, 28, 42, 0.92);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 24px;
        padding: 20px 24px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
        display: flex; flex-direction: column; gap: 16px;
        margin: auto 0;
      }
      .gs-phone-card {
        width: 100%; max-width: 440px; padding: 14px 14px; border-radius: 20px; gap: 12px;
      }
      .gs-head {
        display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      }
      .gs-title { margin: 0; font-size: clamp(19px, 2.5vw, 28px); font-weight: 900; letter-spacing: -0.01em; }
      .gs-sub { margin: 0; font-size: 13.5px; color: #cbd5e1; }
      .gs-pill-btn {
        border: 1px solid rgba(255, 255, 255, 0.18); border-radius: 999px;
        background: #2f3548; color: #ffffff; padding: 8px 16px;
        font-size: 13px; font-weight: 800; cursor: pointer;
        display: inline-flex; align-items: center; justify-content: center; gap: 6px;
        transition: transform 0.08s ease, background 0.14s ease;
      }
      .gs-pill-btn:hover:not(:disabled) { background: #3e4660; }
      .gs-pill-btn:active:not(:disabled) { transform: scale(0.96); }
      .gs-pill-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .gs-pill-btn.primary { background: #35c255; color: #06140a; border-color: transparent; }
      .gs-pill-btn.gold { background: linear-gradient(135deg, #facc15, #f97316); color: #160c00; border-color: transparent; }
      .gs-pill-btn.purple { background: linear-gradient(135deg, #9333ea, #ec4899); color: #ffffff; border-color: transparent; }
      .gs-pill-btn.danger { background: #5a222b; color: #fecaca; border-color: rgba(248,113,113,0.35); }
      .gs-actions-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: flex-end; }

      /* Preset Cards */
      .gs-preset-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .gs-preset-btn {
        text-align: left; padding: 14px; border-radius: 16px;
        border: 2px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.05);
        color: #fff; cursor: pointer; display: flex; flex-direction: column; gap: 6px;
      }
      .gs-preset-btn.selected { border-color: #35c255; background: rgba(53, 194, 85, 0.16); }
      .gs-preset-btn strong { font-size: 15px; }
      .gs-preset-btn span { font-size: 12px; color: #cbd5e1; }
      .gs-toggle-row {
        display: flex; align-items: center; gap: 10px; font-size: 13.5px; font-weight: 700; color: #e2e8f0;
        padding: 10px 14px; border-radius: 14px; background: rgba(255,255,255,0.05);
      }

      /* Crowd Game Vote */
      .gs-vote-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
      .gs-vote-card {
        position: relative; overflow: hidden; border-radius: 18px;
        border: 2px solid rgba(255,255,255,0.14); background: #1e2333;
        color: #ffffff; padding: 12px; text-align: left; cursor: pointer;
        display: flex; flex-direction: column; gap: 8px; min-height: 112px;
      }
      .gs-vote-card.voted { border-color: #35c255; box-shadow: 0 0 0 2px rgba(53,194,85,0.45); }
      .gs-vote-card.leading { border-color: #facc15; }
      .gs-vote-bg {
        position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0.24; pointer-events: none;
      }
      .gs-vote-inner { position: relative; z-index: 2; display: flex; flex-direction: column; gap: 8px; height: 100%; justify-content: space-between; }
      .gs-vote-bar { height: 10px; border-radius: 999px; background: rgba(255,255,255,0.12); overflow: hidden; }
      .gs-vote-fill { height: 100%; background: linear-gradient(90deg, #35c255, #facc15); transition: width 0.22s ease; }

      /* Round Award & Podium */
      .gs-roster-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
      .gs-player-row {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 10px 12px; border-radius: 16px;
        background: rgba(255,255,255,0.06); border: 1.5px solid rgba(255,255,255,0.1);
      }
      .gs-player-row.voted { border-color: #35c255; background: rgba(53,194,85,0.14); }
      .gs-player-main { display: flex; align-items: center; gap: 9px; min-width: 0; }
      .gs-player-name { font-weight: 800; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .gs-rank-btns { display: flex; gap: 4px; flex-shrink: 0; }
      .gs-rank-chip {
        border: 1px solid rgba(255,255,255,0.2); border-radius: 999px;
        background: #2b3042; color: #e2e8f0; padding: 4px 8px;
        font-size: 11px; font-weight: 900; cursor: pointer;
      }
      .gs-rank-chip.active { background: #facc15; color: #160c00; border-color: transparent; }

      .gs-podium-row {
        display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: end; padding-top: 12px;
      }
      .gs-podium-col {
        display: flex; flex-direction: column; align-items: center; gap: 8px;
        padding: 14px 10px; border-radius: 20px; text-align: center;
        background: rgba(255,255,255,0.07); border: 2px solid rgba(255,255,255,0.14);
      }
      .gs-podium-col.rank-1 {
        border-color: #facc15; background: linear-gradient(180deg, rgba(250,204,21,0.22), rgba(202,138,4,0.08));
        padding-top: 20px; transform: translateY(-6px);
      }
      .gs-podium-col.rank-2 { border-color: #cbd5e1; }
      .gs-podium-col.rank-3 { border-color: #fb923c; }
      .gs-awards-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 10px; }
      .gs-award-chip {
        display: flex; align-items: center; gap: 10px; padding: 10px 12px;
        border-radius: 14px; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12);
      }

      /* Punishment Wheel */
      .gs-wheel-layout { display: flex; flex-wrap: wrap; gap: 18px; align-items: center; justify-content: center; }
      .gs-wheel-stage { position: relative; display: grid; place-items: center; }
      .gs-wheel-pointer {
        position: absolute; top: -10px; left: 50%; transform: translateX(-50%);
        width: 0; height: 0; z-index: 3;
        border-left: 13px solid transparent; border-right: 13px solid transparent;
        border-top: 24px solid #facc15; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.65));
      }
      .gs-wheel-side { flex: 1; min-width: 240px; max-width: 390px; display: flex; flex-direction: column; gap: 10px; }
      .gs-wheel-result {
        padding: 12px 14px; border-radius: 16px;
        background: linear-gradient(135deg, rgba(239,68,68,0.26), rgba(245,158,11,0.22));
        border: 2px solid #f97316; display: flex; align-items: center; gap: 10px;
      }
      .gs-punish-chips { display: flex; flex-wrap: wrap; gap: 6px; max-height: 120px; overflow-y: auto; }
      .gs-punish-chip {
        display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px;
        background: rgba(255,255,255,0.08); font-size: 11.5px; font-weight: 700;
      }
      .gs-punish-del {
        border: 0; background: transparent; color: #fca5a5; cursor: pointer; font-weight: 900; padding: 0 2px;
      }
      .gs-add-row { display: flex; gap: 6px; }
      .gs-add-input {
        flex: 1; min-width: 0; border-radius: 999px; border: 1px solid rgba(255,255,255,0.2);
        background: #141824; color: #fff; padding: 7px 12px; font-size: 12.5px;
      }
      .gs-victim-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
      .gs-victim-chip {
        display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
        border: 1.5px solid rgba(255,255,255,0.16); background: #262c3d; color: #fff;
        font-size: 12px; font-weight: 800; cursor: pointer;
      }
      .gs-victim-chip.selected { border-color: #f97316; background: rgba(249,115,22,0.25); }

      @media (orientation: landscape) and (max-height: 480px) {
        .gs-backdrop {
          padding: max(8px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
        }
        .gs-card, .gs-phone-card {
          max-width: min(820px, 100%);
          padding: 10px 14px;
          border-radius: 16px;
          gap: 8px;
        }
        .gs-title { font-size: 16.5px; }
        .gs-sub { font-size: 11.5px; }
        .gs-pill-btn { padding: 6px 12px; font-size: 12px; }
        .gs-actions-row { gap: 7px; }
        .gs-preset-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
        .gs-preset-btn { padding: 9px 10px; gap: 3px; border-radius: 12px; }
        .gs-preset-btn strong { font-size: 12.5px; }
        .gs-preset-btn span { font-size: 11px; }
        .gs-toggle-row { padding: 6px 10px; font-size: 12px; border-radius: 10px; }
        .gs-vote-grid { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
        .gs-vote-card { min-height: 82px; padding: 8px 10px; border-radius: 13px; gap: 5px; }
        .gs-roster-list { grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 7px; }
        .gs-player-row { padding: 7px 10px; border-radius: 12px; }
        .gs-podium-row { gap: 8px; padding-top: 4px; }
        .gs-podium-col { padding: 8px 6px; gap: 4px; border-radius: 14px; }
        .gs-podium-col.rank-1 { padding-top: 10px; transform: translateY(-2px); }
        .gs-awards-grid { grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 6px; }
        .gs-award-chip { padding: 6px 9px; gap: 7px; border-radius: 11px; }
        .gs-wheel-layout { flex-wrap: nowrap; align-items: center; justify-content: space-between; gap: 12px; }
        .gs-wheel-stage { flex-shrink: 0; }
        #gs-wheel-canvas { max-width: 176px; max-height: 176px; width: 176px; height: 176px; }
        .gs-wheel-pointer {
          top: -7px;
          border-left-width: 10px; border-right-width: 10px; border-top-width: 18px;
        }
        .gs-wheel-side { min-width: 0; max-width: none; gap: 6px; }
        .gs-punish-chips { max-height: 62px; gap: 4px; }
        .gs-punish-chip { padding: 2px 7px; font-size: 10.5px; }
        .gs-add-input { padding: 5px 10px; font-size: 11.5px; }
        .gs-wheel-result { padding: 7px 10px; gap: 8px; border-radius: 12px; }
      }
    `;
    document.head.appendChild(style);
  }

  function drawWheelCanvas(canvas, items, angleRad, confetti = []) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 14;
    ctx.clearRect(0, 0, size, size);

    const list = Array.isArray(items) && items.length ? items : DEFAULT_PUNISHMENTS_VI;
    const n = list.length;
    const slice = (Math.PI * 2) / n;

    // Outer glow ring
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 7, 0, Math.PI * 2);
    ctx.fillStyle = "#111626";
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#facc15";
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < n; i++) {
      const start = angleRad + i * slice;
      const end = start + slice;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, end);
      ctx.closePath();
      ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.55)";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Label
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(start + slice / 2);
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.font = `800 ${size >= 300 ? 14 : 11}px "Inter", "Segoe UI", system-ui, sans-serif`;
      const txt = String(list[i] || "");
      const chars = Array.from(txt);
      const clipped = chars.length > 16 ? chars.slice(0, 15).join("") + "…" : txt;
      ctx.shadowColor = "rgba(0,0,0,0.65)";
      ctx.shadowBlur = 4;
      ctx.fillText(clipped, r - 14, 0);
      ctx.restore();
    }

    // Center cap
    ctx.beginPath();
    ctx.arc(cx, cy, size >= 300 ? 28 : 20, 0, Math.PI * 2);
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = "#facc15";
    ctx.font = `${size >= 300 ? 22 : 16}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🎡", cx, cy + 1);

    // Optional confetti overlay
    for (const p of confetti) {
      ctx.save();
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillRect(-4, -2, 8, 5);
      ctx.restore();
    }
  }

  function createWheelAnimator(canvas, items, isMutedFn) {
    let rafId = null;
    let currentAngle = -Math.PI / 2;
    let lastSliceIdx = -1;

    drawWheelCanvas(canvas, items, currentAngle);

    function spinTo(targetIndex, durationMs = 2200, onDone) {
      if (rafId) cancelAnimationFrame(rafId);
      const list = Array.isArray(items) && items.length ? items : DEFAULT_PUNISHMENTS_VI;
      const n = list.length;
      const slice = (Math.PI * 2) / n;
      const idx = Math.max(0, Math.min(n - 1, Number(targetIndex) || 0));

      // Pointer is at top (-PI/2). Align middle of slice `idx` to -PI/2 after 5 full rotations!
      const sliceCenter = idx * slice + slice / 2;
      const targetMod = ((-Math.PI / 2 - sliceCenter) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const curMod = ((currentAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      let delta = targetMod - curMod;
      if (delta <= 0) delta += Math.PI * 2;
      const startAngle = currentAngle;
      const endAngle = startAngle + Math.PI * 2 * 5 + delta;
      const t0 = performance.now();

      const step = (now) => {
        const t = Math.min(1, (now - t0) / durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        currentAngle = startAngle + (endAngle - startAngle) * eased;
        const norm = (((-Math.PI / 2 - currentAngle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const curSlice = Math.floor(norm / slice) % n;
        if (curSlice !== lastSliceIdx) {
          lastSliceIdx = curSlice;
          playWheelTone("tick", Boolean(isMutedFn && isMutedFn()));
        }
        drawWheelCanvas(canvas, list, currentAngle);
        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          rafId = null;
          playWheelTone("win", Boolean(isMutedFn && isMutedFn()));
          const confetti = Array.from({ length: 28 }, (_, k) => ({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            rot: Math.random() * Math.PI * 2,
            color: WHEEL_COLORS[k % WHEEL_COLORS.length],
          }));
          drawWheelCanvas(canvas, list, currentAngle, confetti);
          if (typeof onDone === "function") onDone();
        }
      };
      rafId = requestAnimationFrame(step);
    }

    return {
      updateItems(nextItems) {
        items = nextItems;
        if (!rafId) drawWheelCanvas(canvas, items, currentAngle);
      },
      spinTo,
      destroy() {
        if (rafId) cancelAnimationFrame(rafId);
      },
    };
  }

  /**
   * Unified Overlay Controller for both TV (isPhone=false) and Phone (isPhone=true).
   */
  function mountOverlay(container, opts = {}) {
    injectStyles();
    const isPhone = Boolean(opts.isPhone);
    const getIsVi = () => (typeof opts.isVi === "function" ? Boolean(opts.isVi()) : Boolean(opts.isVi));
    const getIsMuted = () => (typeof opts.isMuted === "function" ? Boolean(opts.isMuted()) : false);

    container.classList.add("gs-backdrop");
    let wheelAnim = null;
    let lastSpinIdRendered = null;
    let selectedPreset = "quick_3";
    let autoRotateOpt = true;
    let quickRanks = []; // ordered [rank1Id, rank2Id, rank3Id] for Master quick award
    let selectedVictimId = null;
    let voteTickTimer = null;
    let lastState = null;

    function cleanupWheel() {
      if (wheelAnim) {
        wheelAnim.destroy();
        wheelAnim = null;
      }
    }

    function cleanupTimers() {
      clearInterval(voteTickTimer);
      voteTickTimer = null;
    }

    function buildPosterPayload(state) {
      const g = state.gauntlet || {};
      const isVi = getIsVi();
      const sorted = Array.isArray(g.leaderboard) ? g.leaderboard : [];
      const awards = Array.isArray(g.awards) ? g.awards : [];
      const shareUrl = opts.getShareUrl ? opts.getShareUrl() : global.location.origin;
      return {
        isVi,
        title: isVi ? "🏆 ĐẠI HỘI LIÊN HOÀN" : "🏆 PARTY GAUNTLET",
        venueName: g.venue || "",
        roundsCount: (g.rounds && g.rounds.length) || 3,
        podium: sorted.slice(0, 3),
        awards,
        punishment: g.lastWheel ? { label: g.lastWheel.label, victimName: g.lastWheel.victimName } : null,
        shareUrl,
        preferShare: isPhone,
      };
    }

    function render(state = {}) {
      lastState = state;
      const mode = state.mode || "none";
      const isVi = getIsVi();
      const canControl = Boolean(state.canControl);
      const players = Array.isArray(state.players) ? state.players : [];
      const games = Array.isArray(state.games) ? state.games : [];
      const g = state.gauntlet || {};
      const gv = state.gameVote || {};

      cleanupTimers();
      if (mode !== "wheel") cleanupWheel();

      if (mode === "none") {
        container.classList.remove("visible");
        container.innerHTML = "";
        return;
      }

      container.classList.add("visible");

      // 1. GAUNTLET SETUP (Master / Screen)
      if (mode === "gauntlet_setup") {
        container.innerHTML = `
          <div class="gs-card ${isPhone ? "gs-phone-card" : ""}">
            <div class="gs-head">
              <div>
                <h2 class="gs-title">${isVi ? "🏆 Tạo Đại Hội Liên Hoàn" : "🏆 Start Party Gauntlet"}</h2>
                <p class="gs-sub">${isVi ? "Chơi nối tiếp 3–5 vòng không tụt mood, có BXH, Danh Hiệu Hài & Vòng Quay Phạt!" : "Play 3–5 games back-to-back with Podium, Funny Awards & Punishment Wheel!"}</p>
              </div>
              <button type="button" class="gs-pill-btn" id="gs-close-btn">✕</button>
            </div>
            <div class="gs-preset-grid" id="gs-presets">
              ${PRESETS.map((p) => `
                <button type="button" class="gs-preset-btn ${selectedPreset === p.id ? "selected" : ""}" data-preset-id="${p.id}">
                  <strong>${isVi ? p.vi : p.en}</strong>
                  <span>${isVi ? p.descVi : p.descEn}</span>
                </button>
              `).join("")}
            </div>
            <label class="gs-toggle-row">
              <input type="checkbox" id="gs-opt-rotate" ${autoRotateOpt ? "checked" : ""} />
              <span>${isVi ? "🎟️ Tự động xoay ghế sau mỗi vòng (Auto-Queue cho nhóm đông / Livestream)" : "🎟️ Auto-rotate seats after each round (Auto-Queue for big groups)"}</span>
            </label>
            <div class="gs-actions-row">
              <button type="button" class="gs-pill-btn" id="gs-cancel-btn">${isVi ? "Hủy" : "Cancel"}</button>
              <button type="button" class="gs-pill-btn primary" id="gs-launch-gauntlet">${isVi ? "🚀 Bắt Đầu Đại Hội!" : "🚀 Launch Gauntlet!"}</button>
            </div>
          </div>
        `;
        container.querySelectorAll("[data-preset-id]").forEach((btn) => {
          btn.addEventListener("click", () => {
            selectedPreset = btn.dataset.presetId;
            render(lastState);
          });
        });
        const rotChk = container.querySelector("#gs-opt-rotate");
        if (rotChk) rotChk.addEventListener("change", () => { autoRotateOpt = rotChk.checked; });
        const closeFn = () => { if (opts.onClose) opts.onClose(); };
        container.querySelector("#gs-close-btn").addEventListener("click", closeFn);
        container.querySelector("#gs-cancel-btn").addEventListener("click", closeFn);
        container.querySelector("#gs-launch-gauntlet").addEventListener("click", () => {
          if (opts.onStartGauntlet) opts.onStartGauntlet({ presetId: selectedPreset, autoRotate: autoRotateOpt });
        });
        return;
      }

      // 2. CROWD GAME VOTE (12s live bar)
      if (mode === "game_vote") {
        const candidates = Array.isArray(gv.candidates) ? gv.candidates : [];
        const votesMap = gv.votes || {};
        const counts = {};
        let totalVotes = 0;
        for (const gid of Object.values(votesMap)) {
          counts[gid] = (counts[gid] || 0) + 1;
          totalVotes++;
        }
        const maxCount = Math.max(0, ...candidates.map((id) => counts[id] || 0));
        const myVote = state.myDeviceId ? votesMap[String(state.myDeviceId)] : null;

        container.innerHTML = `
          <div class="gs-card ${isPhone ? "gs-phone-card" : ""}">
            <div class="gs-head">
              <div>
                <h2 class="gs-title">${isVi ? "🗳️ Bầu Chọn Trò Chơi Tiếp Theo" : "🗳️ Crowd Game Vote"}</h2>
                <p class="gs-sub" id="gs-vote-timer">${isVi ? "Cả phòng bấm chọn game yêu thích trên điện thoại!" : "Everyone tap your favorite game on your phone!"}</p>
              </div>
              <div class="gs-actions-row">
                ${canControl ? `<button type="button" class="gs-pill-btn primary" id="gs-finish-vote">${isVi ? "▶ Chốt Ngay" : "▶ Finish Now"}</button>` : ""}
                ${canControl ? `<button type="button" class="gs-pill-btn danger" id="gs-cancel-vote">✕</button>` : ""}
              </div>
            </div>
            <div class="gs-vote-grid">
              ${candidates.map((gid) => {
                const gm = games.find((x) => x.id === gid) || { id: gid, name: gid };
                const gName = (gm.name_i18n && (gm.name_i18n[isVi ? "vi" : "en"] || gm.name_i18n.en)) || gm.name || gid;
                const c = counts[gid] || 0;
                const pct = totalVotes > 0 ? Math.round((c / totalVotes) * 100) : 0;
                const bg = gm.backgroundUrl || gm.iconUrl || "";
                const cls = "gs-vote-card" + (myVote === gid ? " voted" : "") + (maxCount > 0 && c === maxCount ? " leading" : "");
                return `
                  <button type="button" class="${cls}" data-vote-game="${escapeHtml(gid)}" ${isPhone ? "" : "disabled"}>
                    ${bg ? `<img class="gs-vote-bg" src="${escapeHtml(bg)}" alt="" />` : ""}
                    <div class="gs-vote-inner">
                      <div>
                        <div style="font-size:15px;font-weight:900;">${escapeHtml(gName)}</div>
                        <div style="font-size:11.5px;color:#cbd5e1;margin-top:2px;">${gm.minPlayers || 1}-${gm.maxPlayers || 4}P</div>
                      </div>
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;margin-bottom:4px;">
                          <span>${c} ${isVi ? "phiếu" : "votes"}</span>
                          <span style="color:#fde047;">${pct}%</span>
                        </div>
                        <div class="gs-vote-bar"><div class="gs-vote-fill" style="width:${pct}%"></div></div>
                      </div>
                    </div>
                  </button>
                `;
              }).join("")}
            </div>
          </div>
        `;

        if (isPhone) {
          container.querySelectorAll("[data-vote-game]").forEach((btn) => {
            btn.addEventListener("click", () => {
              if (opts.onCastGameVote) opts.onCastGameVote(btn.dataset.voteGame);
            });
          });
        }
        const btnFin = container.querySelector("#gs-finish-vote");
        if (btnFin) btnFin.addEventListener("click", () => { if (opts.onFinishGameVote) opts.onFinishGameVote(false); });
        const btnCan = container.querySelector("#gs-cancel-vote");
        if (btnCan) btnCan.addEventListener("click", () => { if (opts.onFinishGameVote) opts.onFinishGameVote(true); });

        const timerEl = container.querySelector("#gs-vote-timer");
        const endsAt = Number(gv.endsAt) || 0;
        const updateTimer = () => {
          if (!timerEl || !endsAt) return;
          const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
          timerEl.textContent = isVi
            ? `⏱️ Còn ${left}s • Đã nhận ${totalVotes} phiếu bầu`
            : `⏱️ ${left}s left • ${totalVotes} vote(s) cast`;
          if (left <= 0 && canControl && opts.onFinishGameVote) {
            cleanupTimers();
            opts.onFinishGameVote(false);
          }
        };
        updateTimer();
        voteTickTimer = setInterval(updateTimer, 400);
        return;
      }

      // 3. ROUND AWARD & LIVE MVP VOTE
      if (mode === "round_award") {
        const roundNum = (Number(g.roundIndex) || 0) + 1;
        const totalRounds = (g.rounds && g.rounds.length) || 3;
        const isLastRound = roundNum >= totalRounds;
        const votesMap = g.roundVotes || {};
        const myVote = state.myDeviceId ? Number(votesMap[String(state.myDeviceId)]) : null;
        const voteCounts = {};
        for (const tid of Object.values(votesMap)) {
          voteCounts[tid] = (voteCounts[tid] || 0) + 1;
        }
        quickRanks = quickRanks.filter((id) => players.some((p) => p.id === id));

        container.innerHTML = `
          <div class="gs-card ${isPhone ? "gs-phone-card" : ""}">
            <div class="gs-head">
              <div>
                <h2 class="gs-title">${isVi ? `🏅 Chốt Vòng ${roundNum}/${totalRounds}` : `🏅 Round ${roundNum}/${totalRounds} Complete`}</h2>
                <p class="gs-sub">${isVi ? "Cả phòng bầu chọn MVP vòng này, hoặc Chủ phòng bấm xếp hạng nhanh #1 / #2 / #3!" : "Everyone vote for Round MVP, or Master quick-picks #1 / #2 / #3!"}</p>
              </div>
              ${canControl ? `<button type="button" class="gs-pill-btn danger" id="gs-stop-gauntlet">${isVi ? "Dừng giải" : "End"}</button>` : ""}
            </div>
            <div class="gs-roster-list">
              ${players.map((p) => {
                const vc = voteCounts[p.id] || 0;
                const sc = (g.scores && Number(g.scores[String(p.id)])) || 0;
                const rIdx = quickRanks.indexOf(p.id);
                return `
                  <div class="gs-player-row ${myVote === p.id ? "voted" : ""}" data-mvp-row="${p.id}">
                    <div class="gs-player-main">
                      ${avatarBadgeHtml(p, 34)}
                      <div style="min-width:0;">
                        <div class="gs-player-name">${escapeHtml(p.nickname)}</div>
                        <div style="font-size:11.5px;color:#fde047;font-weight:700;">${sc} ${isVi ? "đ" : "pts"} • 🗳️ ${vc}</div>
                      </div>
                    </div>
                    <div class="gs-rank-btns">
                      ${isPhone ? `<button type="button" class="gs-rank-chip ${myVote === p.id ? "active" : ""}" data-vote-mvp="${p.id}">${myVote === p.id ? "✓ MVP" : "🗳️ MVP"}</button>` : ""}
                      ${canControl ? `<button type="button" class="gs-rank-chip ${rIdx >= 0 ? "active" : ""}" data-quick-rank="${p.id}">${rIdx >= 0 ? `#${rIdx + 1}` : "+Hạng"}</button>` : ""}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
            <div class="gs-actions-row">
              ${canControl ? `<button type="button" class="gs-pill-btn primary" id="gs-confirm-round">${isLastRound ? (isVi ? "👑 Trao Cúp Chung Kết!" : "👑 Reveal Grand Podium!") : (isVi ? "▶ Chốt Điểm & Vòng Tiếp" : "▶ Award & Next Round")}</button>` : `<span class="gs-sub">${isVi ? "Đang chờ Chủ phòng chuyển vòng..." : "Waiting for Master to advance..."}</span>`}
            </div>
          </div>
        `;

        container.querySelectorAll("[data-vote-mvp]").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (opts.onVoteMvp) opts.onVoteMvp(Number(btn.dataset.voteMvp));
          });
        });
        container.querySelectorAll("[data-quick-rank]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const id = Number(btn.dataset.quickRank);
            const pos = quickRanks.indexOf(id);
            if (pos >= 0) quickRanks.splice(pos, 1);
            else if (quickRanks.length < 3) quickRanks.push(id);
            render(lastState);
          });
        });
        const btnConfirm = container.querySelector("#gs-confirm-round");
        if (btnConfirm) {
          btnConfirm.addEventListener("click", () => {
            const ordered = quickRanks.slice();
            quickRanks = [];
            if (opts.onAwardRound) opts.onAwardRound(ordered);
          });
        }
        const btnStop = container.querySelector("#gs-stop-gauntlet");
        if (btnStop) btnStop.addEventListener("click", () => { if (opts.onStopGauntlet) opts.onStopGauntlet(); });
        return;
      }

      // 4. GRAND PODIUM + FUNNY AWARDS + WINNER MEME CARD
      if (mode === "podium") {
        const sorted = Array.isArray(g.leaderboard) && g.leaderboard.length ? g.leaderboard : players.map((p) => ({
          ...p,
          score: (g.scores && Number(g.scores[String(p.id)])) || 0,
        })).sort((a, b) => b.score - a.score);
        const awards = Array.isArray(g.awards) ? g.awards : [];
        const displaySlots = [
          { rank: 2, p: sorted[1] },
          { rank: 1, p: sorted[0] },
          { rank: 3, p: sorted[2] },
        ].filter((s) => Boolean(s.p));
        const loser = sorted.length ? sorted[sorted.length - 1] : null;

        container.innerHTML = `
          <div class="gs-card ${isPhone ? "gs-phone-card" : ""}">
            <div class="gs-head">
              <div>
                <h2 class="gs-title">${isVi ? "👑 Vinh Danh Chung Kết Đại Hội" : "👑 Grand Gauntlet Podium"}</h2>
                <p class="gs-sub">${g.venue ? `🏪 ${escapeHtml(g.venue)} • ` : ""}${isVi ? "Chúc mừng nhà vô địch — Lưu Poster chia sẻ ngay!" : "Congrats champions — Save your Victory Card!"}</p>
              </div>
              <div class="gs-actions-row">
                <button type="button" class="gs-pill-btn gold" id="gs-save-poster">${isVi ? "📸 Lưu Thẻ Chiến Thắng" : "📸 Save Winner Card"}</button>
              </div>
            </div>

            <div class="gs-podium-row">
              ${displaySlots.map(({ rank, p }) => `
                <div class="gs-podium-col rank-${rank}">
                  <div style="font-size:${rank === 1 ? 26 : 18}px;line-height:1;">${rank === 1 ? "👑" : rank === 2 ? "🥈" : "🥉"}</div>
                  ${avatarBadgeHtml(p, rank === 1 ? 62 : 46)}
                  <div style="font-weight:900;font-size:${rank === 1 ? 16 : 13.5}px;">${escapeHtml(p.nickname)}</div>
                  <div style="font-size:12.5px;font-weight:800;color:#fde047;">${p.score} ${isVi ? "điểm" : "pts"}</div>
                </div>
              `).join("")}
            </div>

            ${awards.length ? `
              <div class="gs-awards-grid">
                ${awards.map((a) => `
                  <div class="gs-award-chip">
                    <span style="font-size:24px;">${escapeHtml(a.icon || "🏅")}</span>
                    <div style="min-width:0;">
                      <div style="font-size:11px;color:#94a3b8;font-weight:800;text-transform:uppercase;">${escapeHtml(a.title)}</div>
                      <div style="font-size:13px;font-weight:900;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(a.nickname)}${a.detail ? ` • ${escapeHtml(a.detail)}` : ""}</div>
                    </div>
                  </div>
                `).join("")}
              </div>
            ` : ""}

            ${g.lastWheel ? `
              <div class="gs-wheel-result">
                ${avatarBadgeHtml({ avatar: g.lastWheel.victimAvatar, nickname: g.lastWheel.victimName, color: "#ef4444" }, 38)}
                <div>
                  <div style="font-size:11.5px;font-weight:800;color:#fed7aa;">${isVi ? `🎡 HÌNH PHẠT CỦA ${escapeHtml(g.lastWheel.victimName)}` : `🎡 PUNISHMENT FOR ${escapeHtml(g.lastWheel.victimName)}`}</div>
                  <div style="font-size:16px;font-weight:900;">${escapeHtml(g.lastWheel.label)}</div>
                </div>
              </div>
            ` : ""}

            <div class="gs-actions-row">
              ${canControl ? `<button type="button" class="gs-pill-btn purple" id="gs-open-wheel">${isVi ? `🎡 Quay Phạt${loser ? ` (${escapeHtml(loser.nickname)})` : ""}` : `🎡 Spin Punishment`}</button>` : ""}
              ${canControl ? `<button type="button" class="gs-pill-btn primary" id="gs-back-lobby">${isVi ? "⌂ Về Sảnh Chờ" : "⌂ Back to Lobby"}</button>` : ""}
            </div>
          </div>
        `;

        const posterBtn = container.querySelector("#gs-save-poster");
        posterBtn.addEventListener("click", async () => {
          if (!global.ACWinnerCard) return;
          posterBtn.disabled = true;
          try {
            const res = await global.ACWinnerCard.downloadOrShare(buildPosterPayload(lastState));
            global.__AC_LAST_WINNER_CARD__ = res.dataUrl;
            posterBtn.textContent = isVi ? "✅ Đã Xuất Poster!" : "✅ Poster Ready!";
            setTimeout(() => {
              posterBtn.disabled = false;
              posterBtn.textContent = isVi ? "📸 Lưu Thẻ Chiến Thắng" : "📸 Save Winner Card";
            }, 1800);
          } catch (err) {
            console.error("[ACWinnerCard] poster export failed:", err);
            posterBtn.disabled = false;
          }
        });
        const wheelBtn = container.querySelector("#gs-open-wheel");
        if (wheelBtn) wheelBtn.addEventListener("click", () => {
          if (loser) selectedVictimId = loser.id;
          if (opts.onOpenWheel) opts.onOpenWheel(loser ? loser.id : null);
        });
        const backBtn = container.querySelector("#gs-back-lobby");
        if (backBtn) backBtn.addEventListener("click", () => { if (opts.onStopGauntlet) opts.onStopGauntlet(); });
        return;
      }

      // 5. SYNCHRONIZED 60FPS PUNISHMENT WHEEL
      if (mode === "wheel") {
        const punishments = Array.isArray(g.punishments) && g.punishments.length
          ? g.punishments
          : (isVi ? DEFAULT_PUNISHMENTS_VI : DEFAULT_PUNISHMENTS_EN);
        if (!selectedVictimId || !players.some((p) => p.id === selectedVictimId)) {
          selectedVictimId = players.length ? players[players.length - 1].id : null;
        }
        const isShortLandscape = isPhone && global.innerWidth > global.innerHeight && global.innerHeight <= 480;
        const canvasSize = isShortLandscape ? 176 : (isPhone ? 240 : 340);
        const lastWheel = g.lastWheel || null;

        // Avoid tearing down the canvas mid-spin if we're already mounted in wheel mode
        let canvas = container.querySelector("#gs-wheel-canvas");
        const needsRebuild = !canvas || Number(canvas.width) !== canvasSize;

        if (needsRebuild) {
          cleanupWheel();
          container.innerHTML = `
            <div class="gs-card ${isPhone ? "gs-phone-card" : ""}">
              <div class="gs-head">
                <div>
                  <h2 class="gs-title">${isVi ? "🎡 Vòng Quay Hình Phạt & Thử Thách" : "🎡 Punishment & Challenge Wheel"}</h2>
                  <p class="gs-sub">${isVi ? "Đồng bộ 100% kết quả giữa TV và tất cả điện thoại!" : "100% server-synced result across TV and all phones!"}</p>
                </div>
                <button type="button" class="gs-pill-btn" id="gs-close-wheel">✕</button>
              </div>
              <div class="gs-wheel-layout">
                <div class="gs-wheel-stage">
                  <div class="gs-wheel-pointer"></div>
                  <canvas id="gs-wheel-canvas" width="${canvasSize}" height="${canvasSize}"></canvas>
                </div>
                <div class="gs-wheel-side">
                  <div id="gs-wheel-result-box"></div>
                  <div id="gs-wheel-victims"></div>
                  <div id="gs-wheel-editor"></div>
                  <div class="gs-actions-row" style="justify-content:flex-start;">
                    ${canControl ? `<button type="button" class="gs-pill-btn gold" id="gs-btn-spin">${isVi ? "🎡 QUAY NGAY!" : "🎡 SPIN NOW!"}</button>` : ""}
                    ${g.phase === "podium" ? `<button type="button" class="gs-pill-btn" id="gs-wheel-to-podium">${isVi ? "👑 Về Bục Vinh Danh" : "👑 Back to Podium"}</button>` : ""}
                  </div>
                </div>
              </div>
            </div>
          `;
          canvas = container.querySelector("#gs-wheel-canvas");
          wheelAnim = createWheelAnimator(canvas, punishments, getIsMuted);

          container.querySelector("#gs-close-wheel").addEventListener("click", () => {
            if (opts.onCloseWheel) opts.onCloseWheel();
          });
          const btnSpin = container.querySelector("#gs-btn-spin");
          if (btnSpin) {
            btnSpin.addEventListener("click", () => {
              if (opts.onSpinWheel) opts.onSpinWheel(selectedVictimId);
            });
          }
          const btnToPod = container.querySelector("#gs-wheel-to-podium");
          if (btnToPod) {
            btnToPod.addEventListener("click", () => {
              if (opts.onBackToPodium) opts.onBackToPodium();
            });
          }
        } else if (wheelAnim) {
          wheelAnim.updateItems(punishments);
        }

        // Update dynamic victim selector, punishment editor & spin result without resetting canvas animation
        const victimsBox = container.querySelector("#gs-wheel-victims");
        if (victimsBox && canControl && players.length) {
          victimsBox.innerHTML = `
            <div style="font-size:11.5px;font-weight:800;color:#94a3b8;margin-bottom:4px;">${isVi ? "NGƯỜI CHỊU PHẠT:" : "VICTIM:"}</div>
            <div class="gs-victim-row">
              ${players.map((p) => `
                <button type="button" class="gs-victim-chip ${p.id === selectedVictimId ? "selected" : ""}" data-victim-id="${p.id}">
                  ${avatarBadgeHtml(p, 20)}
                  <span>${escapeHtml(p.nickname)}</span>
                </button>
              `).join("")}
            </div>
          `;
          victimsBox.querySelectorAll("[data-victim-id]").forEach((b) => {
            b.addEventListener("click", () => {
              selectedVictimId = Number(b.dataset.victimId);
              render(lastState);
            });
          });
        }

        const editorBox = container.querySelector("#gs-wheel-editor");
        if (editorBox) {
          editorBox.innerHTML = `
            <div class="gs-punish-chips">
              ${punishments.map((label, idx) => `
                <span class="gs-punish-chip">
                  <span>${escapeHtml(label)}</span>
                  ${canControl && punishments.length > 2 ? `<button type="button" class="gs-punish-del" data-del-punish="${idx}" aria-label="Remove">×</button>` : ""}
                </span>
              `).join("")}
            </div>
            ${canControl && punishments.length < 12 ? `
              <form class="gs-add-row" id="gs-add-punish-form" style="margin-top:6px;">
                <input class="gs-add-input" id="gs-add-punish-input" type="text" maxlength="48" placeholder="${isVi ? "Thêm hình phạt tùy chỉnh..." : "Add custom punishment..."}" />
                <button type="submit" class="gs-pill-btn primary" style="padding:6px 12px;">+</button>
              </form>
            ` : ""}
          `;
          editorBox.querySelectorAll("[data-del-punish]").forEach((b) => {
            b.addEventListener("click", () => {
              const next = punishments.filter((_, i) => i !== Number(b.dataset.delPunish));
              if (opts.onUpdatePunishments) opts.onUpdatePunishments(next);
            });
          });
          const addForm = editorBox.querySelector("#gs-add-punish-form");
          if (addForm) {
            addForm.addEventListener("submit", (e) => {
              e.preventDefault();
              const inp = editorBox.querySelector("#gs-add-punish-input");
              const val = (inp && inp.value || "").trim();
              if (!val) return;
              const next = punishments.concat([val]).slice(0, 12);
              inp.value = "";
              if (opts.onUpdatePunishments) opts.onUpdatePunishments(next);
            });
          }
        }

        const resultBox = container.querySelector("#gs-wheel-result-box");
        const renderResultHtml = (w) => {
          if (!resultBox) return;
          if (!w) {
            resultBox.innerHTML = "";
            return;
          }
          resultBox.innerHTML = `
            <div class="gs-wheel-result" id="gs-wheel-result-banner" data-spin-id="${escapeHtml(String(w.spinId || ""))}">
              ${avatarBadgeHtml({ avatar: w.victimAvatar, nickname: w.victimName, color: "#ef4444" }, 40)}
              <div>
                <div style="font-size:11.5px;font-weight:800;color:#fed7aa;">${isVi ? `🎯 NẠN NHÂN: ${escapeHtml(w.victimName)}` : `🎯 CHOSEN: ${escapeHtml(w.victimName)}`}</div>
                <div style="font-size:16px;font-weight:900;">${escapeHtml(w.label)}</div>
              </div>
            </div>
          `;
        };

        if (lastWheel && lastWheel.spinId && lastWheel.spinId !== lastSpinIdRendered) {
          lastSpinIdRendered = lastWheel.spinId;
          if (wheelAnim) {
            wheelAnim.spinTo(lastWheel.targetIndex, 2200, () => renderResultHtml(lastWheel));
          } else {
            renderResultHtml(lastWheel);
          }
        } else if (lastWheel) {
          renderResultHtml(lastWheel);
        }
      }
    }

    return {
      render,
      buildPosterPayload: () => (lastState ? buildPosterPayload(lastState) : null),
      destroy() {
        cleanupTimers();
        cleanupWheel();
        container.classList.remove("visible");
        container.innerHTML = "";
      },
    };
  }

  global.ACGauntletStudio = {
    PRESETS,
    DEFAULT_PUNISHMENTS_VI,
    DEFAULT_PUNISHMENTS_EN,
    mountOverlay,
  };
})(window);
