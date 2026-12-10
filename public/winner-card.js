/**
 * ACWinnerCard — Zero-Dependency 1080x1350 Victory Poster Generator (PNG + QR Code)
 * Draws Podium Top 1-2-3 (with real Selfie JPEG or Sticker Avatars), Funny Awards,
 * Final Punishment result, Venue badge, and crisp QR code from QRCodeSVG.encodeMatrix().
 */
(function (global) {
  "use strict";

  const STICKER_STYLES = {
    fox:     { glyph: "🦊", c1: "#f97316", c2: "#ea580c" },
    cat:     { glyph: "🐱", c1: "#f59e0b", c2: "#d97706" },
    panda:   { glyph: "🐼", c1: "#475569", c2: "#1e293b" },
    frog:    { glyph: "🐸", c1: "#22c55e", c2: "#15803d" },
    lion:    { glyph: "🦁", c1: "#eab308", c2: "#b45309" },
    monkey:  { glyph: "🐵", c1: "#a16207", c2: "#713f12" },
    robot:   { glyph: "🤖", c1: "#06b6d4", c2: "#0369a1" },
    alien:   { glyph: "👽", c1: "#84cc16", c2: "#15803d" },
    ghost:   { glyph: "👻", c1: "#8b5cf6", c2: "#5b21b6" },
    dino:    { glyph: "🦖", c1: "#10b981", c2: "#047857" },
    unicorn: { glyph: "🦄", c1: "#ec4899", c2: "#9333ea" },
    flame:   { glyph: "🔥", c1: "#ef4444", c2: "#f97316" },
  };
  const DATA_IMG_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function loadImageSafe(src) {
    return new Promise((resolve) => {
      if (!src || !DATA_IMG_RE.test(src) || src.length > 12288) {
        resolve(null);
        return;
      }
      const img = new Image();
      const timer = setTimeout(() => resolve(null), 1500);
      img.onload = () => {
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });
  }

  function trimText(ctx, text, maxWidth) {
    const s = String(text || "");
    if (ctx.measureText(s).width <= maxWidth) return s;
    let out = s;
    while (out.length > 1 && ctx.measureText(out + "…").width > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + "…";
  }

  async function drawCircularAvatar(ctx, cx, cy, radius, player) {
    const avatar = player && player.avatar;
    const color = (player && player.color) || "#35c255";
    const initial = (String((player && player.nickname) || "P").trim().charAt(0) || "P").toUpperCase();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    if (avatar && typeof avatar === "string" && avatar.startsWith("sticker:")) {
      const st = STICKER_STYLES[avatar.slice(8)];
      if (st) {
        const g = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
        g.addColorStop(0, st.c1);
        g.addColorStop(1, st.c2);
        ctx.fillStyle = g;
        ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        ctx.font = `${Math.round(radius * 1.15)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(st.glyph, cx, cy + radius * 0.05);
        ctx.restore();
        return;
      }
    }

    const img = await loadImageSafe(avatar);
    if (img) {
      ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
      ctx.restore();
      return;
    }

    ctx.fillStyle = color;
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = "#ffffff";
    ctx.font = `900 ${Math.round(radius * 0.95)}px "Inter", "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initial, cx, cy + 3);
    ctx.restore();
  }

  function drawQrMatrix(ctx, url, x, y, boxSize) {
    roundRect(ctx, x, y, boxSize, boxSize, 20);
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    if (!global.QRCodeSVG || typeof global.QRCodeSVG.encodeMatrix !== "function") return;
    let mat;
    try {
      mat = global.QRCodeSVG.encodeMatrix(url);
    } catch {
      return;
    }
    const quiet = 3;
    const dim = mat.size + quiet * 2;
    const cell = boxSize / dim;
    ctx.fillStyle = "#090d1a";
    for (let r = 0; r < mat.size; r++) {
      for (let c = 0; c < mat.size; c++) {
        if (mat.grid[r][c]) {
          ctx.fillRect(
            x + (c + quiet) * cell,
            y + (r + quiet) * cell,
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }
  }

  async function renderPosterDataUrl(opts = {}) {
    const isVi = Boolean(opts.isVi);
    const W = 1080;
    const H = 1350;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Cosmic Party Backdrop
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0b1020");
    bg.addColorStop(0.5, "#191334");
    bg.addColorStop(1, "#0d1b24");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle neon ambient orbs
    const orbs = [
      { x: W * 0.5, y: 240, r: 440, c: "rgba(250, 204, 21, 0.16)" },
      { x: 140, y: 760, r: 360, c: "rgba(236, 72, 153, 0.14)" },
      { x: W - 120, y: 920, r: 380, c: "rgba(53, 194, 85, 0.16)" },
    ];
    for (const o of orbs) {
      const rg = ctx.createRadialGradient(o.x, o.y, 10, o.x, o.y, o.r);
      rg.addColorStop(0, o.c);
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
    }

    // Subtle decorative confetti dots
    const confColors = ["#facc15", "#35c255", "#ec4899", "#38bdf8", "#a855f7"];
    for (let i = 0; i < 36; i++) {
      const cx = ((i * 197 + 73) % (W - 80)) + 40;
      const cy = ((i * 131 + 41) % 420) + 30;
      ctx.fillStyle = confColors[i % confColors.length];
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(cx, cy, (i % 4) + 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 2. Top Brand Pill + Title
    const hostLabel = ((global.location && global.location.host) || "").trim().toUpperCase() || "AIRCONSOLE";
    const brandText = opts.venueName
      ? `🏪 ${opts.venueName}  •  AIRCONSOLE PARTY`
      : `AIRCONSOLE PARTY  •  ${hostLabel}`;
    ctx.font = '800 22px "Inter", "Segoe UI", system-ui, sans-serif';
    const bw = Math.min(W - 120, ctx.measureText(brandText).width + 56);
    roundRect(ctx, (W - bw) / 2, 54, bw, 50, 25);
    ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(trimText(ctx, brandText, bw - 32), W / 2, 80);

    ctx.fillStyle = "#ffffff";
    ctx.font = '900 62px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(
      opts.title || (isVi ? "🏆 ĐẠI HỘI LIÊN HOÀN" : "🏆 PARTY GAUNTLET"),
      W / 2,
      166
    );

    const subLine = opts.subtitle || (isVi
      ? `Bảng Vinh Danh • ${opts.roundsCount || 3} Vòng Đấu`
      : `Grand Podium • ${opts.roundsCount || 3} Rounds`);
    ctx.fillStyle = "#fde047";
    ctx.font = '700 28px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(subLine, W / 2, 224);

    // 3. Top 1-2-3 Podium
    const podium = Array.isArray(opts.podium) ? opts.podium.slice(0, 3) : [];
    const slots = [
      { idx: 1, x: 215, baseY: 714, h: 178, r: 62, ring: "#cbd5e1", badge: "#2", grad: ["#475569", "#1e293b"] },
      { idx: 0, x: 540, baseY: 714, h: 226, r: 80, ring: "#facc15", badge: "#1", grad: ["#ca8a04", "#713f12"] },
      { idx: 2, x: 865, baseY: 714, h: 158, r: 58, ring: "#fb923c", badge: "#3", grad: ["#9a3412", "#431407"] },
    ];

    for (const s of slots) {
      const p = podium[s.idx];
      if (!p) continue;
      const topY = s.baseY - s.h;

      // Pedestal card
      roundRect(ctx, s.x - 135, topY, 270, s.h, 26);
      const pg = ctx.createLinearGradient(s.x, topY, s.x, s.baseY);
      pg.addColorStop(0, s.grad[0]);
      pg.addColorStop(1, s.grad[1]);
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = s.ring;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Avatar circle floating above pedestal
      const avY = topY - s.r - 16;
      if (s.idx === 0) {
        ctx.fillStyle = "#ffffff";
        ctx.font = '50px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("👑", s.x, avY - s.r - 30);
      }

      // Outer ring
      ctx.beginPath();
      ctx.arc(s.x, avY, s.r + 6, 0, Math.PI * 2);
      ctx.fillStyle = s.ring;
      ctx.fill();
      await drawCircularAvatar(ctx, s.x, avY, s.r, p);

      // Rank badge + Name + Score inside pedestal (cleanly spaced across all 3 heights)
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${s.idx === 0 ? 42 : 32}px "Inter", "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(s.badge, s.x, topY + (s.idx === 0 ? 44 : 34));

      ctx.font = `800 ${s.idx === 0 ? 30 : 24}px "Inter", "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(trimText(ctx, p.nickname || "Player", 230), s.x, topY + (s.idx === 0 ? 104 : 76));

      const ptsLbl = `${Number(p.score) || 0} ${isVi ? "điểm" : "pts"}`;
      roundRect(ctx, s.x - 74, s.baseY - 52, 148, 36, 18);
      ctx.fillStyle = "rgba(0, 0, 0, 0.44)";
      ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.font = '800 22px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(ptsLbl, s.x, s.baseY - 34);
    }

    // 4. Funny Party Awards Grid (2x2)
    const awards = Array.isArray(opts.awards) ? opts.awards.slice(0, 4) : [];
    let cursorY = 748;
    if (awards.length) {
      const cardW = 468;
      const cardH = 104;
      const gapX = 24;
      const gapY = 18;
      const startX = (W - (cardW * 2 + gapX)) / 2;
      awards.forEach((aw, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const cx = startX + col * (cardW + gapX);
        const cy = cursorY + row * (cardH + gapY);

        roundRect(ctx, cx, cy, cardW, cardH, 22);
        ctx.fillStyle = "rgba(255, 255, 255, 0.075)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = '42px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(aw.icon || "🏅", cx + 22, cy + cardH / 2);

        ctx.fillStyle = "#94a3b8";
        ctx.font = '800 18px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(trimText(ctx, aw.title || "", cardW - 104), cx + 84, cy + 34);

        ctx.fillStyle = "#ffffff";
        ctx.font = '900 26px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(trimText(ctx, `${aw.nickname || "Player"}${aw.detail ? ` • ${aw.detail}` : ""}`, cardW - 104), cx + 84, cy + 70);
      });
      cursorY += Math.ceil(awards.length / 2) * (cardH + gapY) + 10;
    }

    // 5. Final Punishment Highlight (if wheel spun)
    if (opts.punishment && opts.punishment.label) {
      const boxW = 960;
      const boxH = 112;
      const bx = (W - boxW) / 2;
      roundRect(ctx, bx, cursorY, boxW, boxH, 24);
      const wg = ctx.createLinearGradient(bx, cursorY, bx + boxW, cursorY);
      wg.addColorStop(0, "rgba(239, 68, 68, 0.28)");
      wg.addColorStop(1, "rgba(245, 158, 11, 0.24)");
      ctx.fillStyle = wg;
      ctx.fill();
      ctx.strokeStyle = "#f97316";
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = "#fed7aa";
      ctx.font = '800 20px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const headerTxt = isVi
        ? `🎡 HÌNH PHẠT CHUNG CUỘC — ${opts.punishment.victimName || "Người về chót"}`
        : `🎡 FINAL PUNISHMENT — ${opts.punishment.victimName || "Last Place"}`;
      ctx.fillText(trimText(ctx, headerTxt, boxW - 60), bx + 30, cursorY + 36);

      ctx.fillStyle = "#ffffff";
      ctx.font = '900 32px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(trimText(ctx, opts.punishment.label, boxW - 60), bx + 30, cursorY + 78);
    }

    // 6. Viral Footer + Direct Matrix QR Code
    const footerY = H - 246;
    roundRect(ctx, 60, footerY, W - 120, 196, 28);
    ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
    ctx.fill();
    ctx.strokeStyle = "rgba(53, 194, 85, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    const shareUrl = opts.shareUrl || (global.location && global.location.origin) || "";
    drawQrMatrix(ctx, shareUrl, W - 252, footerY + 18, 160);

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#35c255";
    ctx.font = '900 34px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(isVi ? "QUÉT QR CHƠI NGAY!" : "SCAN QR TO PLAY!", 98, footerY + 58);

    ctx.fillStyle = "#e2e8f0";
    ctx.font = '700 24px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(
      isVi ? "Điện thoại làm Tay cầm • Không cần tải App" : "Phones as Controllers • Zero App Download",
      98,
      footerY + 106
    );

    ctx.fillStyle = "#94a3b8";
    ctx.font = '700 22px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(trimText(ctx, shareUrl.replace(/^https?:\/\//, ""), 680), 98, footerY + 150);

    return canvas.toDataURL("image/png");
  }

  async function downloadOrShare(opts = {}) {
    const dataUrl = await renderPosterDataUrl(opts);
    global.__AC_LAST_WINNER_CARD__ = dataUrl;
    const filename = opts.filename || "airconsole-party-winner.png";

    // Only invoke native Web Share sheet on real mobile browsers; desktop browsers download PNG directly
    const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test((navigator && navigator.userAgent) || "");
    if (isMobileUa && opts.preferShare && typeof navigator.share === "function" && typeof File !== "undefined") {
      try {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const file = new File([blob], filename, { type: "image/png" });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: opts.title || "AirConsole Party Winner",
            files: [file],
          });
          return { ok: true, shared: true, dataUrl };
        }
      } catch {
        // Fallback smoothly to direct PNG download
      }
    }

    try {
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {}
    return { ok: true, shared: false, dataUrl };
  }

  global.ACWinnerCard = {
    renderPosterDataUrl,
    downloadOrShare,
  };
})(window);
