/**
 * ACAvatarStudio — Selfie Camera (96x96 JPEG <= 8KB) & 12 Instant Sticker Avatars
 * Shared cleanly across host-controller.html, host-screen.html, party-fx.js, and spectator-deck.js
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "gamehub_player_avatar";
  const MAX_AVATAR_LEN = 12288;
  const DATA_IMG_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

  const STICKERS = [
    { id: "fox",     glyph: "🦊", bg: "linear-gradient(135deg, #f97316, #ea580c)" },
    { id: "cat",     glyph: "🐱", bg: "linear-gradient(135deg, #f59e0b, #d97706)" },
    { id: "panda",   glyph: "🐼", bg: "linear-gradient(135deg, #475569, #1e293b)" },
    { id: "frog",    glyph: "🐸", bg: "linear-gradient(135deg, #22c55e, #15803d)" },
    { id: "lion",    glyph: "🦁", bg: "linear-gradient(135deg, #eab308, #b45309)" },
    { id: "monkey",  glyph: "🐵", bg: "linear-gradient(135deg, #a16207, #713f12)" },
    { id: "robot",   glyph: "🤖", bg: "linear-gradient(135deg, #06b6d4, #0369a1)" },
    { id: "alien",   glyph: "👽", bg: "linear-gradient(135deg, #84cc16, #15803d)" },
    { id: "ghost",   glyph: "👻", bg: "linear-gradient(135deg, #8b5cf6, #5b21b6)" },
    { id: "dino",    glyph: "🦖", bg: "linear-gradient(135deg, #10b981, #047857)" },
    { id: "unicorn", glyph: "🦄", bg: "linear-gradient(135deg, #ec4899, #9333ea)" },
    { id: "flame",   glyph: "🔥", bg: "linear-gradient(135deg, #ef4444, #f97316)" },
  ];
  const STICKER_BY_ID = new Map(STICKERS.map((s) => [s.id, s]));

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isSafeAvatar(val) {
    if (!val || typeof val !== "string") return false;
    if (val.startsWith("sticker:")) return STICKER_BY_ID.has(val.slice(8));
    return val.length <= MAX_AVATAR_LEN && DATA_IMG_RE.test(val);
  }

  function parseAvatar(val) {
    if (!isSafeAvatar(val)) return null;
    if (val.startsWith("sticker:")) {
      const s = STICKER_BY_ID.get(val.slice(8));
      return s ? { kind: "sticker", sticker: s, raw: val } : null;
    }
    return { kind: "image", src: val, raw: val };
  }

  function loadSavedAvatar() {
    try {
      const v = global.localStorage.getItem(STORAGE_KEY) || "";
      return isSafeAvatar(v) ? v : null;
    } catch {
      return null;
    }
  }

  function saveAvatar(val) {
    try {
      if (isSafeAvatar(val)) global.localStorage.setItem(STORAGE_KEY, val);
      else global.localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }

  function renderAvatar(el, opts = {}) {
    if (!el) return;
    const parsed = parseAvatar(opts.avatar);
    const fallbackColor = opts.color || "#437505";
    const initial = (String(opts.nickname || "P").trim().charAt(0) || "P").toUpperCase();

    el.innerHTML = "";
    el.style.overflow = "hidden";
    if (parsed && parsed.kind === "image") {
      el.style.background = fallbackColor;
      const img = document.createElement("img");
      img.className = "ac-avatar-img";
      img.src = parsed.src;
      img.alt = opts.nickname || "Avatar";
      Object.assign(img.style, {
        width: "100%",
        height: "100%",
        objectFit: "cover",
        display: "block",
        borderRadius: "50%",
      });
      el.appendChild(img);
      return;
    }

    if (parsed && parsed.kind === "sticker") {
      el.style.background = parsed.sticker.bg;
      const sp = document.createElement("span");
      sp.className = "ac-avatar-sticker";
      sp.textContent = parsed.sticker.glyph;
      sp.style.lineHeight = "1";
      sp.style.fontSize = opts.stickerFontSize || "62%";
      el.appendChild(sp);
      return;
    }

    el.style.background = fallbackColor;
    el.textContent = initial;
  }

  function createAvatarHtml(opts = {}) {
    const size = Number(opts.size) || 22;
    const color = opts.color || "#437505";
    const parsed = parseAvatar(opts.avatar);
    const baseStyle = `display:inline-grid;place-items:center;width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;flex-shrink:0;vertical-align:middle;border:1.5px solid rgba(255,255,255,0.28);`;
    if (parsed && parsed.kind === "image") {
      return `<span class="ac-mini-avatar" style="${baseStyle}background:${color};"><img src="${escapeHtml(parsed.src)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" /></span>`;
    }
    if (parsed && parsed.kind === "sticker") {
      return `<span class="ac-mini-avatar" style="${baseStyle}background:${parsed.sticker.bg};font-size:${Math.round(size * 0.64)}px;line-height:1;">${parsed.sticker.glyph}</span>`;
    }
    const initial = escapeHtml((String(opts.nickname || "P").trim().charAt(0) || "P").toUpperCase());
    return `<span class="ac-mini-avatar" style="${baseStyle}background:${color};color:#fff;font-size:${Math.round(size * 0.52)}px;font-weight:900;">${initial}</span>`;
  }

  function compressSourceToSelfie(sourceEl, mirror = false) {
    const sw = sourceEl.videoWidth || sourceEl.naturalWidth || sourceEl.width || 0;
    const sh = sourceEl.videoHeight || sourceEl.naturalHeight || sourceEl.height || 0;
    if (!sw || !sh) return null;
    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);

    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (mirror) {
      ctx.translate(96, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(sourceEl, sx, sy, side, side, 0, 0, 96, 96);

    let dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    if (dataUrl.length > MAX_AVATAR_LEN) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.5);
    }
    return isSafeAvatar(dataUrl) ? dataUrl : null;
  }

  function injectStyles() {
    if (document.getElementById("ac-avatar-studio-styles")) return;
    const style = document.createElement("style");
    style.id = "ac-avatar-studio-styles";
    style.textContent = `
      .avs-wrap { display: flex; flex-direction: column; gap: 10px; }
      .avs-preview-row { display: flex; align-items: center; gap: 12px; }
      .avs-preview-circle {
        width: 68px; height: 68px; border-radius: 50%; flex-shrink: 0;
        display: grid; place-items: center; font-size: 32px; font-weight: 900; color: #fff;
        border: 3px solid rgba(255,255,255,0.24); overflow: hidden; background: #437505;
        position: relative;
      }
      .avs-preview-circle video {
        width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); display: block;
      }
      .avs-cam-actions { display: flex; flex-wrap: wrap; gap: 6px; flex: 1; }
      .avs-btn {
        border: 1px solid rgba(255,255,255,0.16); border-radius: 999px;
        background: #33333c; color: #ffffff; padding: 6px 11px;
        font-size: 12px; font-weight: 800; cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
      }
      .avs-btn:hover { background: #41414d; }
      .avs-btn.primary { background: #35c255; color: #07140a; border-color: transparent; }
      .avs-btn.danger { background: #4a2328; color: #fca5a5; }
      .avs-status { font-size: 11.5px; color: #a1a1b2; min-height: 15px; }
      .avs-stickers {
        display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px;
      }
      .avs-sticker-btn {
        aspect-ratio: 1 / 1; border-radius: 12px; border: 2px solid transparent;
        display: grid; place-items: center; font-size: 21px; cursor: pointer;
        transition: transform 0.08s ease, border-color 0.12s ease;
      }
      .avs-sticker-btn:active { transform: scale(0.92); }
      .avs-sticker-btn.selected { border-color: #ffffff; box-shadow: 0 0 0 2px #35c255; }
      @media (orientation: landscape) and (max-height: 480px) {
        .avs-wrap { gap: 6px; }
        .avs-preview-row { gap: 8px; }
        .avs-preview-circle { width: 46px; height: 46px; font-size: 22px; border-width: 2px; }
        .avs-cam-actions { gap: 4px; }
        .avs-btn { padding: 4px 8px; font-size: 11px; }
        .avs-status { font-size: 10.5px; min-height: 0; }
        .avs-status:empty { display: none; }
        .avs-stickers { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 4px; }
        .avs-sticker-btn { font-size: 16px; border-radius: 9px; aspect-ratio: auto; height: 32px; }
      }
    `;
    document.head.appendChild(style);
  }

  function mountPicker(container, opts = {}) {
    injectStyles();
    const isVi = Boolean(opts.isVi);
    let currentAvatar = isSafeAvatar(opts.initialAvatar) ? opts.initialAvatar : null;
    let camStream = null;
    let videoEl = null;

    container.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "avs-wrap";
    wrap.innerHTML = `
      <div class="avs-preview-row">
        <div class="avs-preview-circle" id="avs-preview"></div>
        <div class="avs-cam-actions">
          <button type="button" class="avs-btn primary" id="avs-btn-cam">${isVi ? "📸 Chụp Selfie" : "📸 Selfie Cam"}</button>
          <button type="button" class="avs-btn primary" id="avs-btn-snap" style="display:none;">${isVi ? "✨ Chụp ngay!" : "✨ Snap!"}</button>
          <label class="avs-btn" for="avs-file-input">${isVi ? "📁 Chọn ảnh" : "📁 Upload"}</label>
          <input id="avs-file-input" type="file" accept="image/*" capture="user" style="display:none;" />
          <button type="button" class="avs-btn danger" id="avs-btn-clear">${isVi ? "🔤 Chữ cái" : "🔤 Initial"}</button>
        </div>
      </div>
      <div class="avs-status" id="avs-status"></div>
      <div class="avs-stickers" id="avs-stickers"></div>
    `;
    container.appendChild(wrap);

    const previewEl = wrap.querySelector("#avs-preview");
    const btnCam = wrap.querySelector("#avs-btn-cam");
    const btnSnap = wrap.querySelector("#avs-btn-snap");
    const fileInput = wrap.querySelector("#avs-file-input");
    const btnClear = wrap.querySelector("#avs-btn-clear");
    const statusEl = wrap.querySelector("#avs-status");
    const stickersEl = wrap.querySelector("#avs-stickers");

    function stopCamera() {
      if (camStream) {
        try { camStream.getTracks().forEach((t) => t.stop()); } catch {}
        camStream = null;
      }
      videoEl = null;
      btnSnap.style.display = "none";
      btnCam.style.display = "inline-flex";
    }

    function updatePreview() {
      if (videoEl) return;
      renderAvatar(previewEl, {
        avatar: currentAvatar,
        nickname: opts.nickname || "P",
        color: opts.color || "#437505",
        stickerFontSize: "1.05em",
      });
      stickersEl.querySelectorAll(".avs-sticker-btn").forEach((b) => {
        b.classList.toggle("selected", currentAvatar === `sticker:${b.dataset.stickerId}`);
      });
    }

    function setAvatar(next) {
      currentAvatar = isSafeAvatar(next) ? next : null;
      updatePreview();
      if (typeof opts.onChange === "function") opts.onChange(currentAvatar);
    }

    for (const s of STICKERS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "avs-sticker-btn";
      b.dataset.stickerId = s.id;
      b.style.background = s.bg;
      b.textContent = s.glyph;
      b.title = s.id;
      b.addEventListener("click", () => {
        stopCamera();
        statusEl.textContent = "";
        setAvatar(`sticker:${s.id}`);
      });
      stickersEl.appendChild(b);
    }

    btnCam.addEventListener("click", async () => {
      stopCamera();
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        statusEl.textContent = isVi ? "Trình duyệt không hỗ trợ camera trực tiếp — hãy dùng nút Chọn ảnh hoặc Sticker!" : "Live camera unavailable — use Upload or Stickers!";
        return;
      }
      statusEl.textContent = isVi ? "Đang mở camera trước..." : "Opening front camera...";
      try {
        camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 320 } },
          audio: false,
        });
        videoEl = document.createElement("video");
        videoEl.autoplay = true;
        videoEl.playsInline = true;
        videoEl.muted = true;
        videoEl.srcObject = camStream;
        previewEl.innerHTML = "";
        previewEl.appendChild(videoEl);
        await videoEl.play().catch(() => {});
        btnCam.style.display = "none";
        btnSnap.style.display = "inline-flex";
        statusEl.textContent = isVi ? "Cười lên rồi bấm Chụp ngay!" : "Smile and tap Snap!";
      } catch {
        stopCamera();
        statusEl.textContent = isVi ? "Không mở được camera. Bạn có thể chọn ảnh hoặc Sticker bên dưới." : "Camera permission denied. Pick a photo or Sticker below.";
      }
    });

    btnSnap.addEventListener("click", () => {
      if (!videoEl) return;
      const dataUrl = compressSourceToSelfie(videoEl, true);
      stopCamera();
      if (dataUrl) {
        statusEl.textContent = isVi ? "Đã chụp Selfie thành công! Bấm Lưu để đồng bộ lên TV." : "Selfie captured! Tap Save to show on TV.";
        setAvatar(dataUrl);
      } else {
        statusEl.textContent = isVi ? "Chưa sẵn sàng khung hình, thử lại nhé." : "Camera frame not ready, try again.";
        updatePreview();
      }
    });

    fileInput.addEventListener("change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      stopCamera();
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const dataUrl = compressSourceToSelfie(img, false);
          if (dataUrl) {
            statusEl.textContent = isVi ? "Đã nén ảnh xong! Bấm Lưu để đồng bộ lên TV." : "Photo ready! Tap Save to sync on TV.";
            setAvatar(dataUrl);
          }
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });

    btnClear.addEventListener("click", () => {
      stopCamera();
      statusEl.textContent = "";
      setAvatar(null);
    });

    updatePreview();

    return {
      getValue: () => currentAvatar,
      setValue: (val) => {
        stopCamera();
        setAvatar(val);
      },
      stopCamera,
    };
  }

  global.ACAvatarStudio = {
    STICKERS,
    isSafeAvatar,
    parseAvatar,
    loadSavedAvatar,
    saveAvatar,
    renderAvatar,
    createAvatarHtml,
    compressSourceToSelfie,
    mountPicker,
  };
})(window);
