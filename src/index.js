import { DurableObject } from "cloudflare:workers";

/**
 * Self-hosted browser game platform on Cloudflare Workers + SQLite Durable Objects
 * Zero external runtime dependencies — clean ES Modules.
 */

const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const ALARM_INTERVAL_MS = 10_000;
const HEARTBEAT_TIMEOUT_MS = 60_000;
const CONTROLLER_GRACE_MS = 90_000;
const SCREEN_GRACE_MS = 90_000;
const MAX_WS_PAYLOAD_BYTES = 256 * 1024; // 256 KiB
const VALID_LOBBY_NAV_ACTIONS = new Set([
  "up",
  "down",
  "left",
  "right",
  "select",
  "back",
  "toggle_favorite",
  "toggle_sound",
  "toggle_grid",
  "search",
  "add_phones",
]);

const PARTY_COLORS = ["#437505", "#0084ff", "#e65100", "#d81b60", "#7c3aed", "#0d9488"];
const PARTY_EMOJI_PRESETS = new Set(["laugh", "fire", "tomato", "clap", "skull", "sos", "shock", "crown"]);
const ALLOWED_AVATAR_STICKERS = new Set([
  "fox", "cat", "panda", "frog", "lion", "monkey",
  "robot", "alien", "ghost", "dino", "unicorn", "flame",
]);
const AVATAR_DATA_URL_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

function sanitizePlayerAvatar(raw) {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  if (raw.startsWith("sticker:")) {
    return ALLOWED_AVATAR_STICKERS.has(raw.slice(8)) ? raw : undefined;
  }
  if (raw.length <= 12288 && AVATAR_DATA_URL_RE.test(raw)) {
    return raw;
  }
  return undefined;
}
const PARTY_EMOJI_COOLDOWN_MS = 1200;
const PARTY_TARGET_SHIELD_MS = 4000;
const PARTY_MAX_TV_FX = 2;
const PARTY_SABOTAGE_CARDS = {
  ink_splat:     { cost: 35, durationMs: 5000, needsTarget: false, tvFx: true },
  screen_quake:  { cost: 35, durationMs: 3500, needsTarget: false, tvFx: true },
  fog_blind:     { cost: 45, durationMs: 5000, needsTarget: false, tvFx: true },
  flip_controls: { cost: 60, durationMs: 5000, needsTarget: true,  tvFx: false },
  freeze_action: { cost: 50, durationMs: 2500, needsTarget: true,  tvFx: false },
};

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

function sanitizePlainText(raw, maxLen = 48) {
  return String(raw || "")
    .replace(/[<>]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLen);
}

function sanitizePunishmentsList(list, lang = "en") {
  const fallback = lang === "vi" ? DEFAULT_PUNISHMENTS_VI : DEFAULT_PUNISHMENTS_EN;
  if (!Array.isArray(list)) return fallback.slice();
  const cleaned = [];
  for (const item of list) {
    const s = sanitizePlainText(item, 48);
    if (s) cleaned.push(s);
    if (cleaned.length >= 12) break;
  }
  return cleaned.length >= 2 ? cleaned : fallback.slice();
}

function createDefaultGauntletState(lang = "en", venue = "") {
  return {
    active: false,
    phase: "idle",
    presetId: "quick_3",
    rounds: [],
    roundIndex: 0,
    autoRotate: true,
    scores: {},
    roundVotes: {},
    punishments: (lang === "vi" ? DEFAULT_PUNISHMENTS_VI : DEFAULT_PUNISHMENTS_EN).slice(),
    wheelOpen: false,
    lastWheel: null,
    venue: sanitizePlainText(venue, 36),
    leaderboard: [],
    awards: [],
  };
}

function createDefaultGameVoteState() {
  return {
    active: false,
    voteId: 0,
    endsAt: 0,
    candidates: [],
    votes: {},
  };
}

function createDefaultPartyState(lang = "en", venue = "") {
  return {
    chaosEnabled: true,
    splitBrainEnabled: true,
    seatOffset: 0,
    energy: {},
    lastEmojiAt: {},
    targetShieldUntil: {},
    activeTvFx: [],
    cheers: {},
    stats: {},
    gauntlet: createDefaultGauntletState(lang, venue),
    gameVote: createDefaultGameVoteState(),
  };
}

function ensurePartyState(room) {
  if (!room.party) room.party = createDefaultPartyState();
  if (!room.party.stats) room.party.stats = {};
  if (!room.party.gauntlet) room.party.gauntlet = createDefaultGauntletState();
  if (!room.party.gameVote) room.party.gameVote = createDefaultGameVoteState();
  return room.party;
}

function bumpPartyStat(party, deviceId, field) {
  if (!deviceId) return;
  const key = String(deviceId);
  if (!party.stats) party.stats = {};
  if (!party.stats[key]) party.stats[key] = { emojis: 0, sabotages: 0, cheers: 0, sabotagedCount: 0 };
  party.stats[key][field] = (Number(party.stats[key][field]) || 0) + 1;
}

function serializePartyState(party) {
  return {
    chaosEnabled: Boolean(party.chaosEnabled),
    splitBrainEnabled: Boolean(party.splitBrainEnabled),
    seatOffset: Number(party.seatOffset) || 0,
    gauntlet: party.gauntlet || createDefaultGauntletState(),
    gameVote: party.gameVote || createDefaultGameVoteState(),
  };
}

function buildGauntletRounds(presetId, games, playerCount, customRounds) {
  const eligible = games.filter((g) => (Number(g.minPlayers) || 1) <= Math.max(1, playerCount));
  const eligibleIds = new Set(eligible.map((g) => g.id));
  if (Array.isArray(customRounds) && customRounds.length >= 2) {
    const valid = customRounds.filter((id) => eligibleIds.has(id)).slice(0, 5);
    if (valid.length >= 2) return valid;
  }
  const pickFromPreferred = (pref, targetLen) => {
    const out = [];
    for (const id of pref) {
      if (eligibleIds.has(id) && !out.includes(id)) out.push(id);
      if (out.length >= targetLen) break;
    }
    for (const g of eligible) {
      if (out.length >= targetLen) break;
      if (!out.includes(g.id)) out.push(g.id);
    }
    return out;
  };
  if (presetId === "mega_5") {
    return pickFromPreferred([], 5);
  }
  if (presetId === "random_4") {
    const pool = eligible.map((g) => g.id);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, Math.min(4, pool.length));
  }
  return pickFromPreferred([], 3);
}

function computeGauntletLeaderboardAndAwards(room, party, lang) {
  const isVi = lang === "vi";
  const g = party.gauntlet;
  const ids = new Set();
  for (let i = 1; i < room.devices.length; i++) {
    if (room.devices[i]) ids.add(i);
  }
  for (const k of Object.keys(g.scores || {})) {
    const n = Number(k);
    if (n >= 1 && room.devices[n]) ids.add(n);
  }
  const list = Array.from(ids).map((id) => {
    const dev = room.devices[id] || {};
    return {
      id,
      uid: dev.uid || `p-${id}`,
      nickname: dev.nickname || `Player ${id}`,
      avatar: dev.avatar || null,
      color: PARTY_COLORS[(id - 1) % PARTY_COLORS.length],
      score: Number(g.scores && g.scores[String(id)]) || 0,
    };
  });
  list.sort((a, b) => (b.score - a.score) || (a.id - b.id));

  const awards = [];
  if (list.length) {
    awards.push({
      id: "king",
      icon: "👑",
      title: isVi ? "Vua Đại Hội" : "Gauntlet King",
      nickname: list[0].nickname,
      detail: `${list[0].score} ${isVi ? "điểm" : "pts"}`,
    });
  }
  const pickTopStat = (field, id, icon, titleVi, titleEn, unitVi, unitEn) => {
    let best = null;
    let bestVal = 0;
    for (const p of list) {
      const st = party.stats && party.stats[String(p.id)];
      const v = st ? (Number(st[field]) || 0) : 0;
      if (v > bestVal) {
        bestVal = v;
        best = p;
      }
    }
    if (best && bestVal > 0 && awards.length < 4) {
      awards.push({
        id,
        icon,
        title: isVi ? titleVi : titleEn,
        nickname: best.nickname,
        detail: `${bestVal} ${isVi ? unitVi : unitEn}`,
      });
    }
  };
  pickTopStat("sabotages", "chaos", "😈", "Kẻ Phá Hoại", "Chaos Agent", "chiêu", "casts");
  pickTopStat("emojis", "meme", "😂", "Cây Hài", "Meme Lord", "emoji", "emojis");
  pickTopStat("sabotagedCount", "target", "🎯", "Bia Đỡ Đạn", "Sabotage Magnet", "lần dính", "hits");
  pickTopStat("cheers", "fan", "📣", "Fan Cứng", "Super Fan", "cổ vũ", "cheers");
  return { leaderboard: list, awards };
}

function getTodayDayKey() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeVenueKey(raw) {
  const s = sanitizePlainText(raw, 36);
  return s || "default";
}

function computeEffectiveMaxPlayers(games, gameId, ctrlCount, splitBrainEnabled) {
  if (!gameId) return Infinity;
  const g = games.find((x) => x.id === gameId);
  const maxP = Math.max(1, Number(g && g.maxPlayers) || 4);
  if (maxP === 1 && g && g.splitBrain && splitBrainEnabled && ctrlCount >= 2) return 2;
  return maxP;
}

function getSpectatorEnergy(party, deviceId, now) {
  const key = String(deviceId);
  const entry = party.energy[key] || { value: 50, updatedAt: Number(party.gameStartedAt) || now };
  const rate = party.cheers[key] ? 12.5 : 10;
  const dt = Math.max(0, (now - entry.updatedAt) / 1000);
  return Math.min(100, entry.value + dt * rate);
}

const INNER_MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".data": "application/octet-stream",
  ".unityweb": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

const FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#06b6d4"/><stop offset="60%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#f43f5e"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="28" fill="#fff">AC</text></svg>';

const textEncoder = new TextEncoder();

// ---------------------------------------------------------------------------
// Shared Helpers
// ---------------------------------------------------------------------------

function formatRoomCode(raw6) {
  return `${raw6.slice(0, 3)} ${raw6.slice(3, 6)}`;
}

function generateRandomRawCode() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const num = 100000 + (buf[0] % 900000);
  return String(num);
}

function generateHexId(prefix) {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return `${prefix}-${hex}`;
}

function getClientIp(request) {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff && xff.trim()) return xff.split(",")[0].trim();
  return "127.0.0.1";
}

function isOriginAllowed(request, env, url) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;

  const allowed = new Set([url.origin]);
  const extra = String(env.ALLOWED_ORIGINS || "").trim();
  if (extra) {
    for (const entry of extra.split(",")) {
      const cleaned = entry.trim().replace(/\/+$/, "");
      if (cleaned) allowed.add(cleaned);
    }
  }
  return allowed.has(origin.replace(/\/+$/, ""));
}

const SMART_TV_OR_CONSOLE_UA_RE =
  /SmartTV|SMART-TV|GoogleTV|Android TV|AppleTV|Tizen|Web0S|webOS|NetCast|BRAVIA|CrKey|Roku|Xbox|PlayStation/i;
const MOBILE_PHONE_UA_RE =
  /iPhone|iPod|Android.*Mobile|Mobile|BlackBerry|IEMobile|Opera Mini|Windows Phone/i;

function isMobileRequest(request) {
  const chMobile = String(request?.headers?.get("Sec-CH-UA-Mobile") || "").trim();
  if (chMobile === "?1") return true;
  if (chMobile === "?0") return false;
  const ua = request?.headers?.get("User-Agent") || "";
  if (SMART_TV_OR_CONSOLE_UA_RE.test(ua)) return false;
  return MOBILE_PHONE_UA_RE.test(ua);
}

function escapeHtml(raw) {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildMobileOnlyGateResponse(game, url, method = "GET") {
  const titleText = escapeHtml(game?.name_i18n?.vi || game?.name || "Game");
  const caps = resolvePlayCapabilities(game);
  const controllerLink = caps.allowControllerPlay
    ? `<a class="btn secondary" href="/screen?game=${encodeURIComponent(game.id)}">Mở Chơi tay cầm (PC / TV)</a>`
    : "";
  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${titleText} — Chỉ hỗ trợ trên điện thoại</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; background: #0f172a; color: #f8fafc; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    .card { max-width: 460px; width: 100%; background: #1e293b; border: 1px solid rgba(148,163,184,.25); border-radius: 18px; padding: 28px 24px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,.4); }
    .icon { font-size: 44px; margin-bottom: 12px; }
    h1 { margin: 0 0 10px; font-size: 20px; line-height: 1.35; }
    p { margin: 0 0 18px; color: #cbd5e1; font-size: 14px; line-height: 1.55; }
    .actions { display: flex; flex-direction: column; gap: 10px; }
    .btn { display: inline-block; padding: 11px 16px; border-radius: 10px; text-decoration: none; font-weight: 600; font-size: 14px; background: #22d3ee; color: #0f172a; }
    .btn.secondary { background: rgba(148,163,184,.18); color: #f8fafc; border: 1px solid rgba(148,163,184,.3); }
  </style>
</head>
<body>
  <main class="card">
    <div class="icon">📱</div>
    <h1>Chế độ Chơi trực tiếp chỉ hỗ trợ trên điện thoại</h1>
    <p><strong>${titleText}</strong> ở chế độ Chơi trực tiếp không cần join room và chỉ khả dụng khi truy cập từ điện thoại. Vui lòng quay lại trang chính để quét mã QR mở trên điện thoại hoặc chọn Chơi tay cầm.</p>
    <div class="actions">
      <a class="btn" href="/">Quay về trang chính</a>
      ${controllerLink}
    </div>
  </main>
</body>
</html>`;
  return withSecurityHeaders(
    new Response(method === "HEAD" ? null : html, {
      status: 403,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }),
    url
  );
}

function withSecurityHeaders(response, url, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  // Preserve the site origin so embedded game assets remain debuggable.
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (url.protocol === "https:") {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v === null || v === undefined) {
      headers.delete(k);
    } else {
      headers.set(k, String(v));
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function jsonResponse(data, url, status = 200, extraHeaders = {}) {
  const resp = new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
  return withSecurityHeaders(resp, url, extraHeaders);
}

async function fetchStaticAsset(env, pathname) {
  const req = new Request(`https://assets.local${pathname}`, { method: "GET" });
  return env.ASSETS.fetch(req);
}

function parseCapabilityBool(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    if (s === "true" || s === "1") return true;
    if (s === "false" || s === "0" || s === "") return false;
  }
  return Boolean(val);
}

function resolvePlayCapabilities(game) {
  if (!game || typeof game !== "object") {
    return { allowDirectPlay: false, allowControllerPlay: false };
  }
  const hasExplicit =
    typeof game.allowDirectPlay === "boolean" ||
    typeof game.allowControllerPlay === "boolean";
  if (hasExplicit) {
    const allowDirectPlay =
      typeof game.allowDirectPlay === "boolean" ? game.allowDirectPlay : false;
    const allowControllerPlay =
      typeof game.allowControllerPlay === "boolean" ? game.allowControllerPlay : false;
    if (allowDirectPlay || allowControllerPlay) {
      return { allowDirectPlay, allowControllerPlay };
    }
  }
  const hasRoomPair = Boolean(game.screenUrl && game.controllerUrl);
  const isSoloOnly =
    game.mode === "solo_link" || (Boolean(game.playerUrl) && !hasRoomPair);
  if (isSoloOnly) {
    return { allowDirectPlay: true, allowControllerPlay: false };
  }
  if (hasRoomPair) {
    return { allowDirectPlay: Boolean(game.playerUrl), allowControllerPlay: true };
  }
  return { allowDirectPlay: true, allowControllerPlay: false };
}

function hydrateGameCapabilities(game) {
  if (!game || typeof game !== "object") return game;
  const { allowDirectPlay, allowControllerPlay } = resolvePlayCapabilities(game);
  const playerUrl = allowDirectPlay
    ? (game.playerUrl || game.screenUrl || null)
    : (game.playerUrl ?? null);
  return {
    ...game,
    allowDirectPlay,
    allowControllerPlay,
    playerUrl,
    requiresRoom: allowControllerPlay && !allowDirectPlay,
  };
}

async function loadGamesManifest(env) {
  let games = [];
  try {
    const res = await fetchStaticAsset(env, "/api/games.json");
    if (res.ok) {
      const data = await res.json();
      games = Array.isArray(data?.games) ? data.games : [];
    }
  } catch {
    games = [];
  }
  try {
    const store = env.PLATFORM_STORE.get(env.PLATFORM_STORE.idFromName("global"));
    const uploaded = await store.listAdminGames();
    const enabled = Array.isArray(uploaded) ? uploaded.filter((game) => game.enabled) : [];
    const baseIds = new Set(games.map((game) => game.id));
    games.push(...enabled.filter((game) => !baseIds.has(game.id)));
  } catch {
    // Keep the static catalog available if the optional uploaded-game catalog is unavailable.
  }
  return games.map((game) => hydrateGameCapabilities(game));
}

function isRoomPlayableGame(game) {
  return Boolean(
    game &&
    game.enabled !== false &&
    resolvePlayCapabilities(game).allowControllerPlay &&
    game.screenUrl &&
    game.controllerUrl
  );
}

async function loadRoomGamesManifest(env) {
  const games = await loadGamesManifest(env);
  return games.filter(isRoomPlayableGame);
}

const ADMIN_COOKIE_NAME = "gamehub_admin_session";
const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
const ADMIN_CATEGORIES = new Set(["action", "racing", "fps", "board", "casual", "multiplayer"]);

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function signAdminExpiry(secret, expiry) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return base64UrlEncode(await crypto.subtle.sign("HMAC", key, textEncoder.encode(String(expiry))));
}

async function hasAdminSession(request, env) {
  const secret = String(env.ADMIN_PASSWORD || "");
  if (secret.length < 8) return false;
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${ADMIN_COOKIE_NAME}=([^;]+)`));
  if (!match) return false;
  const [expiryText, signature, extra] = match[1].split(".");
  const expiry = Number(expiryText);
  if (extra || !Number.isInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      textEncoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    return await crypto.subtle.verify("HMAC", key, base64UrlDecode(signature), textEncoder.encode(String(expiry)));
  } catch {
    return false;
  }
}

function isSameOriginMutation(request, url) {
  const origin = request.headers.get("Origin");
  return !origin || origin.replace(/\/$/, "") === url.origin;
}

function uploadedGameIdIsValid(id) {
  const s = String(id || "");
  return s.length >= 1 && s.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
}

const EXTERNAL_GAME_MODES = new Set(["external_pair", "generated_controller", "solo_link"]);
const VALID_INPUT_MODES = new Set(["keyboard", "mouse", "touch", "controller"]);
const VALID_CONTROLLER_PRESETS = new Set(["dpad", "arcade", "joystick", "racing", "quiz", "touchpad"]);
const VALID_BRIDGE_MODES = new Set(["keyboard", "gamepad", "both"]);
const STANDARD_CONTROL_KEYS = new Set([
  "up", "down", "left", "right",
  "a", "b", "x", "y", "c", "d",
  "start", "select", "boost", "brake",
]);

const CONTROLLER_PRESET_DEFAULTS = {
  dpad: {
    orientation: "landscape",
    bridgeMode: "both",
    buttons: [
      { id: "a", label: "A", color: "#22c55e" },
      { id: "b", label: "B", color: "#ef4444" },
    ],
    players: [
      { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", a: "Space", b: "ShiftLeft", start: "Enter", select: "Escape" },
      { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", a: "KeyF", b: "KeyG", start: "Tab", select: "Backquote" },
      { up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL", a: "KeyU", b: "KeyO", start: "KeyP", select: "BracketLeft" },
      { up: "Numpad8", down: "Numpad5", left: "Numpad4", right: "Numpad6", a: "Numpad0", b: "NumpadDecimal", start: "NumpadEnter", select: "NumpadAdd" },
    ],
  },
  arcade: {
    orientation: "landscape",
    bridgeMode: "both",
    buttons: [
      { id: "a", label: "A", color: "#22c55e" },
      { id: "b", label: "B", color: "#ef4444" },
      { id: "x", label: "X", color: "#3b82f6" },
      { id: "y", label: "Y", color: "#f59e0b" },
    ],
    players: [
      { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", a: "KeyZ", b: "KeyX", x: "KeyC", y: "KeyV", start: "Enter", select: "ShiftRight" },
      { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", a: "KeyF", b: "KeyG", x: "KeyH", y: "KeyT", start: "Tab", select: "KeyR" },
      { up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL", a: "KeyU", b: "KeyO", x: "KeyN", y: "KeyM", start: "KeyP", select: "BracketLeft" },
      { up: "Numpad8", down: "Numpad5", left: "Numpad4", right: "Numpad6", a: "Numpad1", b: "Numpad2", x: "Numpad3", y: "Numpad0", start: "NumpadEnter", select: "NumpadAdd" },
    ],
  },
  joystick: {
    orientation: "landscape",
    bridgeMode: "both",
    buttons: [
      { id: "a", label: "A", color: "#22c55e" },
      { id: "b", label: "B", color: "#ef4444" },
      { id: "x", label: "X", color: "#3b82f6" },
      { id: "y", label: "Y", color: "#f59e0b" },
    ],
    players: [
      { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", a: "Space", b: "KeyX", x: "KeyZ", y: "ShiftLeft", start: "Enter", select: "Escape" },
      { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD", a: "KeyF", b: "KeyG", x: "KeyQ", y: "KeyE", start: "Tab", select: "KeyR" },
      { up: "KeyI", down: "KeyK", left: "KeyJ", right: "KeyL", a: "KeyU", b: "KeyO", x: "KeyN", y: "KeyM", start: "KeyP", select: "BracketLeft" },
      { up: "Numpad8", down: "Numpad5", left: "Numpad4", right: "Numpad6", a: "Numpad0", b: "Numpad1", x: "Numpad2", y: "Numpad3", start: "NumpadEnter", select: "NumpadAdd" },
    ],
  },
  racing: {
    orientation: "landscape",
    bridgeMode: "both",
    buttons: [
      { id: "a", label: "GAS", color: "#22c55e" },
      { id: "brake", label: "BRAKE", color: "#ef4444" },
      { id: "boost", label: "NITRO", color: "#f59e0b" },
    ],
    players: [
      { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", a: "ArrowUp", brake: "ArrowDown", boost: "Space", start: "Enter" },
      { left: "KeyA", right: "KeyD", up: "KeyW", down: "KeyS", a: "KeyW", brake: "KeyS", boost: "ShiftLeft", start: "Tab" },
      { left: "KeyJ", right: "KeyL", up: "KeyI", down: "KeyK", a: "KeyI", brake: "KeyK", boost: "KeyU", start: "KeyP" },
      { left: "Numpad4", right: "Numpad6", up: "Numpad8", down: "Numpad5", a: "Numpad8", brake: "Numpad5", boost: "Numpad0", start: "NumpadEnter" },
    ],
  },
  quiz: {
    orientation: "portrait",
    bridgeMode: "keyboard",
    buttons: [
      { id: "a", label: "A", color: "#ef4444" },
      { id: "b", label: "B", color: "#3b82f6" },
      { id: "c", label: "C", color: "#f59e0b" },
      { id: "d", label: "D", color: "#22c55e" },
    ],
    players: [
      { a: "Digit1", b: "Digit2", c: "Digit3", d: "Digit4", start: "Enter" },
      { a: "KeyQ", b: "KeyW", c: "KeyE", d: "KeyR", start: "Space" },
      { a: "KeyA", b: "KeyS", c: "KeyD", d: "KeyF", start: "KeyG" },
      { a: "KeyZ", b: "KeyX", c: "KeyC", d: "KeyV", start: "KeyB" },
    ],
  },
  touchpad: {
    orientation: "landscape",
    bridgeMode: "both",
    buttons: [
      { id: "a", label: "CLICK", color: "#22d3ee" },
      { id: "b", label: "ALT", color: "#8b5cf6" },
    ],
    players: [
      { a: "Space", b: "ShiftLeft", start: "Enter", select: "Escape" },
      { a: "KeyF", b: "KeyG", start: "Tab", select: "Backquote" },
    ],
  },
};

function isLocalWorkerRequest(url) {
  const host = String(url?.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function isPrivateIpv4(host) {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  const d = Number(m[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(rawHost) {
  if (!rawHost.includes(":")) return false;
  const host = rawHost.toLowerCase();
  if (
    host === "::" ||
    host === "::1" ||
    host === "0:0:0:0:0:0:0:0" ||
    host === "0:0:0:0:0:0:0:1"
  ) {
    return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  if (/^ff[0-9a-f]{2}:/.test(host)) return true;
  if (host.startsWith("::ffff:") || /^(?:0*:)+ffff:/.test(host)) return true;
  if (host.startsWith("64:ff9b:") || host.startsWith("100::")) return true;
  if (host.startsWith("2001:db8:") || host.startsWith("2002:")) return true;
  return false;
}

function isBlockedHostname(rawHost, allowLocal = false) {
  const host = String(rawHost || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!host) return true;
  const isLocalLoopback = host === "localhost" || host === "127.0.0.1";
  if (isLocalLoopback) return !allowLocal;
  if (host === "::1" || host.endsWith(".localhost")) return true;
  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }
  if (isPrivateIpv4(host)) return true;
  if (isPrivateIpv6(host)) return true;
  // Require a dot in public domain names (blocks bare intranet hostnames like http://redis)
  if (!host.includes(".") && !host.includes(":")) return true;
  return false;
}

function validateExternalUrl(rawUrl, options = {}) {
  const { allowLocal = false, allowRelative = false } = options;
  if (typeof rawUrl !== "string") {
    return { ok: false, error: "URL phải là chuỗi hợp lệ." };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return { ok: false, error: "URL không hợp lệ hoặc quá dài." };
  }
  if (allowRelative && trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return { ok: true, url: trimmed, isRelative: true, origin: null };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Định dạng URL không hợp lệ." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "URL không được chứa thông tin đăng nhập." };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const isLocalLoopback = host === "localhost" || host === "127.0.0.1";
  if (parsed.protocol === "http:") {
    if (!(allowLocal && isLocalLoopback)) {
      return { ok: false, error: "URL game phải dùng giao thức HTTPS." };
    }
  } else if (parsed.protocol !== "https:") {
    return { ok: false, error: "Chỉ chấp nhận URL https:// (hoặc http://localhost khi chạy local)." };
  }
  if (isBlockedHostname(host, allowLocal)) {
    return { ok: false, error: "Địa chỉ host/IP nội bộ không được phép truy cập." };
  }
  return {
    ok: true,
    url: parsed.toString(),
    parsed,
    origin: parsed.origin,
    isRelative: false,
  };
}

async function safeExternalFetch(targetUrl, options = {}) {
  const {
    method = "GET",
    allowLocal = false,
    timeoutMs = 5000,
    maxRedirects = 4,
    headers = {},
  } = options;

  let currentUrl = targetUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = validateExternalUrl(currentUrl, { allowLocal });
    if (!check.ok) {
      throw new Error(check.error);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort("timeout"), timeoutMs);
    let response;
    try {
      response = await fetch(check.url, {
        method,
        headers: {
          "User-Agent": "WebGameBase-Hub/1.0",
          ...headers,
        },
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("Location");
      try { response.body?.cancel(); } catch {}
      if (!location || hop === maxRedirects) {
        return { response, finalUrl: check.url };
      }
      try {
        currentUrl = new URL(location, check.url).toString();
      } catch {
        throw new Error("Redirect URL không hợp lệ.");
      }
      continue;
    }
    return { response, finalUrl: check.url };
  }
  throw new Error("Quá nhiều chuyển hướng.");
}

async function readResponseTextWithLimit(response, maxBytes, truncateOk = false) {
  if (!response || !response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let total = 0;
  let out = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        if (truncateOk) {
          const slice = value.subarray(0, Math.max(0, maxBytes - total));
          out += decoder.decode(slice, { stream: false });
          try { await reader.cancel(); } catch {}
          return out;
        }
        try { await reader.cancel(); } catch {}
        return null;
      }
      total += value.byteLength;
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    return out;
  } catch {
    try { await reader.cancel(); } catch {}
    return truncateOk ? out : null;
  }
}

function parseFrameAncestorsDirectives(cspHeader) {
  if (!cspHeader) return [];
  const results = [];
  const re = /(?:^|[;,])\s*frame-ancestors\s+([^;,]+)/gi;
  let m;
  while ((m = re.exec(cspHeader)) !== null) {
    const val = m[1].trim();
    if (val) results.push(val);
  }
  return results;
}

function cspSourceMatchesOrigin(tokenRaw, targetOrigin, hubUrl) {
  const token = String(tokenRaw || "").trim().toLowerCase();
  if (!token || token === "'none'") return false;
  if (token === "*") return true;
  if (token === "'self'") return targetOrigin.toLowerCase() === hubUrl.origin.toLowerCase();
  if (token === "https:" || token === "http:") return hubUrl.protocol === token;

  // Scheme + host (+ optional port) or bare host
  const hubHost = hubUrl.hostname.toLowerCase();
  const hubPort = hubUrl.port || (hubUrl.protocol === "https:" ? "443" : "80");
  let scheme = null;
  let rest = token;
  const schemeIdx = rest.indexOf("://");
  if (schemeIdx !== -1) {
    scheme = rest.slice(0, schemeIdx + 1);
    rest = rest.slice(schemeIdx + 3);
  }
  if (scheme && scheme !== hubUrl.protocol) return false;
  rest = rest.split("/")[0];
  let hostPattern = rest;
  let portPattern = null;
  const colonIdx = rest.lastIndexOf(":");
  if (colonIdx !== -1 && !rest.includes("]")) {
    hostPattern = rest.slice(0, colonIdx);
    portPattern = rest.slice(colonIdx + 1);
  }
  if (portPattern && portPattern !== "*" && portPattern !== hubPort) return false;
  if (hostPattern.startsWith("*.")) {
    const suffix = hostPattern.slice(1);
    return hubHost.endsWith(suffix) && hubHost.length > suffix.length;
  }
  return hostPattern === hubHost;
}

function analyzeFramingHeaders(headers, targetOrigin, hubUrl) {
  const xFrameOptions = headers.get("x-frame-options") || null;
  const csp = headers.get("content-security-policy") || null;
  const frameAncestorsList = parseFrameAncestorsDirectives(csp);
  const frameAncestors = frameAncestorsList.length ? frameAncestorsList.join(" ; ") : null;

  let embeddable = true;
  let embedReason = null;

  if (frameAncestorsList.length > 0) {
    for (const policy of frameAncestorsList) {
      const tokens = policy.split(/\s+/).filter(Boolean);
      const allows = tokens.some((tok) => cspSourceMatchesOrigin(tok, targetOrigin, hubUrl));
      if (!allows) {
        embeddable = false;
        embedReason = `Blocked by CSP frame-ancestors (${policy})`;
        break;
      }
    }
  } else if (xFrameOptions) {
    const upper = xFrameOptions.trim().toUpperCase();
    if (upper.includes("DENY")) {
      embeddable = false;
      embedReason = "Blocked by X-Frame-Options: DENY";
    } else if (upper.includes("SAMEORIGIN") && targetOrigin.toLowerCase() !== hubUrl.origin.toLowerCase()) {
      embeddable = false;
      embedReason = "Blocked by X-Frame-Options: SAMEORIGIN";
    } else if (upper.startsWith("ALLOW-FROM")) {
      const allowedTarget = xFrameOptions.trim().slice("ALLOW-FROM".length).trim().replace(/\/+$/, "").toLowerCase();
      if (allowedTarget !== hubUrl.origin.toLowerCase()) {
        embeddable = false;
        embedReason = `Restricted by X-Frame-Options: ${xFrameOptions.trim()}`;
      }
    }
  }

  return { xFrameOptions, csp, frameAncestors, embeddable, embedReason };
}

function decodeHtmlEntitiesBasic(str) {
  return String(str || "")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractHtmlMetadata(html, baseUrl) {
  const snippet = String(html || "");
  const titleMatch = snippet.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntitiesBasic(titleMatch[1]).slice(0, 80) : null;

  const descMatch =
    snippet.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    snippet.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i) ||
    snippet.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const description = descMatch ? decodeHtmlEntitiesBasic(descMatch[1]).slice(0, 500) : "";

  const iconMatch =
    snippet.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i) ||
    snippet.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["']/i);
  const ogImageMatch =
    snippet.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    snippet.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);

  let iconUrl = null;
  if (iconMatch && iconMatch[1]) {
    try { iconUrl = new URL(iconMatch[1].trim(), baseUrl).toString(); } catch {}
  }
  let backgroundUrl = null;
  if (ogImageMatch && ogImageMatch[1]) {
    try { backgroundUrl = new URL(ogImageMatch[1].trim(), baseUrl).toString(); } catch {}
  }

  return {
    title,
    description,
    iconUrl,
    backgroundUrl,
    hasGameClient: /game-client\.js/i.test(snippet),
    hasUniversalBridge: /universal-bridge\.js/i.test(snippet),
  };
}

function deriveBaseDirUrl(finalUrl) {
  const u = new URL(finalUrl);
  u.hash = "";
  u.search = "";
  if (u.pathname.endsWith("/")) return u.toString();
  const lastSlash = u.pathname.lastIndexOf("/");
  const lastSeg = u.pathname.slice(lastSlash + 1);
  if (lastSeg.includes(".")) {
    u.pathname = u.pathname.slice(0, lastSlash + 1);
    return u.toString();
  }
  u.pathname = `${u.pathname}/`;
  return u.toString();
}

function slugifyGameId(raw, fallback = "external-game") {
  const slug = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return uploadedGameIdIsValid(slug) ? slug : fallback;
}

function normalizeControllerConfig(raw, maxPlayers = 2) {
  const preset = VALID_CONTROLLER_PRESETS.has(String(raw?.preset || ""))
    ? String(raw.preset)
    : "dpad";
  const defaults = CONTROLLER_PRESET_DEFAULTS[preset];
  const orientation =
    raw?.orientation === "portrait" || raw?.orientation === "landscape"
      ? raw.orientation
      : defaults.orientation;
  const bridgeMode = VALID_BRIDGE_MODES.has(String(raw?.bridgeMode || ""))
    ? String(raw.bridgeMode)
    : defaults.bridgeMode;

  let buttons = defaults.buttons.map((btn) => ({ ...btn }));
  if (Array.isArray(raw?.buttons) && raw.buttons.length > 0) {
    const cleaned = [];
    const seen = new Set();
    for (const item of raw.buttons) {
      if (!item || typeof item !== "object") continue;
      const btnId = String(item.id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 16);
      if (!btnId || seen.has(btnId)) continue;
      seen.add(btnId);
      const label = sanitizePlainText(item.label || btnId.toUpperCase(), 16) || btnId.toUpperCase();
      const color = /^#[0-9a-f]{6}$/i.test(String(item.color || "")) ? String(item.color) : "#22d3ee";
      cleaned.push({ id: btnId, label, color });
      if (cleaned.length >= 8) break;
    }
    if (cleaned.length > 0) buttons = cleaned;
  }

  const allowedKeys = new Set(STANDARD_CONTROL_KEYS);
  for (const btn of buttons) allowedKeys.add(btn.id);

  const targetCount = Math.max(1, Math.min(16, Math.max(Number(maxPlayers) || 1, Array.isArray(raw?.players) ? raw.players.length : 0)));
  const fillUpTo = Math.min(targetCount, Math.max(defaults.players.length, Array.isArray(raw?.players) ? raw.players.length : 0));
  const players = [];
  for (let i = 0; i < fillUpTo; i++) {
    const fallbackMap = defaults.players[i] || defaults.players[defaults.players.length - 1] || {};
    const supplied = Array.isArray(raw?.players) ? raw.players[i] : null;
    if (supplied && typeof supplied === "object" && !Array.isArray(supplied)) {
      const cleanedMap = {};
      for (const [ctrlKey, codeVal] of Object.entries(supplied)) {
        const cleanCtrl = String(ctrlKey || "").trim().toLowerCase();
        if (!allowedKeys.has(cleanCtrl)) continue;
        const cleanCode = String(codeVal || "").trim();
        if (/^[A-Za-z0-9_]{1,24}$/.test(cleanCode)) {
          cleanedMap[cleanCtrl] = cleanCode;
        }
      }
      players.push(Object.keys(cleanedMap).length > 0 ? cleanedMap : { ...fallbackMap });
    } else {
      players.push({ ...fallbackMap });
    }
  }

  return {
    preset,
    orientation,
    bridgeMode,
    buttons,
    players,
  };
}

function buildExternalGameRecord(body, options = {}) {
  const { allowLocal = false, existing = null } = options;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Payload JSON không hợp lệ." };
  }
  if (body.source !== undefined && body.source !== "external") {
    return { ok: false, error: "Endpoint JSON chỉ hỗ trợ source: 'external'." };
  }

  const id = existing
    ? existing.id
    : String(body.id || "").trim().toLowerCase();
  if (!uploadedGameIdIsValid(id)) {
    return { ok: false, error: "ID không hợp lệ (chỉ dùng chữ thường, số, dấu gạch ngang, tối đa 48 ký tự)." };
  }

  const hasDirectInput = body.allowDirectPlay !== undefined;
  const hasControllerInput = body.allowControllerPlay !== undefined;
  const existingCaps = existing ? resolvePlayCapabilities(existing) : null;

  if (
    body.mode !== undefined &&
    body.mode !== null &&
    String(body.mode).trim() !== "" &&
    !EXTERNAL_GAME_MODES.has(String(body.mode).trim())
  ) {
    return { ok: false, error: "mode phải là external_pair, generated_controller hoặc solo_link." };
  }

  let allowDirectPlay;
  let allowControllerPlay;
  let mode;

  if (!hasDirectInput && !hasControllerInput) {
    const rawMode = String(body.mode ?? existing?.mode ?? "").trim();
    if (!EXTERNAL_GAME_MODES.has(rawMode)) {
      return { ok: false, error: "mode phải là external_pair, generated_controller hoặc solo_link." };
    }
    mode = rawMode;
    if (existing && (body.mode === undefined || rawMode === existing.mode)) {
      allowDirectPlay = existingCaps.allowDirectPlay;
      allowControllerPlay = existingCaps.allowControllerPlay;
    } else {
      allowDirectPlay = rawMode === "solo_link";
      allowControllerPlay = rawMode !== "solo_link";
    }
  } else {
    allowDirectPlay = hasDirectInput
      ? parseCapabilityBool(body.allowDirectPlay)
      : (existingCaps ? existingCaps.allowDirectPlay : false);
    allowControllerPlay = hasControllerInput
      ? parseCapabilityBool(body.allowControllerPlay)
      : (existingCaps ? existingCaps.allowControllerPlay : false);

    if (!allowDirectPlay && !allowControllerPlay) {
      return {
        ok: false,
        error: "Phải chọn ít nhất một chế độ: Chơi trực tiếp hoặc Chơi tay cầm.",
      };
    }

    if (allowDirectPlay && !allowControllerPlay) {
      mode = "solo_link";
    } else {
      const candidateMode = String(body.mode ?? existing?.mode ?? "").trim();
      if (candidateMode !== "generated_controller" && candidateMode !== "external_pair") {
        return {
          ok: false,
          error: "Chế độ Chơi tay cầm yêu cầu mode là generated_controller hoặc external_pair.",
        };
      }
      mode = candidateMode;
    }
  }

  const name = String(body.name ?? existing?.name ?? "").trim().slice(0, 80);
  if (!name) {
    return { ok: false, error: "Tên game không được để trống." };
  }
  const nameEn = String(
    body.name_i18n?.en ?? (body.name !== undefined ? name : existing?.name_i18n?.en) ?? name
  ).trim().slice(0, 80) || name;
  const nameVi = String(
    body.name_i18n?.vi ?? body.nameVi ?? (body.name !== undefined && !existing?.name_i18n?.vi ? name : existing?.name_i18n?.vi) ?? name
  ).trim().slice(0, 80) || name;

  const description = String(body.description ?? existing?.description ?? "").trim().slice(0, 500);
  const descriptionEn = String(
    body.description_i18n?.en ?? (body.description !== undefined ? description : existing?.description_i18n?.en) ?? description
  ).trim().slice(0, 500);
  const descriptionVi = String(
    body.description_i18n?.vi ?? body.descriptionVi ?? (body.description !== undefined && !existing?.description_i18n?.vi ? description : existing?.description_i18n?.vi) ?? description
  ).trim().slice(0, 500);

  const author = String(body.author ?? existing?.author ?? "Game Library").trim().slice(0, 80) || "Game Library";
  const category = String(body.category ?? existing?.category ?? "casual").trim();
  if (!ADMIN_CATEGORIES.has(category)) {
    return { ok: false, error: "Thể loại game không hợp lệ." };
  }

  const defaultPlayMode = mode === "solo_link" ? "offline" : "same_room";
  const playMode = String(body.playMode ?? existing?.playMode ?? defaultPlayMode).trim();
  if (!["offline", "same_room", "online"].includes(playMode)) {
    return { ok: false, error: "playMode phải là offline, same_room hoặc online." };
  }

  const enabled = body.enabled !== undefined
    ? Boolean(body.enabled)
    : (existing ? Boolean(existing.enabled) : true);

  let minPlayers;
  let maxPlayers;
  let screenUrl = null;
  let controllerUrl = null;
  let playerUrl = null;
  let controllerConfig = null;
  let launchMode = "iframe";

  const firstNonEmptyStr = (...vals) => {
    for (const v of vals) {
      if (typeof v === "string" && v.trim() !== "") return v.trim();
    }
    return "";
  };

  if (allowDirectPlay && !allowControllerPlay) {
    // Direct-only (true, false)
    minPlayers = 1;
    maxPlayers = 1;
    screenUrl = null;
    controllerUrl = null;
    controllerConfig = null;
    const rawPlayerUrl =
      body.playerUrl !== undefined
        ? (
            firstNonEmptyStr(body.playerUrl, body.screenUrl) ||
            (body.playerUrl === null ? firstNonEmptyStr(existing?.playerUrl, existing?.screenUrl) : "")
          )
        : firstNonEmptyStr(existing?.playerUrl, body.screenUrl, existing?.screenUrl);
    const checkPlayer = validateExternalUrl(rawPlayerUrl, { allowLocal });
    if (!checkPlayer.ok) {
      return { ok: false, error: `playerUrl không hợp lệ: ${checkPlayer.error}` };
    }
    playerUrl = checkPlayer.url;
    const rawLaunch = body.launchMode !== undefined ? body.launchMode : existing?.launchMode;
    launchMode = rawLaunch === "new_tab" ? "new_tab" : "iframe";
  } else {
    // Controller-only (false, true) or Both (true, true)
    if (mode === "external_pair") {
      const existingWasPair = existing && existing.mode !== "solo_link";
      const rawMin = body.minPlayers !== undefined ? Number(body.minPlayers) : (existingWasPair ? (existing.minPlayers ?? 1) : 1);
      const rawMax = body.maxPlayers !== undefined
        ? Number(body.maxPlayers)
        : (existingWasPair ? (existing.maxPlayers ?? Math.max(Math.floor(rawMin) || 1, 2)) : Math.max(Math.floor(rawMin) || 1, 2));
      if (!Number.isFinite(rawMin) || rawMin < 1 || rawMin > 16) {
        return { ok: false, error: "minPlayers phải từ 1 đến 16." };
      }
      if (!Number.isFinite(rawMax) || rawMax < Math.floor(rawMin) || rawMax > 16) {
        return { ok: false, error: "maxPlayers phải lớn hơn hoặc bằng minPlayers (tối đa 16)." };
      }
      minPlayers = Math.floor(rawMin);
      maxPlayers = Math.floor(rawMax);

      const rawScreenUrl = body.screenUrl !== undefined ? body.screenUrl : existing?.screenUrl;
      const checkScreen = validateExternalUrl(rawScreenUrl, { allowLocal });
      if (!checkScreen.ok) {
        return { ok: false, error: `screenUrl không hợp lệ: ${checkScreen.error}` };
      }
      const rawControllerUrl = body.controllerUrl !== undefined ? body.controllerUrl : existing?.controllerUrl;
      const checkController = validateExternalUrl(rawControllerUrl, { allowLocal });
      if (!checkController.ok) {
        return { ok: false, error: `controllerUrl không hợp lệ: ${checkController.error}` };
      }
      screenUrl = checkScreen.url;
      controllerUrl = checkController.url;
    } else {
      // generated_controller
      const rawMin = body.minPlayers !== undefined ? Number(body.minPlayers) : (existing?.minPlayers ?? 1);
      const rawMax = body.maxPlayers !== undefined ? Number(body.maxPlayers) : (existing?.maxPlayers ?? Math.max(rawMin || 1, 2));
      if (!Number.isFinite(rawMin) || rawMin < 1 || rawMin > 16) {
        return { ok: false, error: "minPlayers phải từ 1 đến 16." };
      }
      if (!Number.isFinite(rawMax) || rawMax < Math.floor(rawMin) || rawMax > 16) {
        return { ok: false, error: "maxPlayers phải lớn hơn hoặc bằng minPlayers (tối đa 16)." };
      }
      minPlayers = Math.floor(rawMin);
      maxPlayers = Math.floor(rawMax);

      const rawScreenUrl = body.screenUrl !== undefined ? body.screenUrl : existing?.screenUrl;
      const checkScreen = validateExternalUrl(rawScreenUrl, { allowLocal });
      if (!checkScreen.ok) {
        return { ok: false, error: `screenUrl không hợp lệ: ${checkScreen.error}` };
      }
      screenUrl = checkScreen.url;
      controllerUrl = `/universal-controller.html?game=${encodeURIComponent(id)}`;
      const rawCfg = body.controllerConfig !== undefined ? body.controllerConfig : existing?.controllerConfig;
      controllerConfig = normalizeControllerConfig(rawCfg, maxPlayers);
    }

    if (allowDirectPlay) {
      // Both (true, true): optional playerUrl, defaults to screenUrl when empty/omitted
      if (body.playerUrl !== undefined) {
        if (body.playerUrl !== null && String(body.playerUrl).trim() !== "") {
          const checkPlayer = validateExternalUrl(body.playerUrl, { allowLocal });
          if (!checkPlayer.ok) {
            return { ok: false, error: `playerUrl không hợp lệ: ${checkPlayer.error}` };
          }
          playerUrl = checkPlayer.url;
        } else {
          playerUrl = screenUrl;
        }
      } else if (existing?.playerUrl && existing.playerUrl !== existing.screenUrl) {
        const checkExistingPlayer = validateExternalUrl(existing.playerUrl, { allowLocal });
        playerUrl = checkExistingPlayer.ok ? checkExistingPlayer.url : screenUrl;
      } else {
        playerUrl = screenUrl;
      }
      const rawLaunch = body.launchMode !== undefined ? body.launchMode : existing?.launchMode;
      launchMode = rawLaunch === "new_tab" ? "new_tab" : "iframe";
    } else {
      // Controller-only (false, true)
      playerUrl = null;
      launchMode = "iframe";
    }
  }

  let baseUrl = null;
  const rawBaseUrl = body.baseUrl !== undefined ? body.baseUrl : existing?.baseUrl;
  if (rawBaseUrl !== null && rawBaseUrl !== undefined && String(rawBaseUrl).trim() !== "") {
    const checkBase = validateExternalUrl(String(rawBaseUrl), { allowLocal });
    if (!checkBase.ok) return { ok: false, error: `baseUrl không hợp lệ: ${checkBase.error}` };
    baseUrl = checkBase.url;
  }

  let iconUrl = null;
  const rawIconUrl = body.iconUrl !== undefined ? body.iconUrl : existing?.iconUrl;
  if (rawIconUrl !== null && rawIconUrl !== undefined && String(rawIconUrl).trim() !== "") {
    const checkIcon = validateExternalUrl(String(rawIconUrl), { allowLocal, allowRelative: true });
    if (!checkIcon.ok) return { ok: false, error: `iconUrl không hợp lệ: ${checkIcon.error}` };
    iconUrl = checkIcon.url;
  }

  let backgroundUrl = null;
  const rawBgUrl = body.backgroundUrl !== undefined ? body.backgroundUrl : existing?.backgroundUrl;
  if (rawBgUrl !== null && rawBgUrl !== undefined && String(rawBgUrl).trim() !== "") {
    const checkBg = validateExternalUrl(String(rawBgUrl), { allowLocal, allowRelative: true });
    if (!checkBg.ok) return { ok: false, error: `backgroundUrl không hợp lệ: ${checkBg.error}` };
    backgroundUrl = checkBg.url;
  }

  let translationUrl = null;
  const rawTransUrl = body.translationUrl !== undefined ? body.translationUrl : existing?.translationUrl;
  if (rawTransUrl !== null && rawTransUrl !== undefined && String(rawTransUrl).trim() !== "") {
    const checkTrans = validateExternalUrl(String(rawTransUrl), { allowLocal });
    if (!checkTrans.ok) return { ok: false, error: `translationUrl không hợp lệ: ${checkTrans.error}` };
    translationUrl = checkTrans.url;
  }

  const rawOrientation = body.orientation ?? existing?.orientation ?? controllerConfig?.orientation ?? "landscape";
  const orientation = rawOrientation === "portrait" ? "portrait" : "landscape";
  const rawAccent = String(body.accent ?? existing?.accent ?? "#22d3ee").trim();
  const accent = /^#[0-9a-f]{6}$/i.test(rawAccent) ? rawAccent : "#22d3ee";

  const rawInputModes = body.inputModes !== undefined ? body.inputModes : existing?.inputModes;
  let inputModes = Array.isArray(rawInputModes)
    ? [...new Set(rawInputModes.map((m) => String(m)).filter((m) => VALID_INPUT_MODES.has(m)))]
    : [];
  if (!inputModes.length) {
    inputModes = mode === "solo_link" ? ["keyboard", "mouse", "touch"] : ["controller", "touch"];
  }

  const categoryTag = category === "casual" ? "puzzle" : category;
  const defaultTags = [
    categoryTag,
    mode === "solo_link" ? "single-player" : (playMode === "online" ? "online" : "local"),
    minPlayers === maxPlayers ? `${minPlayers}P` : `${minPlayers}-${maxPlayers}P`,
    ...(mode === "generated_controller" ? ["auto-controller"] : []),
    "external",
  ];
  const rawTags = body.tags !== undefined ? body.tags : existing?.tags;
  let tags = Array.isArray(rawTags)
    ? [...new Set(rawTags.map((t) => sanitizePlainText(t, 24)).filter(Boolean))].slice(0, 10)
    : [];
  if (!tags.length) tags = [...new Set(defaultTags)];

  const allowedOriginsSet = new Set();
  for (const candidateUrl of [screenUrl, controllerUrl, playerUrl]) {
    if (candidateUrl && /^https?:\/\//i.test(candidateUrl)) {
      try {
        allowedOriginsSet.add(new URL(candidateUrl).origin);
      } catch {}
    }
  }
  const allowedOrigins = [...allowedOriginsSet];

  const now = Date.now();
  const record = {
    id,
    source: "external",
    enabled,
    mode,
    allowDirectPlay,
    allowControllerPlay,
    name,
    name_i18n: { en: nameEn, vi: nameVi },
    description,
    description_i18n: { en: descriptionEn, vi: descriptionVi },
    author,
    category,
    playMode,
    minPlayers,
    maxPlayers,
    orientation,
    accent,
    inputModes,
    tags,
    baseUrl,
    screenUrl,
    controllerUrl,
    playerUrl,
    launchMode,
    iconUrl,
    backgroundUrl,
    translationUrl,
    hasTranslation: Boolean(translationUrl),
    controllerConfig,
    allowedOrigins,
    requiresRoom: allowControllerPlay && !allowDirectPlay,
    engine: sanitizePlainText(body.engine ?? existing?.engine ?? "external", 32) || "external",
    createdAt: existing ? Number(existing.createdAt) || now : now,
    updatedAt: now,
  };
  return { ok: true, game: record };
}

async function probeHtmlSibling(targetUrl, allowLocal) {
  try {
    let { response } = await safeExternalFetch(targetUrl, {
      method: "HEAD",
      allowLocal,
      timeoutMs: 3000,
    });
    if (response.status === 405 || response.status === 501) {
      try { response.body?.cancel(); } catch {}
      ({ response } = await safeExternalFetch(targetUrl, {
        method: "GET",
        allowLocal,
        timeoutMs: 3000,
      }));
    }
    const ct = String(response.headers.get("content-type") || "").toLowerCase();
    const ok = response.ok && (!ct || ct.includes("text/html") || ct.includes("application/xhtml"));
    try { response.body?.cancel(); } catch {}
    return ok ? targetUrl : null;
  } catch {
    return null;
  }
}

async function probeJsonSibling(targetUrl, allowLocal) {
  try {
    const { response } = await safeExternalFetch(targetUrl, {
      method: "GET",
      allowLocal,
      timeoutMs: 3500,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      try { response.body?.cancel(); } catch {}
      return null;
    }
    const text = await readResponseTextWithLimit(response, 128 * 1024, false);
    if (!text) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function handleProbeLink(request, env, url) {
  let body;
  try { body = await request.json(); } catch { body = {}; }
  const allowLocal = isLocalWorkerRequest(url);
  const check = validateExternalUrl(body?.url, { allowLocal });
  if (!check.ok) {
    return jsonResponse({ error: check.error }, url, 400);
  }

  let primaryRes;
  let finalUrl;
  try {
    const fetched = await safeExternalFetch(check.url, {
      method: "GET",
      allowLocal,
      timeoutMs: 5000,
      headers: { Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
    });
    primaryRes = fetched.response;
    finalUrl = fetched.finalUrl;
  } catch (err) {
    return jsonResponse(
      { error: `Không thể kết nối tới URL: ${err?.message || "Network error"}` },
      url,
      502
    );
  }

  const finalParsed = new URL(finalUrl);
  const finalOrigin = finalParsed.origin;
  const contentType = String(primaryRes.headers.get("content-type") || "");
  const configuredGameOrigin = parseConfiguredGameOrigin(env);
  const framingHubUrl = configuredGameOrigin ? new URL(configuredGameOrigin) : url;
  const framing = analyzeFramingHeaders(primaryRes.headers, finalOrigin, framingHubUrl);

  let htmlMeta = {
    title: null,
    description: "",
    iconUrl: null,
    backgroundUrl: null,
    hasGameClient: false,
    hasUniversalBridge: false,
  };
  let primaryManifest = null;
  const isHtmlPrimary = contentType.toLowerCase().includes("text/html") || contentType.toLowerCase().includes("application/xhtml");
  const isJsonPrimary = contentType.toLowerCase().includes("application/json") || finalParsed.pathname.toLowerCase().endsWith("/game.json");

  if (isJsonPrimary) {
    const jsonText = await readResponseTextWithLimit(primaryRes, 128 * 1024, false);
    if (jsonText) {
      try {
        const parsed = JSON.parse(jsonText);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          primaryManifest = parsed;
        }
      } catch {}
    }
  } else if (isHtmlPrimary) {
    const htmlSnippet = await readResponseTextWithLimit(primaryRes, 64 * 1024, true);
    htmlMeta = extractHtmlMetadata(htmlSnippet, finalUrl);
  } else {
    try { primaryRes.body?.cancel(); } catch {}
  }

  const baseDirUrl = deriveBaseDirUrl(finalUrl);
  const normalizedFinalNoQuery = `${finalParsed.origin}${finalParsed.pathname}`;
  const gameJsonCandidate = new URL("game.json", baseDirUrl).toString();
  const screenCandidate = new URL("screen.html", baseDirUrl).toString();
  const controllerCandidate = new URL("controller.html", baseDirUrl).toString();
  const playerCandidate = new URL("player.html", baseDirUrl).toString();
  const translationCandidate = new URL("translation.json", baseDirUrl).toString();

  const [manifestSibling, screenProbe, controllerProbe, playerProbe, translationProbe] = await Promise.all([
    primaryManifest ? Promise.resolve(primaryManifest) : probeJsonSibling(gameJsonCandidate, allowLocal),
    normalizedFinalNoQuery === screenCandidate && primaryRes.ok && isHtmlPrimary
      ? Promise.resolve(screenCandidate)
      : probeHtmlSibling(screenCandidate, allowLocal),
    normalizedFinalNoQuery === controllerCandidate && primaryRes.ok && isHtmlPrimary
      ? Promise.resolve(controllerCandidate)
      : probeHtmlSibling(controllerCandidate, allowLocal),
    normalizedFinalNoQuery === playerCandidate && primaryRes.ok && isHtmlPrimary
      ? Promise.resolve(playerCandidate)
      : probeHtmlSibling(playerCandidate, allowLocal),
    probeJsonSibling(translationCandidate, allowLocal).then((obj) => (obj ? translationCandidate : null)),
  ]);

  let detectedScreen = screenProbe;
  let detectedController = controllerProbe;
  let detectedPlayer = playerProbe;

  // Guard against SPA catch-all servers returning 200 text/html for any path
  if (detectedScreen && detectedController && detectedPlayer) {
    const bogusProbe = await probeHtmlSibling(
      new URL("__webgamebase_nonexistent_probe__.html", baseDirUrl).toString(),
      allowLocal
    );
    if (bogusProbe) {
      detectedScreen = normalizedFinalNoQuery === screenCandidate ? screenCandidate : null;
      detectedController = normalizedFinalNoQuery === controllerCandidate ? controllerCandidate : null;
      detectedPlayer = normalizedFinalNoQuery === playerCandidate ? playerCandidate : null;
    }
  }

  const manifestData = manifestSibling || null;
  const resolveManifestUrl = (relOrAbs) => {
    if (!relOrAbs || typeof relOrAbs !== "string") return null;
    try {
      const resolved = new URL(relOrAbs.trim(), baseDirUrl).toString();
      const v = validateExternalUrl(resolved, { allowLocal });
      return v.ok ? v.url : null;
    } catch {
      return null;
    }
  };

  const manifestScreen = resolveManifestUrl(manifestData?.screenUrl);
  const manifestController = resolveManifestUrl(manifestData?.controllerUrl);
  const manifestPlayer = resolveManifestUrl(manifestData?.playerUrl);
  const effectiveScreen = manifestScreen || detectedScreen;
  const effectiveController = manifestController || detectedController;
  const effectivePlayer = manifestPlayer || detectedPlayer;
  const primaryIsHtmlScreen = isHtmlPrimary && primaryRes.ok
    && normalizedFinalNoQuery !== controllerCandidate
    && normalizedFinalNoQuery !== playerCandidate;
  const hasExternalPair = Boolean(effectiveController && (effectiveScreen || primaryIsHtmlScreen));

  let suggestedMode;
  if (manifestData?.mode && EXTERNAL_GAME_MODES.has(manifestData.mode)) {
    suggestedMode = manifestData.mode;
  } else if (!framing.embeddable && !hasExternalPair) {
    suggestedMode = "solo_link";
  } else if (hasExternalPair) {
    suggestedMode = "external_pair";
  } else if (effectiveScreen && !effectiveController) {
    suggestedMode = "generated_controller";
  } else if (effectivePlayer && !effectiveScreen) {
    suggestedMode = "solo_link";
  } else if (htmlMeta.hasUniversalBridge || manifestData?.controllerConfig || manifestData?.allowControllerPlay === true) {
    suggestedMode = "generated_controller";
  } else {
    suggestedMode = "solo_link";
  }

  let suggestedAllowDirectPlay =
    typeof manifestData?.allowDirectPlay === "boolean"
      ? manifestData.allowDirectPlay
      : (suggestedMode === "solo_link" || Boolean(effectivePlayer));
  let suggestedAllowControllerPlay =
    typeof manifestData?.allowControllerPlay === "boolean"
      ? manifestData.allowControllerPlay
      : (suggestedMode !== "solo_link");
  if (!suggestedAllowDirectPlay && !suggestedAllowControllerPlay) {
    suggestedAllowDirectPlay = suggestedMode === "solo_link" || Boolean(effectivePlayer);
    suggestedAllowControllerPlay = suggestedMode !== "solo_link";
    if (!suggestedAllowDirectPlay && !suggestedAllowControllerPlay) {
      suggestedAllowDirectPlay = true;
    }
  }
  if (suggestedAllowDirectPlay && !suggestedAllowControllerPlay) {
    suggestedMode = "solo_link";
  } else if (suggestedAllowControllerPlay && suggestedMode === "solo_link") {
    suggestedMode = hasExternalPair
      ? "external_pair"
      : "generated_controller";
  }

  const pathSeg = finalParsed.pathname.split("/").filter(Boolean).pop() || "";
  const cleanSeg = pathSeg.replace(/\.[a-z0-9]+$/i, "");
  const fallbackName = cleanSeg && cleanSeg !== "index" && cleanSeg !== "screen" && cleanSeg !== "player"
    ? cleanSeg.replace(/[-_]+/g, " ")
    : finalParsed.hostname.replace(/^www\./, "");
  const suggestedName = String(manifestData?.name || htmlMeta.title || fallbackName || "External Game").trim().slice(0, 80);
  const suggestedId = slugifyGameId(manifestData?.id || suggestedName || finalParsed.hostname, "external-game");
  const suggestedDesc = String(manifestData?.description || htmlMeta.description || "").trim().slice(0, 500);
  const suggestedCategory = ADMIN_CATEGORIES.has(String(manifestData?.category || ""))
    ? String(manifestData.category)
    : "casual";
  const suggestedMin = suggestedMode === "solo_link"
    ? 1
    : Math.max(1, Math.min(16, Number(manifestData?.minPlayers) || 1));
  const suggestedMax = suggestedMode === "solo_link"
    ? 1
    : Math.max(
        suggestedMin,
        Math.min(16, Number(manifestData?.maxPlayers) || (suggestedMode === "external_pair" ? 4 : 2))
      );

  const suggestedIcon = resolveManifestUrl(manifestData?.iconUrl || manifestData?.icon)
    || (htmlMeta.iconUrl && validateExternalUrl(htmlMeta.iconUrl, { allowLocal }).ok ? htmlMeta.iconUrl : null);
  const suggestedBg = resolveManifestUrl(manifestData?.backgroundUrl || manifestData?.background || manifestData?.cover)
    || (htmlMeta.backgroundUrl && validateExternalUrl(htmlMeta.backgroundUrl, { allowLocal }).ok ? htmlMeta.backgroundUrl : null);
  const suggestedTranslation = resolveManifestUrl(manifestData?.translationUrl) || translationProbe || null;

  const suggestedScreenUrl = suggestedMode === "solo_link"
    ? null
    : (effectiveScreen || (isJsonPrimary ? null : finalUrl));
  const suggestedControllerUrl = suggestedMode === "external_pair"
    ? effectiveController
    : (suggestedMode === "generated_controller"
        ? `/universal-controller.html?game=${encodeURIComponent(suggestedId)}`
        : null);
  const suggestedPlayerUrl = suggestedAllowDirectPlay
    ? (effectivePlayer || (suggestedMode === "solo_link" ? (effectiveScreen || (isJsonPrimary ? null : finalUrl)) : suggestedScreenUrl))
    : null;
  const suggestedControllerConfig = suggestedMode === "generated_controller"
    ? normalizeControllerConfig(manifestData?.controllerConfig, suggestedMax)
    : null;

  const rawManifestPlayMode = String(manifestData?.playMode || "").trim();
  const suggestedPlayMode = suggestedMode === "solo_link"
    ? "offline"
    : (rawManifestPlayMode === "same_room" || rawManifestPlayMode === "online"
        ? rawManifestPlayMode
        : "same_room");
  const suggestedTags = Array.isArray(manifestData?.tags)
    ? [...new Set(manifestData.tags.map((t) => sanitizePlainText(t, 24)).filter(Boolean))].slice(0, 10)
    : [];
  const suggestedInputModes = Array.isArray(manifestData?.inputModes)
    ? [...new Set(manifestData.inputModes.map((m) => String(m)).filter((m) => VALID_INPUT_MODES.has(m)))]
    : [];

  const detectedFiles = {
    gameJson: Boolean(manifestData),
    screenHtml: effectiveScreen || null,
    controllerHtml: effectiveController || null,
    playerHtml: effectivePlayer || null,
    translationJson: suggestedTranslation,
  };

  const probe = {
    url: check.url,
    finalUrl,
    origin: finalOrigin,
    baseUrl: baseDirUrl,
    status: primaryRes.status,
    ok: primaryRes.ok,
    contentType,
    title: htmlMeta.title,
    xFrameOptions: framing.xFrameOptions,
    csp: framing.csp,
    frameAncestors: framing.frameAncestors,
    cspFrameAncestors: framing.frameAncestors,
    embeddable: framing.embeddable,
    embedReason: framing.embedReason,
    embedBlockReason: framing.embedReason,
    hasGameClient: htmlMeta.hasGameClient,
    hasUniversalBridge: htmlMeta.hasUniversalBridge,
    detected: detectedFiles,
    detectedFiles,
  };

  const suggested = {
    id: suggestedId,
    source: "external",
    mode: suggestedMode,
    allowDirectPlay: suggestedAllowDirectPlay,
    allowControllerPlay: suggestedAllowControllerPlay,
    requiresRoom: suggestedAllowControllerPlay && !suggestedAllowDirectPlay,
    name: suggestedName,
    name_i18n: {
      en: String(manifestData?.name_i18n?.en || suggestedName).trim().slice(0, 80),
      vi: String(manifestData?.name_i18n?.vi || suggestedName).trim().slice(0, 80),
    },
    description: suggestedDesc,
    description_i18n: {
      en: String(manifestData?.description_i18n?.en || suggestedDesc).trim().slice(0, 500),
      vi: String(manifestData?.description_i18n?.vi || suggestedDesc).trim().slice(0, 500),
    },
    author: String(manifestData?.author || finalParsed.hostname).trim().slice(0, 80),
    category: suggestedCategory,
    playMode: suggestedPlayMode,
    minPlayers: suggestedMin,
    maxPlayers: suggestedMax,
    orientation: manifestData?.orientation === "portrait" ? "portrait" : (suggestedControllerConfig?.orientation || "landscape"),
    accent: /^#[0-9a-f]{6}$/i.test(String(manifestData?.accent || "")) ? String(manifestData.accent) : "#22d3ee",
    inputModes: suggestedInputModes,
    tags: suggestedTags,
    baseUrl: baseDirUrl,
    screenUrl: suggestedScreenUrl,
    controllerUrl: suggestedControllerUrl,
    playerUrl: suggestedPlayerUrl,
    launchMode: framing.embeddable ? "iframe" : "new_tab",
    iconUrl: suggestedIcon,
    backgroundUrl: suggestedBg,
    translationUrl: suggestedTranslation,
    hasTranslation: Boolean(suggestedTranslation),
    controllerConfig: suggestedControllerConfig,
  };

  return jsonResponse({ ok: true, probe, suggested }, url, 200);
}

async function handleCreateExternalGame(request, env, url) {
  let body;
  try { body = await request.json(); } catch {
    return jsonResponse({ error: "Không đọc được JSON payload." }, url, 400);
  }
  const built = buildExternalGameRecord(body, { allowLocal: isLocalWorkerRequest(url) });
  if (!built.ok) {
    return jsonResponse({ error: built.error }, url, 400);
  }
  const game = built.game;

  const staticResponse = await fetchStaticAsset(env, "/api/games.json");
  const staticManifest = staticResponse.ok ? await staticResponse.json() : { games: [] };
  if ((staticManifest.games || []).some((item) => item.id === game.id)) {
    return jsonResponse({ error: "ID này đã được dùng bởi game có sẵn." }, url, 409);
  }

  const existing = await getAdminStore(env).getAdminGame(game.id);
  if (existing) {
    return jsonResponse({ error: "ID này đã tồn tại. Hãy dùng chức năng cập nhật (PUT) hoặc chọn ID khác." }, url, 409);
  }

  const saved = await getAdminStore(env).saveAdminGame(game);
  return jsonResponse({ ok: true, game: saved?.game || game }, url, 201);
}

async function handleUpdateExternalGame(request, env, url, id) {
  const existing = await getAdminStore(env).getAdminGame(id);
  if (!existing) {
    return jsonResponse({ error: "Không tìm thấy game." }, url, 404);
  }
  if (existing.source !== "external") {
    return jsonResponse({ error: "Chỉ hỗ trợ cập nhật game external qua API này." }, url, 400);
  }
  let body;
  try { body = await request.json(); } catch {
    return jsonResponse({ error: "Không đọc được JSON payload." }, url, 400);
  }
  const built = buildExternalGameRecord(body, {
    allowLocal: isLocalWorkerRequest(url),
    existing,
  });
  if (!built.ok) {
    return jsonResponse({ error: built.error }, url, 400);
  }
  const saved = await getAdminStore(env).saveAdminGame(built.game);
  return jsonResponse({ ok: true, game: saved?.game || built.game }, url, 200);
}

function safeUploadedPath(raw) {
  const path = String(raw || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!path || path.length > 240 || path.split("/").some((part) => !part || part === "." || part === "..")) return "";
  if (path.split("/").some((part) => part.startsWith("."))) return "";
  return path;
}

function getWorkerRole(env) {
  const raw = String(env?.WORKER_ROLE || "all").trim().toLowerCase();
  if (raw === "web" || raw === "admin" || raw === "all") return raw;
  return "all";
}

function parseConfiguredGameOrigin(env) {
  const raw = String(env?.GAME_PUBLIC_ORIGIN || "").trim().replace(/\/+$/, "");
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function getAdminStore(env) {
  return env.PLATFORM_STORE.get(env.PLATFORM_STORE.idFromName("global"));
}

async function deleteUploadedGameAssets(bucket, id) {
  let cursor;
  do {
    const page = await bucket.list({ prefix: `games/${id}/`, cursor, limit: 1000 });
    const keys = page.objects.map((object) => object.key);
    if (keys.length) await bucket.delete(keys);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

async function handleAdminApi(request, env, url) {
  const { pathname } = url;
  const method = request.method.toUpperCase();
  if (method === "GET" && pathname === "/api/admin/session") {
    const workerRole = getWorkerRole(env);
    const gameOrigin = parseConfiguredGameOrigin(env) || url.origin;
    return jsonResponse(
      {
        authenticated: await hasAdminSession(request, env),
        configured: String(env.ADMIN_PASSWORD || "").length >= 8,
        gameOrigin,
        r2Enabled: Boolean(env.GAME_ASSETS),
        workerRole,
      },
      url
    );
  }

  if (method === "POST" && pathname === "/api/admin/login") {
    if (!isSameOriginMutation(request, url)) return jsonResponse({ error: "Origin not allowed" }, url, 403);
    const secret = String(env.ADMIN_PASSWORD || "");
    if (secret.length < 8) return jsonResponse({ error: "Admin password is not configured. Set ADMIN_PASSWORD as a Worker secret (8+ characters)." }, url, 503);
    let body;
    try { body = await request.json(); } catch { body = {}; }
    const supplied = String(body?.password || "");
    if (supplied.length > 256 || supplied !== secret) return jsonResponse({ error: "Mật khẩu admin không đúng." }, url, 401);
    const expiry = Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS;
    const signature = await signAdminExpiry(secret, expiry);
    const secureAttr = url.protocol === "https:" ? "; Secure" : "";
    const headers = new Headers({ "Set-Cookie": `${ADMIN_COOKIE_NAME}=${expiry}.${signature}; Path=/; HttpOnly${secureAttr}; SameSite=Strict; Max-Age=${ADMIN_SESSION_SECONDS}` });
    return jsonResponse({ ok: true }, url, 200, Object.fromEntries(headers.entries()));
  }

  if (method === "POST" && pathname === "/api/admin/logout") {
    const secureAttr = url.protocol === "https:" ? "; Secure" : "";
    return jsonResponse({ ok: true }, url, 200, { "Set-Cookie": `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly${secureAttr}; SameSite=Strict; Max-Age=0` });
  }

  if (!(await hasAdminSession(request, env))) return jsonResponse({ error: "Cần đăng nhập admin." }, url, 401);
  if (!isSameOriginMutation(request, url) && method !== "GET") return jsonResponse({ error: "Origin not allowed" }, url, 403);

  if (method === "POST" && pathname === "/api/admin/probe-link") {
    return handleProbeLink(request, env, url);
  }

  if (method === "GET" && pathname === "/api/admin/games") {
    return jsonResponse({ games: await getAdminStore(env).listAdminGames() }, url);
  }

  if (method === "POST" && pathname === "/api/admin/games") {
    const contentType = String(request.headers.get("Content-Type") || "").toLowerCase();
    if (contentType.includes("application/json")) {
      return handleCreateExternalGame(request, env, url);
    }
    if (!env.GAME_ASSETS) {
      return jsonResponse(
        { error: "Upload R2 chưa được bật trên Worker này. Hãy dùng tab Thêm bằng Link (URL)." },
        url,
        400
      );
    }
    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 30 * 1024 * 1024) return jsonResponse({ error: "Gói game vượt giới hạn upload 30 MB." }, url, 413);
    let form;
    try { form = await request.formData(); } catch { return jsonResponse({ error: "Không đọc được dữ liệu upload." }, url, 400); }

    const id = String(form.get("id") || "").trim().toLowerCase();
    const name = String(form.get("name") || "").trim().slice(0, 80);
    const description = String(form.get("description") || "").trim().slice(0, 500);
    const category = String(form.get("category") || "casual");
    const playMode = String(form.get("playMode") || "offline");
    const minPlayers = Math.max(1, Math.min(16, Number(form.get("minPlayers")) || 1));
    const maxPlayers = Math.max(minPlayers, Math.min(16, Number(form.get("maxPlayers")) || minPlayers));
    const enabled = form.get("enabled") === "true";
    const hasCapFields = form.has("allowDirectPlay") || form.has("allowControllerPlay");
    const allowDirectPlay = hasCapFields
      ? String(form.get("allowDirectPlay") || "").trim().toLowerCase() === "true"
      : maxPlayers < 2;
    const allowControllerPlay = hasCapFields
      ? String(form.get("allowControllerPlay") || "").trim().toLowerCase() === "true"
      : maxPlayers >= 2;
    if (!allowDirectPlay && !allowControllerPlay) {
      return jsonResponse(
        { error: "Phải chọn ít nhất một chế độ: Chơi trực tiếp hoặc Chơi tay cầm." },
        url,
        400
      );
    }
    if (!uploadedGameIdIsValid(id) || !name || !ADMIN_CATEGORIES.has(category) || !["offline", "same_room", "online"].includes(playMode)) {
      return jsonResponse({ error: "Thông tin game không hợp lệ." }, url, 400);
    }

    const pathsRaw = String(form.get("paths") || "[]");
    let paths;
    try { paths = JSON.parse(pathsRaw); } catch { paths = null; }
    const files = form.getAll("files").filter((file) => file && typeof file.stream === "function");
    if (!Array.isArray(paths) || paths.length !== files.length || files.length < 2 || files.length > 300) {
      return jsonResponse({ error: "Gói game cần có từ 2 đến 300 file." }, url, 400);
    }

    const entries = [];
    let totalBytes = 0;
    for (let index = 0; index < files.length; index++) {
      const path = safeUploadedPath(paths[index]);
      if (!path) return jsonResponse({ error: "Tên hoặc đường dẫn file không hợp lệ." }, url, 400);
      totalBytes += Number(files[index].size) || 0;
      entries.push({ file: files[index], path });
    }
    if (totalBytes > 25 * 1024 * 1024) return jsonResponse({ error: "Tổng dung lượng game vượt giới hạn 25 MB." }, url, 413);
    const byPath = new Map(entries.map((entry) => [entry.path, entry.file]));
    const manifestFile = byPath.get("game.json");
    if (!manifestFile) return jsonResponse({ error: "Thư mục cần có game.json ở cấp gốc." }, url, 400);
    let sourceManifest;
    try { sourceManifest = JSON.parse(await manifestFile.text()); } catch { return jsonResponse({ error: "game.json không phải JSON hợp lệ." }, url, 400); }
    if (sourceManifest.id && String(sourceManifest.id).toLowerCase() !== id) return jsonResponse({ error: "ID trong game.json phải trùng ID nhập trên form." }, url, 400);

    const hasStandalonePlayer = byPath.has("player.html");
    const hasScreenHtml = byPath.has("screen.html");
    const hasRoomBundle = hasScreenHtml && byPath.has("controller.html");
    if (allowControllerPlay && !hasRoomBundle) {
      return jsonResponse({ error: "Chế độ Chơi tay cầm phải có screen.html và controller.html để trình duyệt làm screen và điện thoại làm controller." }, url, 400);
    }
    if (allowDirectPlay && !hasStandalonePlayer && !hasScreenHtml) {
      return jsonResponse({ error: "Chế độ Chơi trực tiếp cần có player.html hoặc screen.html." }, url, 400);
    }
    const requiresRoom = allowControllerPlay && !allowDirectPlay;

    const staticResponse = await fetchStaticAsset(env, "/api/games.json");
    const staticManifest = staticResponse.ok ? await staticResponse.json() : { games: [] };
    if ((staticManifest.games || []).some((game) => game.id === id)) return jsonResponse({ error: "ID này đã được dùng bởi game có sẵn." }, url, 409);

    const categoryTag = category === "casual" ? "puzzle" : category;
    const iconPath = safeUploadedPath(sourceManifest.icon || "icon.svg");
    const coverPath = safeUploadedPath(sourceManifest.background || sourceManifest.cover || sourceManifest.icon || "icon.svg");
    const metadata = {
      id, name, name_i18n: { en: name, vi: String(form.get("nameVi") || name).trim().slice(0, 80) },
      description, description_i18n: { en: description, vi: String(form.get("descriptionVi") || description).trim().slice(0, 500) },
      author: String(form.get("author") || "Game Library").trim().slice(0, 80),
      minPlayers, maxPlayers, orientation: sourceManifest.orientation === "portrait" ? "portrait" : "landscape",
      accent: /^#[0-9a-f]{6}$/i.test(String(sourceManifest.accent || "")) ? sourceManifest.accent : "#22d3ee",
      iconUrl: byPath.has(iconPath) ? `/games/${encodeURIComponent(id)}/${iconPath.split("/").map(encodeURIComponent).join("/")}` : null,
      backgroundUrl: byPath.has(coverPath) ? `/games/${encodeURIComponent(id)}/${coverPath.split("/").map(encodeURIComponent).join("/")}` : null,
      tags: [categoryTag, allowControllerPlay ? (playMode === "online" ? "online" : "local") : "single-player", `${minPlayers}-${maxPlayers}P`],
      category, playMode, source: "uploaded", engine: String(sourceManifest.engine || "html5"),
      allowDirectPlay,
      allowControllerPlay,
      requiresRoom,
      inputModes: [...new Set(form.getAll("inputModes").map((mode) => String(mode)).filter((mode) => ["keyboard", "mouse", "touch", "controller"].includes(mode)))],
      hasTranslation: byPath.has("translation.json"),
      playerUrl: allowDirectPlay
        ? (hasStandalonePlayer
            ? `/games/${encodeURIComponent(id)}/player.html`
            : `/games/${encodeURIComponent(id)}/screen.html`)
        : null,
      screenUrl: allowControllerPlay ? `/games/${encodeURIComponent(id)}/screen.html` : null,
      controllerUrl: allowControllerPlay ? `/games/${encodeURIComponent(id)}/controller.html` : null,
      enabled, createdAt: Date.now(), updatedAt: Date.now(),
    };

    const uploadedKeys = [];
    try {
      for (const { file, path } of entries) {
        const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
        const key = `games/${id}/${path}`;
        await env.GAME_ASSETS.put(key, file.stream(), {
          httpMetadata: { contentType: INNER_MIME_TYPES[ext] || file.type || "application/octet-stream", cacheControl: ext === ".html" ? "no-cache" : "public, max-age=3600" },
        });
        uploadedKeys.push(key);
      }
      await getAdminStore(env).saveAdminGame(metadata);
    } catch {
      for (const key of uploadedKeys) await env.GAME_ASSETS.delete(key);
      return jsonResponse({ error: "Lưu game thất bại. Kiểm tra R2 bucket và thử lại." }, url, 500);
    }
    return jsonResponse({ ok: true, game: metadata }, url, 201);
  }

  const match = pathname.match(/^\/api\/admin\/games\/([^/]+)(?:\/(status))?$/);
  if (match) {
    let id;
    try { id = decodeURIComponent(match[1]); } catch {
      return jsonResponse({ error: "ID không hợp lệ." }, url, 400);
    }
    if (method === "GET" && !match[2]) {
      const game = await getAdminStore(env).getAdminGame(id);
      return game ? jsonResponse({ ok: true, game }, url) : jsonResponse({ error: "Không tìm thấy game." }, url, 404);
    }
    if (method === "PUT" && !match[2]) {
      return handleUpdateExternalGame(request, env, url, id);
    }
    if (method === "PATCH" && match[2] === "status") {
      let body;
      try { body = await request.json(); } catch { body = {}; }
      const enabled = Boolean(body?.enabled);
      const result = await getAdminStore(env).setAdminGameEnabled(id, enabled);
      return result ? jsonResponse({ ok: true, enabled }, url) : jsonResponse({ error: "Không tìm thấy game." }, url, 404);
    }
    if (method === "DELETE" && !match[2]) {
      const existing = await getAdminStore(env).getAdminGame(id);
      if (!existing) return jsonResponse({ error: "Không tìm thấy game." }, url, 404);
      const result = await getAdminStore(env).deleteAdminGame(id);
      if (!result) return jsonResponse({ error: "Không tìm thấy game." }, url, 404);
      if (existing.source !== "external" && env.GAME_ASSETS) {
        await deleteUploadedGameAssets(env.GAME_ASSETS, id);
      }
      return jsonResponse({ ok: true }, url);
    }
  }
  return jsonResponse({ error: "Không tìm thấy admin API." }, url, 404);
}

function normalizeLanguage(lang) {
  const s = String(lang || "").trim().toLowerCase();
  if (s === "vi" || s.startsWith("vi-") || s.startsWith("vi_")) return "vi";
  return "en";
}

function extractLanguageTranslations(raw, lang) {
  if (!raw || typeof raw !== "object") return {};
  const target = normalizeLanguage(lang);

  // Format 1: { "en": { key: "val" }, "vi": { key: "val" } }
  const hasLangBuckets =
    (raw.en && typeof raw.en === "object" && !Array.isArray(raw.en)) ||
    (raw.vi && typeof raw.vi === "object" && !Array.isArray(raw.vi)) ||
    (raw[target] && typeof raw[target] === "object" && !Array.isArray(raw[target]));

  if (hasLangBuckets) {
    const base = raw.en && typeof raw.en === "object" ? raw.en : {};
    const localized =
      raw[target] && typeof raw[target] === "object" ? raw[target] : {};
    const merged = {};
    for (const [k, v] of Object.entries(base)) {
      if (typeof v === "string") merged[k] = v;
    }
    for (const [k, v] of Object.entries(localized)) {
      if (typeof v === "string") merged[k] = v;
    }
    return merged;
  }

  // Format 2: { "key": { "en": "val", "vi": "val" } } or flat { "key": "val" }
  const flat = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") {
      flat[k] = v;
    } else if (v && typeof v === "object") {
      const picked = v[target] ?? v.en;
      if (typeof picked === "string") flat[k] = picked;
    }
  }
  return flat;
}

async function loadGameTranslations(env, gameId, language, options = {}) {
  if (!gameId) return {};
  const cleanId = String(gameId).trim();
  if (!cleanId || cleanId.includes("..") || cleanId.includes("/") || cleanId.includes("\\")) {
    return {};
  }
  const safeId = encodeURIComponent(cleanId);
  const lang = normalizeLanguage(language);

  // Primary: public/games/<gameId>/translation.json
  try {
    const res = await fetchStaticAsset(env, `/games/${safeId}/translation.json`);
    if (res.ok) {
      const raw = await res.json();
      return extractLanguageTranslations(raw, lang);
    }
  } catch {
    // ignore invalid/missing translation.json
  }

  try {
    const game = await getAdminStore(env).getAdminGame(cleanId);
    if (game?.enabled) {
      if (game.source === "external" && game.translationUrl) {
        const allowLocal = Boolean(options.allowLocal);
        const check = validateExternalUrl(game.translationUrl, { allowLocal });
        if (check.ok) {
          const { response } = await safeExternalFetch(check.url, {
            method: "GET",
            allowLocal,
            timeoutMs: 4000,
            headers: { Accept: "application/json" },
          });
          if (response.ok) {
            const text = await readResponseTextWithLimit(response, 256 * 1024, false);
            if (text) {
              const raw = JSON.parse(text);
              return extractLanguageTranslations(raw, lang);
            }
          } else {
            try { response.body?.cancel(); } catch {}
          }
        }
      } else if (game.source !== "external" && env.GAME_ASSETS) {
        const object = await env.GAME_ASSETS.get(`games/${cleanId}/translation.json`);
        if (object) return extractLanguageTranslations(await object.json(), lang);
      }
    }
  } catch {
    // An uploaded or external game without translations can still run normally.
  }

  // Fallback legacy paths: translations/<lang>.json or translations.json
  const fallbacks = [
    `/games/${safeId}/translations/${encodeURIComponent(lang)}.json`,
    `/games/${safeId}/translations.json`,
  ];
  for (const p of fallbacks) {
    try {
      const res = await fetchStaticAsset(env, p);
      if (res.ok) {
        const raw = await res.json();
        return extractLanguageTranslations(raw, lang);
      }
    } catch {
      // ignore
    }
  }
  return {};
}

function canonicalizeLocation(loc) {
  if (!loc || typeof loc !== "string") return loc;
  try {
    const parsed = new URL(loc);
    if (parsed.pathname.startsWith("/games/")) {
      return parsed.pathname + parsed.search + parsed.hash;
    }
  } catch {
    // already relative
  }
  return loc;
}

function parseNavigateTarget(val, availableGames) {
  if (val === true) return { gameId: null, hash: "" };
  if (typeof val !== "string") return { gameId: null, hash: "" };
  let hash = "";
  let base = val;
  const hashIdx = val.indexOf("#");
  if (hashIdx !== -1) {
    hash = val.slice(hashIdx);
    base = val.slice(0, hashIdx);
  }
  const byId = availableGames.find((g) => g.id === base);
  if (byId) return { gameId: byId.id, hash };

  const match = base.match(/\/games\/([^/?#]+)/);
  if (match) {
    const id = decodeURIComponent(match[1]);
    if (availableGames.some((g) => g.id === id)) {
      return { gameId: id, hash };
    }
  }
  return { gameId: null, hash: "" };
}

function cloneDeviceForWire(dev, extraFlags = null) {
  if (!dev) return null;
  const copy = { ...dev };
  if (extraFlags) Object.assign(copy, extraFlags);
  return copy;
}

function serializeDevicesArray(room) {
  return room.devices.map((d) => (d ? { ...d } : null));
}

function computeRankedHighScores(bucket, requestedUids, ranks, total, top) {
  const sorted = [...bucket].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.timestamp || 0) - (a.timestamp || 0);
  });

  const reqSet = new Set(Array.isArray(requestedUids) ? requestedUids : []);
  const rankKeys = Array.isArray(ranks) && ranks.length ? ranks : ["world"];
  const maxTotal = typeof total === "number" ? total : 8;
  const maxTop = typeof top === "number" ? top : 5;

  const decorated = sorted.map((entry, idx) => {
    const rankNum = idx + 1;
    const rankObj = {};
    for (const rk of rankKeys) rankObj[rk] = rankNum;
    const uidArr = Array.isArray(entry.uids)
      ? entry.uids
      : String(entry.uids || "")
          .split("|")
          .filter(Boolean);
    const isRequested = uidArr.some((u) => reqSet.has(u));
    return {
      level_name: entry.level_name || "",
      level_version: entry.level_version || "",
      score: entry.score,
      score_string: entry.score_string || `${Math.floor(entry.score)} points`,
      ranks: rankObj,
      data: entry.data !== undefined ? entry.data : null,
      uids: uidArr,
      nicknames: Array.isArray(entry.nicknames)
        ? entry.nicknames
        : [entry.nickname || "Player"],
      timestamp: entry.timestamp || Math.floor(Date.now() / 1000),
      relationship: isRequested ? "requested" : "self_hosted",
      location_country_code: "CF",
      location_country_name: "Cloudflare Edge",
      location_region_code: "EDGE",
      location_region_name: "Global",
      location_city_name: "Edge",
      share_url: "",
      share_image: "",
    };
  });

  const result = [];
  const added = new Set();
  for (let i = 0; i < Math.min(maxTop, decorated.length); i++) {
    result.push(decorated[i]);
    added.add(i);
  }
  for (let i = 0; i < decorated.length && result.length < maxTotal; i++) {
    if (added.has(i)) continue;
    if (decorated[i].relationship === "requested") {
      result.push(decorated[i]);
      added.add(i);
    }
  }
  for (let i = 0; i < decorated.length && result.length < maxTotal; i++) {
    if (added.has(i)) continue;
    result.push(decorated[i]);
    added.add(i);
  }
  return result;
}

function getGameAssetHeaders(pathname) {
  const headers = {};
  let lookupPath = pathname;
  if (pathname.endsWith(".gz")) {
    headers["Content-Encoding"] = "gzip";
    lookupPath = pathname.slice(0, -3);
  } else if (pathname.endsWith(".br")) {
    headers["Content-Encoding"] = "br";
    lookupPath = pathname.slice(0, -3);
  }

  const dotIdx = lookupPath.lastIndexOf(".");
  const ext = dotIdx !== -1 ? lookupPath.slice(dotIdx).toLowerCase() : "";
  if (headers["Content-Encoding"] || ext === ".wasm" || ext === ".unityweb") {
    headers["Content-Type"] =
      INNER_MIME_TYPES[ext] || "application/octet-stream";
  }

  if (ext === ".html" || ext === ".htm") {
    headers["Cache-Control"] = "no-cache";
  } else {
    headers["Cache-Control"] = "public, max-age=3600";
  }
  return headers;
}

// ---------------------------------------------------------------------------
// PlatformStoreDO (Singleton SQLite-backed Durable Object)
// ---------------------------------------------------------------------------

export class PlatformStoreDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS ip_rooms (
        ip TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        raw_code TEXT NOT NULL,
        game_id TEXT,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS persistent_data (
        game TEXT NOT NULL,
        uid TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (game, uid)
      );
      CREATE TABLE IF NOT EXISTS highscores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        game TEXT NOT NULL,
        level_name TEXT NOT NULL,
        level_version TEXT NOT NULL,
        uids TEXT NOT NULL,
        nicknames TEXT NOT NULL,
        score REAL NOT NULL,
        score_string TEXT NOT NULL,
        data TEXT,
        timestamp INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_highscores_bucket
        ON highscores (game, level_name, level_version, score DESC, timestamp DESC);
      CREATE TABLE IF NOT EXISTS venue_leaderboard (
        venue TEXT NOT NULL,
        day TEXT NOT NULL,
        uid TEXT NOT NULL,
        nickname TEXT NOT NULL,
        avatar TEXT,
        score INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (venue, day, uid)
      );
      CREATE INDEX IF NOT EXISTS idx_venue_lb_day
        ON venue_leaderboard (venue, day, score DESC, updated_at DESC);
      CREATE TABLE IF NOT EXISTS admin_games (
        id TEXT PRIMARY KEY,
        metadata TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  async registerRoom(ip, code, rawCode, gameId = null) {
    const now = Date.now();
    const cutoff = now - ROOM_TTL_MS;
    this.sql.exec("DELETE FROM ip_rooms WHERE updated_at < ?", cutoff);
    this.sql.exec(
      `INSERT INTO ip_rooms (ip, code, raw_code, game_id, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         code = excluded.code,
         raw_code = excluded.raw_code,
         game_id = excluded.game_id,
         updated_at = excluded.updated_at`,
      ip,
      code,
      rawCode,
      gameId,
      now
    );
    return { ok: true };
  }

  async updateRoomGame(ip, rawCode, gameId = null) {
    const now = Date.now();
    this.sql.exec(
      `UPDATE ip_rooms SET game_id = ?, updated_at = ?
       WHERE ip = ? AND raw_code = ?`,
      gameId,
      now,
      ip,
      rawCode
    );
    return { ok: true };
  }

  async lookupLatestRoom(ip) {
    const now = Date.now();
    const cutoff = now - ROOM_TTL_MS;
    const rows = this.sql
      .exec(
        "SELECT code, raw_code, game_id, updated_at FROM ip_rooms WHERE ip = ?",
        ip
      )
      .toArray();

    if (!rows.length) {
      return { code: null, rawCode: null, gameId: null };
    }

    const row = rows[0];
    if (Number(row.updated_at) < cutoff) {
      this.sql.exec("DELETE FROM ip_rooms WHERE ip = ?", ip);
      return { code: null, rawCode: null, gameId: null };
    }

    return {
      code: row.code,
      rawCode: row.raw_code,
      gameId: row.game_id || null,
    };
  }

  async deleteRoom(ip, rawCode) {
    if (ip && rawCode) {
      this.sql.exec(
        "DELETE FROM ip_rooms WHERE ip = ? AND raw_code = ?",
        ip,
        rawCode
      );
    } else if (rawCode) {
      this.sql.exec("DELETE FROM ip_rooms WHERE raw_code = ?", rawCode);
    }
    return { ok: true };
  }

  async getPersistent(game, uids) {
    const gameKey = game || "_global";
    const result = {};
    if (!Array.isArray(uids)) return result;

    for (const rawUid of uids) {
      if (!rawUid) continue;
      const uid = String(rawUid);
      const rows = this.sql
        .exec(
          "SELECT data FROM persistent_data WHERE game = ? AND uid = ?",
          gameKey,
          uid
        )
        .toArray();
      if (rows.length) {
        try {
          result[uid] = JSON.parse(rows[0].data);
        } catch {
          result[uid] = {};
        }
      } else {
        result[uid] = {};
      }
    }
    return result;
  }

  async setPersistent(game, uid, key, value) {
    const gameKey = game || "_global";
    const safeUid = String(uid);
    const now = Date.now();
    let current = {};
    const rows = this.sql
      .exec(
        "SELECT data FROM persistent_data WHERE game = ? AND uid = ?",
        gameKey,
        safeUid
      )
      .toArray();
    if (rows.length) {
      try {
        current = JSON.parse(rows[0].data) || {};
      } catch {
        current = {};
      }
    }
    if (key !== undefined) {
      current[key] = value;
      this.sql.exec(
        `INSERT INTO persistent_data (game, uid, data, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(game, uid) DO UPDATE SET
           data = excluded.data,
           updated_at = excluded.updated_at`,
        gameKey,
        safeUid,
        JSON.stringify(current),
        now
      );
    }
    return { ok: true, uid: safeUid };
  }

  async storeHighScore({
    game,
    levelName,
    levelVersion,
    rawUid,
    uidArr,
    nicknames,
    score,
    scoreString,
    data,
  }) {
    const gameKey = game || "_global";
    const lvlName = String(levelName || "");
    const lvlVer = String(levelVersion || "");
    const numScore = Number(score);
    const ts = Math.floor(Date.now() / 1000);
    const scoreStr = scoreString || `${Math.floor(numScore)} points`;
    const serializedData =
      data !== undefined && data !== null ? JSON.stringify(data) : null;
    const serializedNicks = JSON.stringify(
      Array.isArray(nicknames) ? nicknames : ["Player"]
    );

    const existing = this.sql
      .exec(
        `SELECT id, score FROM highscores
         WHERE game = ? AND level_name = ? AND level_version = ? AND uids = ?
         LIMIT 1`,
        gameKey,
        lvlName,
        lvlVer,
        rawUid
      )
      .toArray();

    let updated = false;
    if (!existing.length) {
      this.sql.exec(
        `INSERT INTO highscores
          (game, level_name, level_version, uids, nicknames, score, score_string, data, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        gameKey,
        lvlName,
        lvlVer,
        rawUid,
        serializedNicks,
        numScore,
        scoreStr,
        serializedData,
        ts
      );
      updated = true;
    } else if (numScore >= Number(existing[0].score)) {
      this.sql.exec(
        `UPDATE highscores
         SET nicknames = ?, score = ?, score_string = ?, data = ?, timestamp = ?
         WHERE id = ?`,
        serializedNicks,
        numScore,
        scoreStr,
        serializedData,
        ts,
        existing[0].id
      );
      updated = true;
    }

    if (!updated) {
      return null;
    }

    const bucket = this._readHighScoreBucket(gameKey, lvlName, lvlVer);
    const ranked = computeRankedHighScores(
      bucket,
      uidArr,
      ["world", "country", "region", "city"],
      bucket.length,
      bucket.length
    );
    return ranked.find((r) => r.uids.join("|") === rawUid) || null;
  }

  async getHighScores({
    game,
    levelName,
    levelVersion,
    requestedUids,
    ranks,
    total,
    top,
  }) {
    const gameKey = game || "_global";
    const lvlName = String(levelName || "");
    const lvlVer = String(levelVersion || "");
    const bucket = this._readHighScoreBucket(gameKey, lvlName, lvlVer);
    return computeRankedHighScores(bucket, requestedUids, ranks, total, top);
  }

  _readHighScoreBucket(gameKey, lvlName, lvlVer) {
    const rows = this.sql
      .exec(
        `SELECT level_name, level_version, uids, nicknames, score, score_string, data, timestamp
         FROM highscores
         WHERE game = ? AND level_name = ? AND level_version = ?
         ORDER BY score DESC, timestamp DESC`,
        gameKey,
        lvlName,
        lvlVer
      )
      .toArray();

    return rows.map((r) => {
      let nicknames = ["Player"];
      let parsedData = null;
      try {
        nicknames = JSON.parse(r.nicknames);
      } catch {
        nicknames = ["Player"];
      }
      if (r.data !== null && r.data !== undefined) {
        try {
          parsedData = JSON.parse(r.data);
        } catch {
          parsedData = null;
        }
      }
      const uidArr = String(r.uids || "")
        .split("|")
        .filter(Boolean);
      return {
        level_name: r.level_name,
        level_version: r.level_version,
        uids: uidArr,
        nicknames,
        score: Number(r.score),
        score_string: r.score_string,
        data: parsedData,
        timestamp: Number(r.timestamp),
      };
    });
  }

  async recordVenueLeaderboard(venueRaw, entries) {
    const venue = normalizeVenueKey(venueRaw);
    const day = getTodayDayKey();
    const now = Date.now();
    for (const p of entries || []) {
      if (!p || !p.nickname) continue;
      const score = Math.floor(Number(p.score) || 0);
      if (score <= 0) continue;
      const uid = String(p.uid || p.nickname).slice(0, 64);
      const nick = sanitizePlainText(p.nickname, 24) || "Player";
      const av = sanitizePlayerAvatar(p.avatar) || null;
      this.sql.exec(
        `INSERT INTO venue_leaderboard (venue, day, uid, nickname, avatar, score, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(venue, day, uid) DO UPDATE SET
           nickname = excluded.nickname,
           avatar = excluded.avatar,
           score = CASE WHEN excluded.score >= venue_leaderboard.score THEN excluded.score ELSE venue_leaderboard.score END,
           updated_at = excluded.updated_at`,
        venue,
        day,
        uid,
        nick,
        av,
        score,
        now
      );
    }
    return { ok: true };
  }

  async getVenueLeaderboard(venueRaw) {
    const venue = normalizeVenueKey(venueRaw);
    const day = getTodayDayKey();
    const rows = this.sql
      .exec(
        `SELECT uid, nickname, avatar, score, updated_at
         FROM venue_leaderboard
         WHERE venue = ? AND day = ?
         ORDER BY score DESC, updated_at DESC
         LIMIT 10`,
        venue,
        day
      )
      .toArray();
    return {
      venue,
      day,
      entries: rows.map((r) => ({
        uid: r.uid,
        nickname: r.nickname,
        avatar: r.avatar || null,
        score: Number(r.score) || 0,
        updatedAt: Number(r.updated_at) || 0,
      })),
    };
  }

  _hydrateAdminGameRow(row) {
    const meta = JSON.parse(row.metadata);
    const hydrated = {
      ...meta,
      enabled: Boolean(row.enabled),
      createdAt: Number(row.created_at) || Number(meta.createdAt) || 0,
      updatedAt: Number(row.updated_at) || Number(meta.updatedAt) || 0,
    };
    if (hydrated.source === "external") {
      hydrated.mode = hydrated.mode || "solo_link";
      hydrated.baseUrl = hydrated.baseUrl ?? null;
      hydrated.screenUrl = hydrated.screenUrl ?? null;
      hydrated.controllerUrl = hydrated.controllerUrl ?? null;
      hydrated.playerUrl = hydrated.playerUrl ?? null;
      hydrated.launchMode = hydrated.launchMode === "new_tab" ? "new_tab" : "iframe";
      hydrated.translationUrl = hydrated.translationUrl ?? null;
      hydrated.hasTranslation = Boolean(hydrated.translationUrl);
      hydrated.controllerConfig = hydrated.controllerConfig ?? null;
      hydrated.allowedOrigins = Array.isArray(hydrated.allowedOrigins) ? hydrated.allowedOrigins : [];
    }
    return hydrateGameCapabilities(hydrated);
  }

  async listAdminGames() {
    return this.sql.exec(
      "SELECT metadata, enabled, created_at, updated_at FROM admin_games ORDER BY updated_at DESC"
    ).toArray().map((row) => this._hydrateAdminGameRow(row));
  }

  async getAdminGame(id) {
    const rows = this.sql.exec("SELECT metadata, enabled, created_at, updated_at FROM admin_games WHERE id = ?", id).toArray();
    if (!rows.length) return null;
    return this._hydrateAdminGameRow(rows[0]);
  }

  async saveAdminGame(game) {
    const now = Date.now();
    const createdAt = Number(game.createdAt) || now;
    const updatedAt = now;
    const stored = hydrateGameCapabilities({
      ...game,
      enabled: Boolean(game.enabled),
      createdAt,
      updatedAt,
    });
    this.sql.exec(
      `INSERT INTO admin_games (id, metadata, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         metadata = excluded.metadata,
         enabled = excluded.enabled,
         updated_at = excluded.updated_at`,
      stored.id,
      JSON.stringify(stored),
      stored.enabled ? 1 : 0,
      createdAt,
      updatedAt
    );
    return { ok: true, game: stored };
  }

  async setAdminGameEnabled(id, enabled) {
    this.sql.exec("UPDATE admin_games SET enabled = ?, updated_at = ? WHERE id = ?", enabled ? 1 : 0, Date.now(), id);
    return Boolean(await this.getAdminGame(id));
  }

  async deleteAdminGame(id) {
    const existing = await this.getAdminGame(id);
    if (!existing) return false;
    this.sql.exec("DELETE FROM admin_games WHERE id = ?", id);
    return true;
  }
}

// ---------------------------------------------------------------------------
// GameRoomDO (1 SQLite Durable Object per 6-digit rawCode, WebSocket Hibernation)
// ---------------------------------------------------------------------------

export class GameRoomDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this._room = null;
    this._roomLoaded = false;
    this.rateWindows = new Map();
  }

  _platformStore() {
    return this.env.PLATFORM_STORE.get(
      this.env.PLATFORM_STORE.idFromName("global")
    );
  }

  async _loadRoom() {
    if (!this._roomLoaded) {
      this._room = (await this.ctx.storage.get("room")) || null;
      this._roomLoaded = true;
    }
    return this._room;
  }

  async _saveRoom(room) {
    if (room) {
      room.lastActivityAt = Date.now();
    }
    this._room = room;
    this._roomLoaded = true;
    if (room) {
      await this.ctx.storage.put("room", room);
    } else {
      await this.ctx.storage.delete("room");
    }
  }

  _sendJson(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  _broadcast(msg, excludeDeviceId = null, excludeWs = null) {
    const payload = JSON.stringify(msg);
    for (const sock of this.ctx.getWebSockets()) {
      if (excludeWs && sock === excludeWs) continue;
      const att = sock.deserializeAttachment();
      if (!att || att.disconnected || att.superseded) continue;
      if (att.deviceId === null || att.deviceId === undefined) continue;
      if (excludeDeviceId !== null && att.deviceId === excludeDeviceId) continue;
      try {
        sock.send(payload);
      } catch {
        // ignore broken socket; close handler cleans up
      }
    }
  }

  _sendToDevice(targetDeviceId, msg) {
    const payload = JSON.stringify(msg);
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (!att || att.disconnected || att.superseded) continue;
      if (att.deviceId === targetDeviceId) {
        try {
          sock.send(payload);
          return true;
        } catch {
          return false;
        }
      }
    }
    return false;
  }

  _hasActiveScreen(excludeWs = null) {
    for (const sock of this.ctx.getWebSockets()) {
      if (excludeWs && sock === excludeWs) continue;
      const att = sock.deserializeAttachment();
      if (
        att &&
        !att.disconnected &&
        !att.superseded &&
        att.role === "screen" &&
        att.deviceId === 0
      ) {
        return true;
      }
    }
    return false;
  }

  _isScreenInGrace(room, now = Date.now()) {
    return Boolean(
      room &&
      typeof room.screenOfflineSince === "number" &&
      room.screenOfflineSince > 0 &&
      now - room.screenOfflineSince < SCREEN_GRACE_MS
    );
  }

  _isDeviceInGrace(dev, now = Date.now()) {
    return Boolean(
      dev &&
      typeof dev.offlineSince === "number" &&
      dev.offlineSince > 0 &&
      now - dev.offlineSince < CONTROLLER_GRACE_MS
    );
  }

  _hasAnyActiveSockets(excludeWs = null) {
    for (const sock of this.ctx.getWebSockets()) {
      if (excludeWs && sock === excludeWs) continue;
      const att = sock.deserializeAttachment();
      if (att && !att.disconnected && !att.superseded) {
        return true;
      }
    }
    return false;
  }

  _isControllerOccupied(room, deviceId, now = Date.now(), excludeWs = null) {
    if (!room || !Array.isArray(room.devices)) return false;
    const dev = room.devices[deviceId];
    if (!dev) return false;
    if (this._hasActiveDevice(deviceId, excludeWs)) return true;
    return this._isDeviceInGrace(dev, now);
  }

  _getOrderedControllerIds(room, now = Date.now()) {
    if (!room || !Array.isArray(room.devices)) return [];
    const active = new Set();
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (
        att &&
        !att.disconnected &&
        !att.superseded &&
        att.role === "controller" &&
        typeof att.deviceId === "number" &&
        att.deviceId >= 1
      ) {
        active.add(att.deviceId);
      }
    }
    const ids = [];
    for (let i = 1; i < room.devices.length; i++) {
      const dev = room.devices[i];
      if (!dev) continue;
      if (active.has(i) || this._isDeviceInGrace(dev, now)) {
        ids.push(i);
      }
    }
    return ids;
  }

  _getDeviceSlotRole(room, deviceId, games) {
    if (!room.currentGame) return { slot: -1, isSpectator: false };
    const ctrls = this._getOrderedControllerIds(room);
    const n = ctrls.length;
    const rawIdx = ctrls.indexOf(deviceId);
    if (rawIdx < 0) return { slot: -1, isSpectator: false };
    const party = ensurePartyState(room);
    const offset = n > 0 ? (((party.seatOffset % n) + n) % n) : 0;
    const slot = (((rawIdx - offset) % n) + n) % n;
    const effMax = computeEffectiveMaxPlayers(games, room.currentGame, n, party.splitBrainEnabled);
    return { slot, isSpectator: slot >= effMax };
  }

  _hasActiveDevice(deviceId, excludeWs = null) {
    for (const sock of this.ctx.getWebSockets()) {
      if (excludeWs && sock === excludeWs) continue;
      const att = sock.deserializeAttachment();
      if (att && !att.disconnected && !att.superseded && att.deviceId === deviceId) {
        return true;
      }
    }
    return false;
  }

  _getActiveControllerCount(excludeWs = null) {
    const activeIds = new Set();
    for (const sock of this.ctx.getWebSockets()) {
      if (excludeWs && sock === excludeWs) continue;
      const att = sock.deserializeAttachment();
      if (
        att &&
        !att.disconnected &&
        !att.superseded &&
        att.role === "controller" &&
        typeof att.deviceId === "number" &&
        att.deviceId >= 1
      ) {
        activeIds.add(att.deviceId);
      }
    }
    return activeIds.size;
  }

  _getGraceControllerCount(room, now = Date.now(), excludeWs = null) {
    if (!room || !Array.isArray(room.devices)) return 0;
    let count = 0;
    for (let i = 1; i < room.devices.length; i++) {
      const dev = room.devices[i];
      if (!dev) continue;
      if (this._hasActiveDevice(i, excludeWs)) continue;
      if (this._isDeviceInGrace(dev, now)) count++;
    }
    return count;
  }

  _getOccupiedControllerCount(room, now = Date.now(), excludeWs = null) {
    if (!room || !Array.isArray(room.devices)) return 0;
    let count = 0;
    for (let i = 1; i < room.devices.length; i++) {
      if (this._isControllerOccupied(room, i, now, excludeWs)) {
        count++;
      }
    }
    return count;
  }

  _computeMasterControllerId(room, now = Date.now()) {
    if (!room || !Array.isArray(room.devices)) return undefined;
    let firstActive = undefined;
    let firstGrace = undefined;
    let gracePremium = undefined;
    for (let i = 1; i < room.devices.length; i++) {
      const dev = room.devices[i];
      if (!dev) continue;
      if (this._hasActiveDevice(i)) {
        if (dev.premium) return i;
        if (firstActive === undefined) firstActive = i;
      } else if (this._isDeviceInGrace(dev, now)) {
        if (dev.premium && gracePremium === undefined) gracePremium = i;
        if (firstGrace === undefined) firstGrace = i;
      }
    }
    if (firstActive !== undefined) return firstActive;
    return gracePremium !== undefined ? gracePremium : firstGrace;
  }

  _supersedeSocketsForDevice(targetDeviceId, keepWs, role = null) {
    for (const sock of this.ctx.getWebSockets()) {
      if (sock === keepWs) continue;
      const other = sock.deserializeAttachment();
      if (!other || other.disconnected || other.superseded) continue;
      if (role && other.role !== role) continue;
      if (other.deviceId === targetDeviceId) {
        sock.serializeAttachment({ ...other, superseded: true, disconnected: true });
        this.rateWindows.delete(other.socketId);
        try {
          sock.close(4001, "Superseded");
        } catch {}
      }
    }
  }

  async _ensureAlarmScheduled(now = Date.now()) {
    let existing = null;
    try {
      if (typeof this.ctx.storage.getAlarm === "function") {
        existing = await this.ctx.storage.getAlarm();
      }
    } catch {
      existing = null;
    }
    const target = now + ALARM_INTERVAL_MS;
    if (existing === null || existing === undefined || existing <= now || existing > target) {
      await this.ctx.storage.setAlarm(target);
    }
  }

  _checkMessageRateLimit(socketId) {
    const maxPerSec = Math.max(
      1,
      parseInt(this.env.MSG_RATE_LIMIT_PER_SEC || "120", 10) || 120
    );
    const now = Date.now();
    const cutoff = now - 1000;
    let stamps = this.rateWindows.get(socketId);
    if (!stamps) {
      stamps = [];
      this.rateWindows.set(socketId, stamps);
    }
    while (stamps.length > 0 && stamps[0] < cutoff) {
      stamps.shift();
    }
    if (stamps.length >= maxPerSec) {
      return false;
    }
    stamps.push(now);
    return true;
  }

  // RPC helper used by Worker HTTP router to check room availability / liveness
  async isScreenActive() {
    const room = await this._loadRoom();
    return Boolean(room && (this._hasActiveScreen() || this._isScreenInGrace(room)));
  }

  async fetch(request) {
    if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket Upgrade", { status: 426 });
    }

    const url = new URL(request.url);
    const rawCode = String(url.searchParams.get("room") || "").replace(/\D+/g, "");
    const role = url.searchParams.get("role") === "screen" ? "screen" : "controller";
    const clientIp = request.headers.get("X-Client-IP") || "127.0.0.1";
    const isLocal = request.headers.get("X-Worker-Local") === "1";

    if (!/^\d{6}$/.test(rawCode)) {
      return new Response("Invalid room code", { status: 400 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const socketId = crypto.randomUUID();
    const now = Date.now();

    this.ctx.acceptWebSocket(server, [role, socketId]);
    server.serializeAttachment({
      role,
      deviceId: null,
      rawCode,
      clientIp,
      isLocal,
      socketId,
      lastHeartbeatAt: now,
      disconnected: false,
      superseded: false,
    });
    await this._ensureAlarmScheduled(now);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== "string") return;

    // Enforce 256 KiB payload cap
    if (
      message.length > MAX_WS_PAYLOAD_BYTES ||
      textEncoder.encode(message).byteLength > MAX_WS_PAYLOAD_BYTES
    ) {
      this._sendJson(ws, {
        type: "error",
        code: "PAYLOAD_TOO_LARGE",
        message: "Payload exceeds 256 KiB limit.",
      });
      return;
    }

    let att = ws.deserializeAttachment();
    if (!att || att.disconnected || att.superseded) return;

    // Refresh liveness timestamp on EVERY inbound message
    const now = Date.now();
    att = { ...att, lastHeartbeatAt: now };
    ws.serializeAttachment(att);

    if (message === "ping") {
      try { ws.send("pong"); } catch {}
      return;
    }

    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    switch (msg.type) {
      case "heartbeat": {
        try { ws.send("pong"); } catch {}
        break;
      }
      case "ping_sync": {
        this._sendJson(ws, {
          type: "pong_sync",
          t0: msg.t0,
          serverTime: Date.now(),
        });
        break;
      }

      case "leave_room": {
        const freshAtt = ws.deserializeAttachment();
        if (!freshAtt || freshAtt.disconnected || freshAtt.superseded) return;
        ws.serializeAttachment({ ...freshAtt, disconnected: true, explicitLeave: true });
        this.rateWindows.delete(freshAtt.socketId);
        try {
          ws.close(1000, "Left room");
        } catch {}

        if (freshAtt.deviceId === null || freshAtt.deviceId === undefined) return;
        const room = await this._loadRoom();
        if (!room) return;

        if (freshAtt.role === "screen" && freshAtt.deviceId === 0) {
          if (this._hasActiveScreen(ws)) return;
          await this._finalizeScreenDisconnect(room, ws, "left_room");
        } else if (freshAtt.deviceId >= 1) {
          if (this._hasActiveDevice(freshAtt.deviceId, ws)) return;
          if (!room.devices[freshAtt.deviceId]) return;
          room.devices[freshAtt.deviceId] = null;
          await this._saveRoom(room);
          this._broadcastControllerRemoval(freshAtt.deviceId, "left_room", ws);
          await this._maybeHandleRoomEmpty(room, Date.now(), freshAtt.deviceId, ws);
        }
        break;
      }

      case "create_room": {
        if (att.role !== "screen") {
          this._sendJson(ws, {
            type: "error",
            code: "FORBIDDEN_ROLE",
            message: "Only screen sockets can create a room.",
          });
          return;
        }

        const games = await loadRoomGamesManifest(this.env);
        const freshAtt = ws.deserializeAttachment();
        if (!freshAtt || freshAtt.disconnected || freshAtt.superseded) return;

        const rawCode = freshAtt.rawCode;
        const code = formatRoomCode(rawCode);

        // Room-first flow: every newly created room always starts in the Waiting Room
        // (currentGame = null). Players must join the room before selecting a game.
        const uid = msg.uid || generateHexId("screen");
        const screenSessionId =
          typeof msg.screenSessionId === "string" && msg.screenSessionId.trim()
            ? msg.screenSessionId.trim().slice(0, 128)
            : generateHexId("sess");
        const screenDevice = {
          uid,
          location: null,
          url: null,
          client: { app: "cf-worker-web", version: 1 },
          language: normalizeLanguage(msg.language),
          auth: true,
          environment: { id: "cloudflare-edge", partner: "self-hosted" },
        };

        // Supersede any stale previous screen socket in this DO
        this._supersedeSocketsForDevice(0, ws, "screen");

        const screenLang = normalizeLanguage(msg.language);
        const createdAt = Date.now();
        const room = {
          rawCode,
          code,
          screenSessionId,
          screenOfflineSince: null,
          createdAt,
          lastActivityAt: createdAt,
          currentGame: null,
          lastGame: null,
          currentHash: "",
          paused: false,
          nextDeviceId: 1,
          devices: [screenDevice],
          screenIp: freshAtt.clientIp,
          isLocal: Boolean(freshAtt.isLocal),
          party: createDefaultPartyState(screenLang, msg.venue || ""),
        };

        const latestAtt = ws.deserializeAttachment();
        if (!latestAtt || latestAtt.disconnected || latestAtt.superseded) return;
        ws.serializeAttachment({
          ...latestAtt,
          deviceId: 0,
          lastHeartbeatAt: Math.max(Number(latestAtt.lastHeartbeatAt) || 0, Date.now()),
        });
        await this._saveRoom(room);
        await this._ensureAlarmScheduled();

        // Keep IP -> Room lookup fresh
        try {
          await this._platformStore().registerRoom(
            latestAtt.clientIp,
            code,
            rawCode,
            null
          );
        } catch {
          // non-fatal
        }

        this._sendJson(ws, {
          type: "room_created",
          code,
          rawCode,
          screenSessionId,
          device_id: 0,
          gameId: null,
          hash: "",
          games,
          serverTime: Date.now(),
          devices: serializeDevicesArray(room),
          party: serializePartyState(room.party),
        });
        break;
      }

      case "resume_screen": {
        if (att.role !== "screen") {
          this._sendJson(ws, {
            type: "error",
            code: "FORBIDDEN_ROLE",
            message: "Only screen sockets can resume a room.",
          });
          return;
        }

        const room = await this._loadRoom();
        const resumeNow = Date.now();
        const reqRawCode = msg.rawCode
          ? String(msg.rawCode).replace(/\D+/g, "")
          : att.rawCode;

        if (!room || (reqRawCode && room.rawCode !== reqRawCode)) {
          this._sendJson(ws, {
            type: "resume_failed",
            code: "ROOM_NOT_FOUND",
            message: "Room no longer exists.",
          });
          return;
        }

        const hasActiveScreen = this._hasActiveScreen(ws);
        const inScreenGrace = this._isScreenInGrace(room, resumeNow);
        const graceExpired =
          !hasActiveScreen &&
          typeof room.screenOfflineSince === "number" &&
          room.screenOfflineSince > 0 &&
          resumeNow - room.screenOfflineSince >= SCREEN_GRACE_MS;

        if (graceExpired) {
          await this._finalizeScreenDisconnect(room, ws, "screen_grace_expired");
          this._sendJson(ws, {
            type: "resume_failed",
            code: "ROOM_NOT_FOUND",
            message: "Room grace period expired.",
          });
          return;
        }

        const incomingSessionId =
          typeof msg.screenSessionId === "string"
            ? msg.screenSessionId.trim().slice(0, 128)
            : "";
        const incomingUid = typeof msg.uid === "string" ? msg.uid.trim() : "";
        const sessionMatches = Boolean(
          incomingSessionId &&
          room.screenSessionId &&
          incomingSessionId === room.screenSessionId
        );
        const uidMatches = Boolean(
          incomingUid &&
          room.devices[0] &&
          room.devices[0].uid === incomingUid
        );

        if (!sessionMatches && !inScreenGrace && !uidMatches) {
          this._sendJson(ws, {
            type: "resume_failed",
            code: "ROOM_NOT_FOUND",
            message: "Screen session does not match active room.",
          });
          return;
        }

        const games = await loadRoomGamesManifest(this.env);
        const freshAtt = ws.deserializeAttachment();
        if (!freshAtt || freshAtt.disconnected || freshAtt.superseded) return;

        // Supersede any existing screen socket without triggering disconnect/grace
        this._supersedeSocketsForDevice(0, ws, "screen");

        room.screenOfflineSince = null;
        if (freshAtt.clientIp) room.screenIp = freshAtt.clientIp;
        if (incomingSessionId) {
          room.screenSessionId = incomingSessionId;
        } else if (!room.screenSessionId) {
          room.screenSessionId = generateHexId("sess");
        }

        if (!room.devices[0]) {
          room.devices[0] = {
            uid: incomingUid || generateHexId("screen"),
            location: null,
            url: null,
            client: { app: "cf-worker-web", version: 1 },
            language: normalizeLanguage(msg.language),
            auth: true,
            environment: { id: "cloudflare-edge", partner: "self-hosted" },
          };
        } else {
          if (incomingUid) room.devices[0].uid = incomingUid;
          if (msg.language) room.devices[0].language = normalizeLanguage(msg.language);
        }

        ws.serializeAttachment({
          ...freshAtt,
          deviceId: 0,
          lastHeartbeatAt: Math.max(Number(freshAtt.lastHeartbeatAt) || 0, Date.now()),
        });
        await this._saveRoom(room);
        await this._ensureAlarmScheduled();

        try {
          await this._platformStore().registerRoom(
            room.screenIp,
            room.code,
            room.rawCode,
            room.currentGame || null
          );
        } catch {
          // non-fatal
        }

        const masterControllerId = this._computeMasterControllerId(room);
        this._sendJson(ws, {
          type: "room_resumed",
          code: room.code,
          rawCode: room.rawCode,
          screenSessionId: room.screenSessionId,
          device_id: 0,
          deviceId: 0,
          gameId: room.currentGame,
          currentGame: room.currentGame,
          hash: room.currentHash,
          currentHash: room.currentHash,
          paused: Boolean(room.paused),
          masterControllerId,
          games,
          serverTime: Date.now(),
          devices: serializeDevicesArray(room),
          party: serializePartyState(ensurePartyState(room)),
        });

        this._broadcast(
          {
            type: "screen_reconnected",
            code: room.code,
            rawCode: room.rawCode,
          },
          0,
          ws
        );
        break;
      }

      case "join_room": {
        const room = await this._loadRoom();
        const joinNow = Date.now();
        const screenAvailable = Boolean(
          room && (this._hasActiveScreen() || this._isScreenInGrace(room, joinNow))
        );
        if (!screenAvailable) {
          this._sendJson(ws, {
            type: "error",
            code: "ROOM_NOT_FOUND",
            message: `Room "${msg.code || att.rawCode}" was not found. Make sure a Screen is open.`,
          });
          return;
        }

        const incomingUid = typeof msg.uid === "string" ? msg.uid.trim() : "";
        let resumed = false;
        let deviceId = null;

        if (incomingUid && Array.isArray(room.devices)) {
          for (let i = 1; i < room.devices.length; i++) {
            const existing = room.devices[i];
            if (existing && existing.uid === incomingUid) {
              deviceId = i;
              resumed = true;
              break;
            }
          }
        }

        if (!resumed) {
          const maxControllers = Math.max(
            1,
            parseInt(this.env.MAX_CONTROLLERS || "16", 10) || 16
          );
          if (this._getOccupiedControllerCount(room, joinNow) >= maxControllers) {
            this._sendJson(ws, {
              type: "error",
              code: "ROOM_FULL",
              message: `Room is full (max ${maxControllers} controllers).`,
            });
            return;
          }

          if (
            typeof msg.preferredDeviceId === "number" &&
            Number.isInteger(msg.preferredDeviceId) &&
            msg.preferredDeviceId >= 1 &&
            !this._isControllerOccupied(room, msg.preferredDeviceId, joinNow)
          ) {
            deviceId = msg.preferredDeviceId;
            if (deviceId >= room.nextDeviceId) room.nextDeviceId = deviceId + 1;
          } else {
            while (this._isControllerOccupied(room, room.nextDeviceId, joinNow)) {
              room.nextDeviceId++;
            }
            deviceId = room.nextDeviceId++;
          }
        }

        const freshAtt = ws.deserializeAttachment();
        if (!freshAtt || freshAtt.disconnected || freshAtt.superseded) return;

        if (resumed) {
          this._supersedeSocketsForDevice(deviceId, ws, "controller");
        }

        const uid = incomingUid || generateHexId("ctrl");
        const prevDev = resumed ? room.devices[deviceId] : null;
        const providedNick = String(msg.nickname || "").trim().slice(0, 24);
        const nickname =
          providedNick || (prevDev && prevDev.nickname) || `Player ${deviceId}`;
        const hasAvatarProp = Object.prototype.hasOwnProperty.call(msg, "avatar");
        const initAvatar = hasAvatarProp ? sanitizePlayerAvatar(msg.avatar) : undefined;
        const avatar =
          initAvatar !== undefined
            ? initAvatar
            : prevDev
              ? prevDev.avatar || null
              : null;

        let ctrlDevice;
        if (prevDev) {
          ctrlDevice = {
            ...prevDev,
            uid,
            nickname,
            avatar,
            language: msg.language
              ? normalizeLanguage(msg.language)
              : prevDev.language || "en",
          };
          if (msg.avatarId !== undefined) ctrlDevice.avatarId = msg.avatarId;
          if (msg.avatarColor !== undefined) ctrlDevice.avatarColor = msg.avatarColor;
          delete ctrlDevice.offlineSince;
        } else {
          ctrlDevice = {
            uid,
            nickname,
            avatar,
            auth: true,
            picture: 1,
            premium: false,
            client: { app: "cf-worker-web", version: 1 },
            language: normalizeLanguage(msg.language),
            location: null,
          };
          if (msg.avatarId !== undefined) ctrlDevice.avatarId = msg.avatarId;
          if (msg.avatarColor !== undefined) ctrlDevice.avatarColor = msg.avatarColor;
        }

        while (room.devices.length <= deviceId) {
          room.devices.push(null);
        }
        room.devices[deviceId] = ctrlDevice;

        ws.serializeAttachment({
          ...freshAtt,
          deviceId,
          lastHeartbeatAt: Math.max(Number(freshAtt.lastHeartbeatAt) || 0, Date.now()),
        });
        await this._saveRoom(room);
        await this._ensureAlarmScheduled();

        const games = await loadRoomGamesManifest(this.env);
        const postAtt = ws.deserializeAttachment();
        if (!postAtt || postAtt.disconnected || postAtt.superseded) return;

        const masterControllerId = this._computeMasterControllerId(room);
        this._sendJson(ws, {
          type: "room_joined",
          code: room.code,
          rawCode: room.rawCode,
          device_id: deviceId,
          deviceId,
          resumed,
          gameId: room.currentGame,
          currentGame: room.currentGame,
          hash: room.currentHash,
          currentHash: room.currentHash,
          paused: Boolean(room.paused),
          masterControllerId,
          screenReconnecting: Boolean(
            !this._hasActiveScreen() && this._isScreenInGrace(room)
          ),
          games,
          serverTime: Date.now(),
          devices: serializeDevicesArray(room),
          party: serializePartyState(ensurePartyState(room)),
        });

        const wireDev = cloneDeviceForWire(ctrlDevice);
        if (resumed) {
          this._broadcast(
            {
              type: "peer_reconnected",
              deviceId,
              device_id: deviceId,
              uid: ctrlDevice.uid,
              device: wireDev,
              device_data: wireDev,
            },
            deviceId,
            ws
          );
          this._broadcast(
            {
              type: "game_update",
              device_id: deviceId,
              device_data: wireDev,
            },
            deviceId,
            ws
          );
        } else {
          this._broadcast(
            {
              type: "peer_joined",
              device_id: deviceId,
              device_data: wireDev,
            },
            deviceId,
            ws
          );
        }
        break;
      }

      case "select_game":
      case "load_game": {
        const room = await this._loadRoom();
        if (!room || att.deviceId === null) return;
        const games = await loadRoomGamesManifest(this.env);
        const requestedGameId = typeof msg.gameId === "string" ? msg.gameId.trim() : "";
        const selectedGame = requestedGameId
          ? games.find((g) => g.id === requestedGameId) || null
          : null;
        if (requestedGameId && !selectedGame) {
          this._sendJson(ws, {
            type: "error",
            code: "GAME_NOT_PLAYABLE_IN_ROOM",
            message: "This game cannot be played in a room.",
          });
          return;
        }
        const nextGame = selectedGame ? selectedGame.id : null;
        const nextHash = typeof msg.hash === "string" ? msg.hash : "";

        // Enforce room-first flow: games can only be launched once at least 1 player
        // has joined the room, and only by the Screen or Master Controller.
        if (nextGame !== null) {
          const occupiedControllers = this._getOccupiedControllerCount(room);
          if (occupiedControllers < 1) {
            this._sendJson(ws, {
              type: "error",
              code: "NO_PLAYERS_IN_ROOM",
              message:
                "At least 1 player must join the room before selecting a game.",
            });
            return;
          }
          const masterId = this._computeMasterControllerId(room);
          if (att.deviceId !== 0 && att.deviceId !== masterId) {
            this._sendJson(ws, {
              type: "error",
              code: "MASTER_ONLY",
              message:
                "Only the Master Controller or Screen can select a game.",
            });
            return;
          }
          const minPlayers = Math.max(1, Number(selectedGame.minPlayers) || 1);
          if (occupiedControllers < minPlayers) {
            this._sendJson(ws, {
              type: "error",
              code: "NOT_ENOUGH_PLAYERS",
              required: minPlayers,
              current: occupiedControllers,
              message: `This game requires at least ${minPlayers} players in the room.`,
            });
            return;
          }
        }

        if (nextGame !== null) {
          room.lastGame = nextGame;
        } else if (room.currentGame) {
          room.lastGame = room.currentGame;
        }
        room.currentGame = nextGame;
        room.currentHash = nextHash;
        room.paused = false;
        const partyOnLoad = ensurePartyState(room);
        partyOnLoad.activeTvFx = [];
        partyOnLoad.targetShieldUntil = {};
        partyOnLoad.cheers = {};
        partyOnLoad.energy = {};
        partyOnLoad.gameStartedAt = Date.now();

        for (let i = 0; i < room.devices.length; i++) {
          if (!room.devices[i]) continue;
          room.devices[i].location = null;
          delete room.devices[i].custom;
          if (i === 0) {
            delete room.devices[i].players;
            room.devices[i].url = nextGame
              ? (selectedGame?.screenUrl || `/games/${encodeURIComponent(nextGame)}/`)
              : null;
          }
        }
        await this._saveRoom(room);
        try {
          await this._platformStore().updateRoomGame(
            room.screenIp,
            room.rawCode,
            nextGame
          );
        } catch {}

        this._broadcast({
          type: "load_game",
          gameId: nextGame,
          hash: nextHash,
          party: serializePartyState(partyOnLoad),
        });
        break;
      }

      case "lobby_nav": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined || deviceId === 0) {
          return;
        }
        if (room.currentGame !== null) return;
        if (!this._checkMessageRateLimit(att.socketId)) return;

        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== masterId) return;

        const action = typeof msg.action === "string" ? msg.action : "";
        if (!VALID_LOBBY_NAV_ACTIONS.has(action)) return;

        this._sendToDevice(0, {
          type: "lobby_nav",
          from: deviceId,
          action,
          query: typeof msg.query === "string" ? msg.query.slice(0, 64) : undefined,
        });
        break;
      }

      case "lobby_state": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId !== 0) return;

        this._broadcast(
          {
            type: "lobby_state",
            view: msg.view,
            shelf: msg.shelf,
            index: msg.index,
            focusedGameId:
              typeof msg.focusedGameId === "string" && msg.focusedGameId
                ? msg.focusedGameId.slice(0, 128)
                : null,
            focusedGameName:
              typeof msg.focusedGameName === "string"
                ? msg.focusedGameName.slice(0, 128)
                : "",
            isFavorite: typeof msg.isFavorite === "boolean" ? msg.isFavorite : undefined,
            muted: typeof msg.muted === "boolean" ? msg.muted : undefined,
          },
          0
        );
        break;
      }

      case "pause":
      case "resume": {
        const room = await this._loadRoom();
        if (!room || att.deviceId === null) return;
        room.paused = msg.type === "pause";
        await this._saveRoom(room);
        this._broadcast(
          { type: "game_post", payload: { action: msg.type } },
          att.deviceId
        );
        break;
      }

      case "game_ready": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || !room.devices[deviceId]) return;

        const dev = room.devices[deviceId];
        dev.location = canonicalizeLocation(msg.location);
        delete dev.custom;
        if (deviceId === 0) {
          delete dev.players;
          dev.silencePlayers = !!msg.silencePlayers;
        }
        await this._saveRoom(room);

        const translations = msg.translation
          ? await loadGameTranslations(
              this.env,
              room.currentGame,
              dev.language,
              { allowLocal: Boolean(room.isLocal || att.isLocal) }
            )
          : undefined;

        this._sendJson(ws, {
          type: "game_ready_ack",
          device_id: deviceId,
          code: room.code,
          devices: serializeDevicesArray(room),
          server_time_offset: 0,
          translations,
          gameConfiguration: {
            transparentVideoSupport: true,
            unityVideoSupport: true,
          },
          gameSafeArea: { top: 0, left: 0, bottom: 1, right: 1 },
        });

        this._broadcast(
          {
            type: "game_update",
            device_id: deviceId,
            device_data: cloneDeviceForWire(dev),
          },
          deviceId
        );
        break;
      }

      case "game_message": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null) return;

        if (!this._checkMessageRateLimit(att.socketId)) {
          return;
        }

        const to = msg.to;
        if (to === undefined || to === null) {
          this._broadcast(
            {
              type: "game_message",
              from: deviceId,
              to: undefined,
              data: msg.data,
            },
            deviceId
          );
        } else {
          this._sendToDevice(Number(to), {
            type: "game_message",
            from: deviceId,
            to: Number(to),
            data: msg.data,
          });
        }
        break;
      }

      case "game_restart": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === 0) return;
        this._broadcast({ type: "game_restart", from: deviceId });
        break;
      }

      case "game_set": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || !room.devices[deviceId]) return;
        const dev = room.devices[deviceId];
        const { key, value } = msg;

        if (key === "custom") {
          dev.custom = value;
          await this._saveRoom(room);
          this._broadcast(
            {
              type: "game_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, { _is_custom_update: 1 }),
            },
            deviceId
          );
        } else if (key === "players") {
          if (deviceId === 0) {
            dev.players = Array.isArray(value) ? value : [];
            await this._saveRoom(room);
            this._broadcast(
              {
                type: "game_update",
                device_id: 0,
                device_data: cloneDeviceForWire(dev, { _is_players_update: 1 }),
              },
              0
            );
          }
        } else if (key === "home") {
          const games = await loadRoomGamesManifest(this.env);
          const { gameId, hash } = parseNavigateTarget(value, games);
          const targetGame = gameId !== null ? games.find((g) => g.id === gameId) : null;
          if (gameId !== null) {
            const occupiedControllers = this._getOccupiedControllerCount(room);
            if (occupiedControllers < 1) {
              this._sendJson(ws, {
                type: "error",
                code: "NO_PLAYERS_IN_ROOM",
                message:
                  "At least 1 player must join the room before selecting a game.",
              });
              return;
            }
            const minPlayers = Math.max(1, Number(targetGame?.minPlayers) || 1);
            if (occupiedControllers < minPlayers) {
              this._sendJson(ws, {
                type: "error",
                code: "NOT_ENOUGH_PLAYERS",
                required: minPlayers,
                current: occupiedControllers,
                message: `This game requires at least ${minPlayers} players in the room.`,
              });
              return;
            }
          }
          if (gameId !== null) {
            room.lastGame = gameId;
          } else if (room.currentGame) {
            room.lastGame = room.currentGame;
          }
          room.currentGame = gameId;
          room.currentHash = hash;
          room.paused = false;
          for (let i = 0; i < room.devices.length; i++) {
            if (!room.devices[i]) continue;
            room.devices[i].location = null;
            delete room.devices[i].custom;
            if (i === 0) {
              delete room.devices[i].players;
              room.devices[i].url = gameId
                ? (targetGame?.screenUrl || `/games/${encodeURIComponent(gameId)}/`)
                : null;
            }
          }
          await this._saveRoom(room);
          try {
            await this._platformStore().updateRoomGame(
              room.screenIp,
              room.rawCode,
              gameId
            );
          } catch {}
          this._broadcast({ type: "load_game", gameId, hash });
        } else if (key === "persistentrequest") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const uids = value && Array.isArray(value.uids) ? value.uids : [];
          const data = await this._platformStore().getPersistent(gameKey, uids);
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "persistentrequest", data },
          });
        } else if (key === "persistentstore") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const uid = value && value.uid ? String(value.uid) : dev.uid;
          const pKey = value && value.key;
          await this._platformStore().setPersistent(
            gameKey,
            uid,
            pKey,
            value ? value.value : undefined
          );
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "persistentstore", uid },
          });
        } else if (key === "highscore") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const levelName = String((value && value.level_name) || "");
          const levelVersion = String((value && value.level_version) || "");
          const score = Number(value && value.score);
          const rawUid = String((value && value.uid) || dev.uid);
          const uidArr = rawUid.split("|").filter(Boolean);
          const nicknames = uidArr.map((u) => {
            const matchDev = room.devices.find((d) => d && d.uid === u);
            return (matchDev && matchDev.nickname) || "Player";
          });

          const storedRecord = await this._platformStore().storeHighScore({
            game: gameKey,
            levelName,
            levelVersion,
            rawUid,
            uidArr,
            nicknames,
            score,
            scoreString: value && value.score_string,
            data: value && value.data !== undefined ? value.data : null,
          });

          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "highscore", highscore: storedRecord },
          });
        } else if (key === "highscores") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const levelName = String((value && value.level_name) || "");
          const levelVersion = String((value && value.level_version) || "");
          const list = await this._platformStore().getHighScores({
            game: gameKey,
            levelName,
            levelVersion,
            requestedUids: value && value.uids,
            ranks: value && value.ranks,
            total: value && value.total,
            top: value && value.top,
          });
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "highscores", highscores: list },
          });
        } else if (key === "ad") {
          this._broadcast({
            type: "game_post",
            payload: { action: "ad", complete: true },
          });
        } else if (key === "premium") {
          dev.premium = true;
          await this._saveRoom(room);
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "premium", device_id: deviceId },
          });
          this._broadcast(
            {
              type: "game_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, { _is_premium_update: 1 }),
            },
            deviceId
          );
        } else if (key === "email") {
          const slug =
            String(dev.nickname || `device${deviceId}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "") || "player";
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "email", email: `${slug}@gamehub.local` },
          });
        } else if (key === "photonengineauth") {
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "photonengineauth", data: { ticket: null } },
          });
        } else if (key === "immersive") {
          this._sendToDevice(0, { type: "immersive", value });
        }
        break;
      }

      case "set_language": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || !room.devices[deviceId]) return;
        const dev = room.devices[deviceId];
        const nextLang = normalizeLanguage(msg.language);
        dev.language = nextLang;
        await this._saveRoom(room);

        const translations = room.currentGame
          ? await loadGameTranslations(this.env, room.currentGame, nextLang, {
              allowLocal: Boolean(room.isLocal || att.isLocal),
            })
          : {};

        this._sendJson(ws, {
          type: "language_changed",
          language: nextLang,
          translations,
        });

        this._broadcast(
          {
            type: "game_update",
            device_id: deviceId,
            device_data: cloneDeviceForWire(dev),
          },
          deviceId
        );
        break;
      }

      case "update_profile": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || !room.devices[deviceId]) return;
        const dev = room.devices[deviceId];
        const nextName = String(msg.nickname || "")
          .trim()
          .slice(0, 24);
        let changed = false;
        if (nextName && nextName !== dev.nickname) {
          dev.nickname = nextName;
          dev.auth = true;
          changed = true;
        }
        if (Object.prototype.hasOwnProperty.call(msg, "avatar")) {
          const nextAvatar = sanitizePlayerAvatar(msg.avatar);
          if (nextAvatar !== undefined) {
            dev.avatar = nextAvatar;
            changed = true;
          }
        }
        if (changed) {
          await this._saveRoom(room);
          this._sendJson(ws, {
            type: "game_post",
            payload: {
              action: "profile",
              auth: dev.auth,
              nickname: dev.nickname,
              avatar: dev.avatar || null,
              picture: dev.picture,
            },
          });
          this._broadcast(
            {
              type: "game_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, { _is_profile_update: 1 }),
            },
            deviceId
          );
        }
        break;
      }

      case "game_event": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || !room.devices[deviceId]) return;
        const dev = room.devices[deviceId];
        if (msg.eventType === "requestUserMediaPermission") {
          this._sendJson(ws, {
            type: "game_post",
            payload: { action: "event", type: "promptUserMediaPermission" },
          });
        } else if (
          msg.eventType === "userMediaPermissionGranted" ||
          msg.eventType === "userMediaPermissionDenied"
        ) {
          dev.userMediaPermission = {
            granted: msg.eventType === "userMediaPermissionGranted",
          };
          await this._saveRoom(room);
          this._broadcast(
            {
              type: "game_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, {
                _is_userMediaPermission_update: 1,
              }),
            },
            deviceId
          );
        }
        break;
      }

      // ---------------------------------------------------------------------
      // Phase 1 Party Engine: Emoji Cannon, Chaos Sabotage, Split-Brain & Seat Rotation
      // ---------------------------------------------------------------------
      case "party_emoji": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined || deviceId === 0 || !room.devices[deviceId]) return;
        const presetId = String(msg.presetId || "");
        if (!PARTY_EMOJI_PRESETS.has(presetId)) return;
        const party = ensurePartyState(room);
        const now = Date.now();
        const key = String(deviceId);
        const lastAt = Number(party.lastEmojiAt[key]) || 0;
        if (now - lastAt < PARTY_EMOJI_COOLDOWN_MS) {
          this._sendJson(ws, {
            type: "party_notice",
            code: "EMOJI_COOLDOWN",
            remainingMs: PARTY_EMOJI_COOLDOWN_MS - (now - lastAt),
          });
          return;
        }
        party.lastEmojiAt[key] = now;
        bumpPartyStat(party, deviceId, "emojis");
        await this._saveRoom(room);
        const dev = room.devices[deviceId];
        const ctrls = this._getOrderedControllerIds(room);
        const idx = Math.max(0, ctrls.indexOf(deviceId));
        this._sendToDevice(0, {
          type: "party_emoji",
          from: deviceId,
          nickname: dev.nickname || `Player ${deviceId}`,
          avatar: dev.avatar || null,
          color: PARTY_COLORS[idx % PARTY_COLORS.length],
          presetId,
        });
        break;
      }

      case "party_config": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        if (typeof msg.chaosEnabled === "boolean") party.chaosEnabled = msg.chaosEnabled;
        if (typeof msg.splitBrainEnabled === "boolean") party.splitBrainEnabled = msg.splitBrainEnabled;
        await this._saveRoom(room);
        this._broadcast({ type: "party_state", ...serializePartyState(party) });
        break;
      }

      case "party_rotate_seats": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const n = Math.max(1, this._getOrderedControllerIds(room).length);
        party.seatOffset = ((Number(party.seatOffset) || 0) + 1) % n;
        await this._saveRoom(room);
        this._broadcast({ type: "party_state", ...serializePartyState(party) });
        break;
      }

      case "party_cheer": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined || deviceId === 0 || !room.devices[deviceId]) return;
        const targetId = Number(msg.targetDeviceId);
        if (!targetId || !room.devices[targetId] || !this._hasActiveDevice(targetId)) return;
        const party = ensurePartyState(room);
        const now = Date.now();
        const key = String(deviceId);
        const curEnergy = getSpectatorEnergy(party, deviceId, now);
        party.energy[key] = { value: curEnergy, updatedAt: now };
        party.cheers[key] = targetId;
        bumpPartyStat(party, deviceId, "cheers");
        await this._saveRoom(room);

        const sender = room.devices[deviceId];
        const target = room.devices[targetId];
        this._sendToDevice(0, {
          type: "party_cheer",
          from: deviceId,
          fromName: sender.nickname || `Player ${deviceId}`,
          targetDeviceId: targetId,
          targetName: target.nickname || `Player ${targetId}`,
          color: PARTY_COLORS[(targetId - 1) % PARTY_COLORS.length],
        });
        this._sendJson(ws, { type: "party_energy", energy: curEnergy, cheering: targetId });
        break;
      }

      case "party_sabotage": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined || deviceId === 0 || !room.devices[deviceId]) return;
        if (!room.currentGame) return;
        const party = ensurePartyState(room);
        if (!party.chaosEnabled) {
          this._sendJson(ws, { type: "party_notice", code: "CHAOS_DISABLED" });
          return;
        }
        const games = await loadRoomGamesManifest(this.env);
        const roleInfo = this._getDeviceSlotRole(room, deviceId, games);
        if (!roleInfo.isSpectator) {
          this._sendJson(ws, { type: "party_notice", code: "SPECTATOR_ONLY" });
          return;
        }
        const cardId = String(msg.cardId || "");
        const card = PARTY_SABOTAGE_CARDS[cardId];
        if (!card) return;

        const now = Date.now();
        const key = String(deviceId);
        const curEnergy = getSpectatorEnergy(party, deviceId, now);
        if (curEnergy < card.cost) {
          this._sendJson(ws, { type: "party_notice", code: "LOW_ENERGY", energy: curEnergy, required: card.cost });
          return;
        }

        if (card.tvFx) {
          party.activeTvFx = (party.activeTvFx || []).filter((exp) => exp > now);
          if (party.activeTvFx.length >= PARTY_MAX_TV_FX) {
            this._sendJson(ws, { type: "party_notice", code: "TV_FX_BUSY" });
            return;
          }
        }

        let targetId = null;
        let targetName = null;
        if (card.needsTarget) {
          targetId = Number(msg.targetDeviceId);
          if (!targetId || !room.devices[targetId] || !this._hasActiveDevice(targetId)) {
            this._sendJson(ws, { type: "party_notice", code: "INVALID_TARGET" });
            return;
          }
          const targetRole = this._getDeviceSlotRole(room, targetId, games);
          if (targetRole.isSpectator) {
            this._sendJson(ws, { type: "party_notice", code: "INVALID_TARGET" });
            return;
          }
          const shieldUntil = Number(party.targetShieldUntil[String(targetId)]) || 0;
          if (shieldUntil > now) {
            this._sendJson(ws, {
              type: "party_notice",
              code: "TARGET_SHIELDED",
              remainingMs: shieldUntil - now,
            });
            return;
          }
          targetName = room.devices[targetId].nickname || `Player ${targetId}`;
        }

        const nextEnergy = Math.max(0, curEnergy - card.cost);
        party.energy[key] = { value: nextEnergy, updatedAt: now };
        const expiresAt = now + card.durationMs;
        if (card.tvFx) {
          party.activeTvFx.push(expiresAt);
        }
        if (card.needsTarget && targetId) {
          party.targetShieldUntil[String(targetId)] = expiresAt + PARTY_TARGET_SHIELD_MS;
          bumpPartyStat(party, targetId, "sabotagedCount");
        }
        bumpPartyStat(party, deviceId, "sabotages");
        await this._saveRoom(room);

        const payload = {
          type: "party_sabotage_applied",
          cardId,
          from: deviceId,
          fromName: room.devices[deviceId].nickname || `Player ${deviceId}`,
          targetDeviceId: targetId,
          targetName,
          durationMs: card.durationMs,
          expiresAt,
          senderEnergy: nextEnergy,
        };

        this._sendToDevice(0, payload);
        if (targetId) this._sendToDevice(targetId, payload);
        this._sendJson(ws, payload);
        break;
      }

      // ---------------------------------------------------------------------
      // Phase 3: Party Gauntlet, Crowd Game Vote & Synchronized Punishment Wheel
      // ---------------------------------------------------------------------
      case "gauntlet_start": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const ctrlCount = this._getOccupiedControllerCount(room);
        if (ctrlCount < 1) return;
        const games = await loadRoomGamesManifest(this.env);
        const party = ensurePartyState(room);
        const lang = (room.devices[0] && room.devices[0].language) || "en";
        const presetId = String(msg.presetId || "quick_3");
        const rounds = buildGauntletRounds(presetId, games, ctrlCount, msg.customRounds);
        if (!rounds.length) return;

        const prevPunishments = party.gauntlet && party.gauntlet.punishments;
        const prevVenue = party.gauntlet && party.gauntlet.venue;
        party.stats = {};
        party.gameVote = createDefaultGameVoteState();
        party.gauntlet = {
          ...createDefaultGauntletState(lang, prevVenue || ""),
          active: true,
          phase: "playing",
          presetId,
          rounds,
          roundIndex: 0,
          autoRotate: msg.autoRotate !== false,
          punishments: Array.isArray(prevPunishments) && prevPunishments.length >= 2
            ? prevPunishments
            : (lang === "vi" ? DEFAULT_PUNISHMENTS_VI : DEFAULT_PUNISHMENTS_EN).slice(),
        };

        const firstGame = rounds[0];
        const firstGameMeta = games.find((g) => g.id === firstGame) || null;
        room.lastGame = firstGame;
        room.currentGame = firstGame;
        room.currentHash = "";
        room.paused = false;
        party.activeTvFx = [];
        party.targetShieldUntil = {};
        party.cheers = {};
        party.energy = {};
        party.gameStartedAt = Date.now();
        for (let i = 0; i < room.devices.length; i++) {
          if (!room.devices[i]) continue;
          room.devices[i].location = null;
          delete room.devices[i].custom;
          if (i === 0) {
            delete room.devices[i].players;
            room.devices[i].url = firstGameMeta?.screenUrl || `/games/${encodeURIComponent(firstGame)}/`;
          }
        }
        await this._saveRoom(room);
        try { await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, firstGame); } catch {}
        this._broadcast({
          type: "load_game",
          gameId: firstGame,
          hash: "",
          party: serializePartyState(party),
        });
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "gauntlet_end_round": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        if (!party.gauntlet.active || party.gauntlet.phase !== "playing") return;
        party.gauntlet.phase = "round_award";
        party.gauntlet.roundVotes = {};
        party.gauntlet.wheelOpen = false;
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "gauntlet_vote_mvp": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined || deviceId === 0 || !room.devices[deviceId]) return;
        const party = ensurePartyState(room);
        if (!party.gauntlet.active || party.gauntlet.phase !== "round_award") return;
        const targetId = Number(msg.targetDeviceId);
        if (!targetId || !room.devices[targetId]) return;
        party.gauntlet.roundVotes[String(deviceId)] = targetId;
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "gauntlet_award_round": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const g = party.gauntlet;
        if (!g.active || g.phase !== "round_award") return;

        let ranked = [];
        if (Array.isArray(msg.rankedIds) && msg.rankedIds.length) {
          for (const rawId of msg.rankedIds) {
            const nid = Number(rawId);
            if (nid >= 1 && room.devices[nid] && !ranked.includes(nid)) ranked.push(nid);
            if (ranked.length >= 3) break;
          }
        }
        if (!ranked.length) {
          const tally = new Map();
          for (const tid of Object.values(g.roundVotes || {})) {
            const n = Number(tid);
            if (n >= 1 && room.devices[n]) tally.set(n, (tally.get(n) || 0) + 1);
          }
          ranked = Array.from(tally.entries())
            .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
            .map(([id]) => id)
            .slice(0, 3);
        }
        if (!ranked.length) {
          ranked = this._getOrderedControllerIds(room).slice(0, 1);
        }

        const ptsTable = [3, 2, 1];
        ranked.forEach((pid, idx) => {
          const k = String(pid);
          g.scores[k] = (Number(g.scores[k]) || 0) + (ptsTable[idx] || 1);
        });
        g.roundVotes = {};
        g.roundIndex = (Number(g.roundIndex) || 0) + 1;

        if (g.roundIndex < g.rounds.length) {
          g.phase = "playing";
          const ctrls = this._getOrderedControllerIds(room);
          if (g.autoRotate && ctrls.length >= 2) {
            party.seatOffset = ((Number(party.seatOffset) || 0) + 1) % ctrls.length;
          }
          const nextGame = g.rounds[g.roundIndex];
          const roomGames = await loadRoomGamesManifest(this.env);
          const nextGameMeta = roomGames.find((x) => x.id === nextGame) || null;
          room.lastGame = nextGame;
          room.currentGame = nextGame;
          room.currentHash = "";
          room.paused = false;
          party.activeTvFx = [];
          party.targetShieldUntil = {};
          party.cheers = {};
          party.energy = {};
          party.gameStartedAt = Date.now();
          for (let i = 0; i < room.devices.length; i++) {
            if (!room.devices[i]) continue;
            room.devices[i].location = null;
            delete room.devices[i].custom;
            if (i === 0) {
              delete room.devices[i].players;
              room.devices[i].url = nextGameMeta?.screenUrl || `/games/${encodeURIComponent(nextGame)}/`;
            }
          }
          await this._saveRoom(room);
          try { await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, nextGame); } catch {}
          this._broadcast({
            type: "load_game",
            gameId: nextGame,
            hash: "",
            party: serializePartyState(party),
          });
          this._broadcast({ type: "gauntlet_state", gauntlet: g });
        } else {
          g.phase = "podium";
          const lang = (room.devices[0] && room.devices[0].language) || "en";
          const { leaderboard, awards } = computeGauntletLeaderboardAndAwards(room, party, lang);
          g.leaderboard = leaderboard;
          g.awards = awards;
          await this._saveRoom(room);
          try { await this._platformStore().recordVenueLeaderboard(g.venue || "default", leaderboard); } catch {}
          this._broadcast({ type: "gauntlet_state", gauntlet: g });
        }
        break;
      }

      case "gauntlet_stop": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        party.gauntlet.active = false;
        party.gauntlet.phase = "idle";
        party.gauntlet.wheelOpen = false;
        room.currentGame = null;
        room.currentHash = "";
        room.paused = false;
        party.activeTvFx = [];
        party.targetShieldUntil = {};
        party.cheers = {};
        party.energy = {};
        for (let i = 0; i < room.devices.length; i++) {
          if (!room.devices[i]) continue;
          room.devices[i].location = null;
          delete room.devices[i].custom;
          if (i === 0) {
            delete room.devices[i].players;
            room.devices[i].url = null;
          }
        }
        await this._saveRoom(room);
        try { await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, null); } catch {}
        this._broadcast({
          type: "load_game",
          gameId: null,
          hash: "",
          party: serializePartyState(party),
        });
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "party_wheel_open": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        party.gauntlet.wheelOpen = Boolean(msg.open);
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "party_wheel_update": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const lang = (room.devices[0] && room.devices[0].language) || "en";
        party.gauntlet.punishments = sanitizePunishmentsList(msg.punishments, lang);
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "party_wheel_spin": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const lang = (room.devices[0] && room.devices[0].language) || "en";
        const list = sanitizePunishmentsList(party.gauntlet.punishments, lang);
        party.gauntlet.punishments = list;

        const ctrls = this._getOrderedControllerIds(room);
        let victimId = Number(msg.victimDeviceId);
        if (!victimId || !room.devices[victimId]) {
          if (party.gauntlet.leaderboard && party.gauntlet.leaderboard.length) {
            victimId = party.gauntlet.leaderboard[party.gauntlet.leaderboard.length - 1].id;
          } else {
            victimId = ctrls.length ? ctrls[ctrls.length - 1] : 0;
          }
        }
        const victimDev = victimId && room.devices[victimId] ? room.devices[victimId] : null;
        const targetIndex = Math.floor(Math.random() * list.length);
        const spinId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

        party.gauntlet.wheelOpen = true;
        party.gauntlet.lastWheel = {
          spinId,
          targetIndex,
          label: list[targetIndex],
          victimId: victimId || null,
          victimName: (victimDev && victimDev.nickname) || (lang === "vi" ? "Người chơi" : "Player"),
          victimAvatar: (victimDev && victimDev.avatar) || null,
          spunAt: Date.now(),
        };
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }

      case "game_vote_start": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        if (room.currentGame) return;
        const ctrlCount = this._getOccupiedControllerCount(room);
        if (ctrlCount < 1) return;
        const games = (await loadRoomGamesManifest(this.env)).filter((g) => (Number(g.minPlayers) || 1) <= ctrlCount);
        if (!games.length) return;

        const pool = games.map((g) => g.id);
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
        }
        const candidates = pool.slice(0, Math.min(4, pool.length));
        const party = ensurePartyState(room);
        party.gameVote = {
          active: true,
          voteId: Date.now(),
          endsAt: Date.now() + 12000,
          candidates,
          votes: {},
        };
        await this._saveRoom(room);
        this._broadcast({ type: "game_vote_state", gameVote: party.gameVote });
        break;
      }

      case "game_vote_cast": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined || deviceId === 0 || !room.devices[deviceId]) return;
        const party = ensurePartyState(room);
        const gv = party.gameVote;
        if (!gv || !gv.active) return;
        const gameId = String(msg.gameId || "");
        if (!gv.candidates.includes(gameId)) return;
        gv.votes[String(deviceId)] = gameId;
        await this._saveRoom(room);
        this._broadcast({ type: "game_vote_state", gameVote: gv });
        break;
      }

      case "game_vote_finish": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === undefined) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const gv = party.gameVote;
        if (!gv || !gv.active) return;

        if (msg.cancel) {
          party.gameVote = createDefaultGameVoteState();
          await this._saveRoom(room);
          this._broadcast({ type: "game_vote_state", gameVote: party.gameVote });
          return;
        }

        const counts = new Map(gv.candidates.map((id) => [id, 0]));
        for (const gid of Object.values(gv.votes || {})) {
          if (counts.has(gid)) counts.set(gid, counts.get(gid) + 1);
        }
        let maxV = -1;
        let leaders = [];
        for (const [gid, c] of counts.entries()) {
          if (c > maxV) { maxV = c; leaders = [gid]; }
          else if (c === maxV) leaders.push(gid);
        }
        const winnerGame = leaders.length ? leaders[Math.floor(Math.random() * leaders.length)] : gv.candidates[0];
        party.gameVote = createDefaultGameVoteState();
        await this._saveRoom(room);
        this._broadcast({ type: "game_vote_state", gameVote: party.gameVote });

        if (winnerGame) {
          const roomGames = await loadRoomGamesManifest(this.env);
          const winnerMeta = roomGames.find((x) => x.id === winnerGame) || null;
          room.lastGame = winnerGame;
          room.currentGame = winnerGame;
          room.currentHash = "";
          room.paused = false;
          party.activeTvFx = [];
          party.targetShieldUntil = {};
          party.cheers = {};
          party.energy = {};
          party.gameStartedAt = Date.now();
          for (let i = 0; i < room.devices.length; i++) {
            if (!room.devices[i]) continue;
            room.devices[i].location = null;
            delete room.devices[i].custom;
            if (i === 0) {
              delete room.devices[i].players;
              room.devices[i].url = winnerMeta?.screenUrl || `/games/${encodeURIComponent(winnerGame)}/`;
            }
          }
          await this._saveRoom(room);
          try { await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, winnerGame); } catch {}
          this._broadcast({
            type: "load_game",
            gameId: winnerGame,
            hash: "",
            party: serializePartyState(party),
          });
        }
        break;
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    await this._handleDisconnect(ws, code, reason);
  }

  async webSocketError(ws) {
    await this._handleDisconnect(ws, 1006, "WebSocket error");
  }

  _broadcastControllerRemoval(deviceId, reason = "disconnected", excludeWs = null) {
    this._broadcast(
      {
        type: "connection_lost",
        device_id: deviceId,
        role: "controller",
        reason: String(reason || "disconnected"),
      },
      deviceId,
      excludeWs
    );
    this._broadcast(
      { type: "game_update", device_id: deviceId, device_data: null },
      deviceId,
      excludeWs
    );
    this._broadcast(
      { type: "peer_left", device_id: deviceId },
      deviceId,
      excludeWs
    );
  }

  async _maybeHandleRoomEmpty(
    room,
    now = Date.now(),
    excludeDeviceId = null,
    excludeWs = null
  ) {
    if (!room || room.currentGame === null) return false;
    const remaining = this._getOccupiedControllerCount(room, now, excludeWs);
    if (remaining > 0) return false;

    // If the last player left an active game (explicitly or after grace expired),
    // return the Screen to the Room Waiting screen so no game runs unattended.
    room.lastGame = room.currentGame;
    room.currentGame = null;
    room.currentHash = "";
    room.paused = false;
    if (room.devices[0]) {
      room.devices[0].location = null;
      room.devices[0].url = null;
      delete room.devices[0].custom;
      delete room.devices[0].players;
    }
    const partyEmpty = ensurePartyState(room);
    partyEmpty.gauntlet.active = false;
    partyEmpty.gauntlet.phase = "idle";
    partyEmpty.gauntlet.wheelOpen = false;
    partyEmpty.gameVote = createDefaultGameVoteState();
    await this._saveRoom(room);
    try {
      await this._platformStore().updateRoomGame(
        room.screenIp,
        room.rawCode,
        null
      );
    } catch {}
    this._broadcast(
      {
        type: "load_game",
        gameId: null,
        hash: "",
        reason: "room_empty",
        party: serializePartyState(partyEmpty),
      },
      excludeDeviceId,
      excludeWs
    );
    return true;
  }

  async _finalizeScreenDisconnect(room, excludeWs = null, reason = "screen_disconnected") {
    this._broadcast(
      {
        type: "connection_lost",
        device_id: 0,
        role: "screen",
        reason: String(reason || "screen_disconnected"),
      },
      0,
      excludeWs
    );
    this._broadcast(
      { type: "screen_disconnected", reason: String(reason || "screen_disconnected") },
      0,
      excludeWs
    );
    try {
      await this._platformStore().deleteRoom(room.screenIp, room.rawCode);
    } catch {}
    await this._saveRoom(null);
  }

  async alarm() {
    const now = Date.now();

    // 1. Timeout stale sockets after HEARTBEAT_TIMEOUT_MS (60s)
    const sockets = [...this.ctx.getWebSockets()];
    for (const ws of sockets) {
      const att = ws.deserializeAttachment();
      if (!att || att.disconnected || att.superseded) continue;

      let lastActivity = Number(att.lastHeartbeatAt || 0);
      if (typeof this.ctx.getWebSocketAutoResponseTimestamp === "function") {
        try {
          const autoTs = this.ctx.getWebSocketAutoResponseTimestamp(ws);
          if (autoTs instanceof Date) {
            const t = autoTs.getTime();
            if (Number.isFinite(t) && t > lastActivity) lastActivity = t;
          } else if (typeof autoTs === "number" && autoTs > lastActivity) {
            lastActivity = autoTs;
          }
        } catch {}
      }

      if (now - lastActivity > HEARTBEAT_TIMEOUT_MS) {
        await this._handleDisconnect(ws, 4000, "Heartbeat timeout");
      }
    }

    // 2. Finalize expired grace windows & prevent zombie rooms/seats
    let room = await this._loadRoom();
    let hasPendingGrace = false;

    if (room) {
      if (this._hasActiveScreen()) {
        if (room.screenOfflineSince) {
          room.screenOfflineSince = null;
          await this._saveRoom(room);
        }
      } else if (
        typeof room.screenOfflineSince === "number" &&
        room.screenOfflineSince > 0
      ) {
        if (now - room.screenOfflineSince >= SCREEN_GRACE_MS) {
          await this._finalizeScreenDisconnect(room, null, "screen_grace_expired");
          room = null;
        } else {
          hasPendingGrace = true;
        }
      } else {
        // Orphaned room without active screen socket and without screenOfflineSince
        const lastRef = Number(room.lastActivityAt || room.createdAt || 0);
        if (lastRef > 0 && now - lastRef >= SCREEN_GRACE_MS) {
          await this._finalizeScreenDisconnect(room, null, "screen_orphaned");
          room = null;
        } else {
          room.screenOfflineSince = now;
          await this._saveRoom(room);
          hasPendingGrace = true;
        }
      }
    }

    if (room && Array.isArray(room.devices)) {
      const expiredControllerIds = [];
      let roomDirty = false;

      for (let i = 1; i < room.devices.length; i++) {
        const dev = room.devices[i];
        if (!dev) continue;
        if (this._hasActiveDevice(i)) {
          if (dev.offlineSince) {
            delete dev.offlineSince;
            roomDirty = true;
          }
          continue;
        }
        if (typeof dev.offlineSince === "number" && dev.offlineSince > 0) {
          if (now - dev.offlineSince >= CONTROLLER_GRACE_MS) {
            expiredControllerIds.push(i);
          } else {
            hasPendingGrace = true;
          }
        } else {
          // Orphaned controller slot with no socket -> start grace so it cannot leak
          dev.offlineSince = now;
          roomDirty = true;
          hasPendingGrace = true;
        }
      }

      if (roomDirty && expiredControllerIds.length === 0) {
        await this._saveRoom(room);
      }

      if (expiredControllerIds.length > 0) {
        for (const id of expiredControllerIds) {
          room.devices[id] = null;
        }
        await this._saveRoom(room);
        for (const id of expiredControllerIds) {
          this._broadcastControllerRemoval(id, "grace_expired", null);
        }
        await this._maybeHandleRoomEmpty(room, now, null, null);
      }

      // Hard-cap totally idle rooms with no active sockets and no grace pending
      if (!this._hasAnyActiveSockets() && !hasPendingGrace) {
        const lastActivity = Number(room.lastActivityAt || room.createdAt || 0);
        if (!lastActivity || now - lastActivity >= ROOM_TTL_MS) {
          await this._finalizeScreenDisconnect(room, null, "room_expired");
          room = null;
        }
      }
    }

    // 3. Keep alarm scheduled while any active socket or pending grace timer exists
    if (this._hasAnyActiveSockets() || hasPendingGrace) {
      await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    }
  }

  async _handleDisconnect(ws, code, reason) {
    const att = ws.deserializeAttachment();
    if (!att || att.disconnected || att.superseded) return;

    ws.serializeAttachment({ ...att, disconnected: true });
    this.rateWindows.delete(att.socketId);

    try {
      ws.close(code || 1000, reason || "Closed");
    } catch {
      // already closed
    }

    if (att.deviceId === null || att.deviceId === undefined) return;
    if (this._hasActiveDevice(att.deviceId, ws)) return;

    const room = await this._loadRoom();
    if (!room) return;

    // Re-check after await in case a replacement socket resumed this device
    if (this._hasActiveDevice(att.deviceId, ws)) return;

    const now = Date.now();

    if (att.role === "screen" && att.deviceId === 0) {
      if (this._hasActiveScreen(ws)) return;
      room.screenOfflineSince = now;
      await this._saveRoom(room);
      this._broadcast(
        {
          type: "screen_reconnecting",
          graceMs: SCREEN_GRACE_MS,
          offlineSince: now,
        },
        0,
        ws
      );
      await this._ensureAlarmScheduled(now);
    } else if (att.deviceId >= 1) {
      const dev = room.devices[att.deviceId];
      if (!dev) return;
      dev.offlineSince = now;
      await this._saveRoom(room);
      this._broadcast(
        {
          type: "peer_reconnecting",
          deviceId: att.deviceId,
          device_id: att.deviceId,
          uid: dev.uid || null,
          graceMs: CONTROLLER_GRACE_MS,
          offlineSince: now,
        },
        att.deviceId,
        ws
      );
      await this._ensureAlarmScheduled(now);
    }
  }
}

// ---------------------------------------------------------------------------
// Cloudflare Worker HTTP & WebSocket Router
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();
    const workerRole = getWorkerRole(env);

    // Role isolation: public "web" Worker blocks all admin routes & pages
    if (workerRole === "web") {
      if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
        return jsonResponse({ error: "Not Found" }, url, 404);
      }
      if (pathname === "/admin" || pathname === "/admin/" || pathname === "/admin.html") {
        return withSecurityHeaders(new Response("Not Found", { status: 404 }), url);
      }
    }

    // Role isolation: dedicated "admin" Worker serves Admin UI, Admin API, and static assets only
    if (workerRole === "admin") {
      if (pathname.startsWith("/api/admin/")) {
        return handleAdminApi(request, env, url);
      }

      if (pathname === "/api/admin") {
        return jsonResponse({ error: "Not Found" }, url, 404);
      }

      if (pathname === "/favicon.ico") {
        return withSecurityHeaders(
          new Response(FAVICON_SVG, {
            status: 200,
            headers: {
              "Content-Type": "image/svg+xml",
              "Cache-Control": "public, max-age=86400",
            },
          }),
          url
        );
      }

      if (
        pathname === "/" ||
        pathname === "/index.html" ||
        pathname === "/admin" ||
        pathname === "/admin/" ||
        pathname === "/admin.html"
      ) {
        const res = await fetchStaticAsset(env, "/admin.html");
        return withSecurityHeaders(res, url, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-cache",
        });
      }

      const isPlayerPage =
        pathname === "/screen" ||
        pathname === "/screen/" ||
        pathname === "/controller" ||
        pathname === "/controller/" ||
        pathname === "/universal-controller" ||
        pathname === "/universal-controller/" ||
        pathname === "/universal-controller.html" ||
        pathname === "/simulator" ||
        pathname === "/simulator/" ||
        pathname === "/play" ||
        pathname.startsWith("/play/");

      if (isPlayerPage) {
        if (method === "GET" || method === "HEAD") {
          const gameOrigin = parseConfiguredGameOrigin(env);
          if (gameOrigin) {
            return withSecurityHeaders(
              Response.redirect(`${gameOrigin}${pathname}${url.search}`, 302),
              url
            );
          }
        }
        return withSecurityHeaders(new Response("Not Found", { status: 404 }), url);
      }

      if (
        pathname === "/ws" ||
        pathname === "/api/rooms" ||
        pathname === "/api/latest-room" ||
        pathname === "/api/info" ||
        pathname === "/api/venue-leaderboard" ||
        pathname === "/api/games" ||
        pathname.startsWith("/api/games/") ||
        pathname === "/host-screen.html" ||
        pathname === "/host-controller.html" ||
        pathname === "/simulator.html" ||
        pathname === "/games/translations" ||
        pathname === "/games/translations/"
      ) {
        if (pathname.startsWith("/api/")) {
          return jsonResponse({ error: "Not Found" }, url, 404);
        }
        return withSecurityHeaders(new Response("Not Found", { status: 404 }), url);
      }

      const assetRes = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetRes, url);
    }

    if (pathname.startsWith("/api/admin/")) {
      return handleAdminApi(request, env, url);
    }

    if (pathname === "/admin" || pathname === "/admin/") {
      const res = await fetchStaticAsset(env, "/admin.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
    }

    // 1. Allocate a new 6-digit room & register (CF-Connecting-IP -> code)
    if (pathname === "/api/rooms" && method === "POST") {
      const ip = getClientIp(request);
      let rawCode = null;

      for (let attempt = 0; attempt < 12; attempt++) {
        const candidate = generateRandomRawCode();
        const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(candidate));
        const active = await stub.isScreenActive();
        if (!active) {
          rawCode = candidate;
          break;
        }
      }
      if (!rawCode) {
        rawCode = generateRandomRawCode();
      }

      const code = formatRoomCode(rawCode);
      const store = env.PLATFORM_STORE.get(
        env.PLATFORM_STORE.idFromName("global")
      );
      await store.registerRoom(ip, code, rawCode, null);

      return jsonResponse({ code, rawCode }, url, 200);
    }

    // 2. Same-IP latest room lookup (isolated strictly by CF-Connecting-IP)
    if (pathname === "/api/latest-room" && method === "GET") {
      const ip = getClientIp(request);
      const store = env.PLATFORM_STORE.get(
        env.PLATFORM_STORE.idFromName("global")
      );
      const entry = await store.lookupLatestRoom(ip);

      if (entry && entry.rawCode) {
        const roomStub = env.GAME_ROOM.get(
          env.GAME_ROOM.idFromName(entry.rawCode)
        );
        const active = await roomStub.isScreenActive();
        if (active) {
          return jsonResponse(entry, url, 200);
        }
      }
      return jsonResponse({ code: null, rawCode: null, gameId: null }, url, 200);
    }

    // 3. Games manifest via Workers Static Assets
    if (pathname === "/api/games" && method === "GET") {
      return jsonResponse({ games: await loadGamesManifest(env) }, url, 200, {
        "Cache-Control": "no-store",
      });
    }

    const gameByIdMatch = pathname.match(/^\/api\/games\/([^/]+)$/);
    if (gameByIdMatch && (method === "GET" || method === "HEAD")) {
      let gameId;
      try {
        gameId = decodeURIComponent(gameByIdMatch[1]);
      } catch {
        return jsonResponse({ error: "Invalid game id" }, url, 400);
      }
      const games = await loadGamesManifest(env);
      const game = games.find((item) => item.id === gameId && item.enabled !== false);
      if (!game) {
        return jsonResponse({ error: "Game not found" }, url, 404);
      }
      if (method === "HEAD") {
        return withSecurityHeaders(
          new Response(null, {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          }),
          url
        );
      }
      return jsonResponse({ ok: true, game }, url, 200, {
        "Cache-Control": "no-store",
      });
    }

    // Direct-play games launch directly without creating a room (mobile-only).
    const soloMatch = pathname.match(/^\/play\/([^/]+)\/?$/i);
    if (soloMatch && (method === "GET" || method === "HEAD")) {
      let gameId;
      try {
        gameId = decodeURIComponent(soloMatch[1]);
      } catch {
        return withSecurityHeaders(new Response("Invalid game id", { status: 400 }), url);
      }
      const games = await loadGamesManifest(env);
      const game = games.find((item) => item.id === gameId && item.enabled !== false);
      if (!game) return withSecurityHeaders(new Response("Game Not Found", { status: 404 }), url);
      const caps = resolvePlayCapabilities(game);
      const directUrl = game.playerUrl || (caps.allowDirectPlay ? game.screenUrl : null);
      if (!caps.allowDirectPlay || !directUrl) {
        return withSecurityHeaders(new Response("This game does not support Direct Play", { status: 409 }), url);
      }
      if (!isMobileRequest(request)) {
        return buildMobileOnlyGateResponse(game, url, method);
      }
      let resolvedEntry;
      try {
        resolvedEntry = new URL(directUrl, url.origin);
      } catch {
        return withSecurityHeaders(new Response("Invalid game URL", { status: 400 }), url);
      }
      if (resolvedEntry.protocol !== "https:" && resolvedEntry.protocol !== "http:") {
        return withSecurityHeaders(new Response("Invalid game URL", { status: 400 }), url);
      }
      const canRedirectNewTab =
        game.launchMode === "new_tab" &&
        !/^\/games\/[^/]+\/screen\.html$/i.test(resolvedEntry.pathname);
      if (canRedirectNewTab) {
        return withSecurityHeaders(Response.redirect(resolvedEntry.toString(), 302), url);
      }
      const directTarget = new URL("/", url.origin);
      directTarget.searchParams.set("direct", game.id);
      const langParam = url.searchParams.get("lang");
      if (langParam) directTarget.searchParams.set("lang", langParam);
      return withSecurityHeaders(Response.redirect(directTarget.toString(), 302), url);
    }

    // Phase 3 Venue Kiosk Daily Top-10 Leaderboard (SQLite PlatformStoreDO)
    if (pathname === "/api/venue-leaderboard" && method === "GET") {
      const venueParam = url.searchParams.get("venue") || "default";
      const store = env.PLATFORM_STORE.get(
        env.PLATFORM_STORE.idFromName("global")
      );
      const data = await store.getVenueLeaderboard(venueParam);
      return jsonResponse({ ok: true, ...data }, url, 200);
    }

    // 4. Launcher metadata (strictly IP-scoped latestRoom + feature flags)
    if (pathname === "/api/info" && method === "GET") {
      const ip = getClientIp(request);
      const store = env.PLATFORM_STORE.get(
        env.PLATFORM_STORE.idFromName("global")
      );
      const [latest, games] = await Promise.all([
        store.lookupLatestRoom(ip),
        loadGamesManifest(env),
      ]);

      let activeLatestCode = null;
      let activeLatestRawCode = null;
      if (latest && latest.rawCode) {
        const roomStub = env.GAME_ROOM.get(
          env.GAME_ROOM.idFromName(latest.rawCode)
        );
        if (await roomStub.isScreenActive()) {
          activeLatestCode = latest.code;
          activeLatestRawCode = latest.rawCode;
        }
      }

      return jsonResponse(
        {
          origin: url.origin,
          simulatorEnabled: env.ENABLE_SIMULATOR === "true",
          autoRoleRedirect: env.AUTO_ROLE_REDIRECT === "true",
          latestRoom: activeLatestCode,
          latestRawCode: activeLatestRawCode,
          games,
        },
        url,
        200
      );
    }

    // 5. WebSocket Room Hub Upgrade -> GameRoomDO
    if (pathname === "/ws") {
      if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
        return withSecurityHeaders(
          new Response("Expected Upgrade: websocket", { status: 426 }),
          url
        );
      }
      if (!isOriginAllowed(request, env, url)) {
        return withSecurityHeaders(
          new Response("Forbidden Origin", { status: 403 }),
          url
        );
      }

      const rawCode = String(url.searchParams.get("room") || "").replace(
        /\D+/g,
        ""
      );
      const role = url.searchParams.get("role");
      if (!/^\d{6}$/.test(rawCode) || (role !== "screen" && role !== "controller")) {
        return withSecurityHeaders(
          new Response("Invalid room or role query parameters", { status: 400 }),
          url
        );
      }

      const roomStub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(rawCode));
      const headers = new Headers(request.headers);
      headers.set("X-Client-IP", getClientIp(request));
      headers.set("X-Worker-Local", isLocalWorkerRequest(url) ? "1" : "0");

      const doReq = new Request(
        `https://do.local/ws?room=${encodeURIComponent(rawCode)}&role=${encodeURIComponent(role)}`,
        {
          method: "GET",
          headers,
        }
      );
      return roomStub.fetch(doReq);
    }

    // 7. Inline Favicon (zero 404 noise)
    if (pathname === "/favicon.ico") {
      return withSecurityHeaders(
        new Response(FAVICON_SVG, {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml",
            "Cache-Control": "public, max-age=86400",
          },
        }),
        url
      );
    }

    // 8. Host Shell Routes
    if (pathname === "/" || pathname === "/index.html") {
      if (
        pathname === "/" &&
        env.AUTO_ROLE_REDIRECT === "true" &&
        !url.searchParams.has("direct")
      ) {
        const target = isMobileRequest(request) ? "/controller" : "/screen";
        return withSecurityHeaders(
          Response.redirect(new URL(target + url.search, url.origin).toString(), 302),
          url
        );
      }
      const res = await fetchStaticAsset(env, "/index.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
    }

    if (pathname === "/screen" || pathname === "/screen/") {
      const res = await fetchStaticAsset(env, "/host-screen.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
    }

    if (pathname === "/controller" || pathname === "/controller/") {
      const res = await fetchStaticAsset(env, "/host-controller.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
    }

    if (
      pathname === "/universal-controller" ||
      pathname === "/universal-controller/" ||
      pathname === "/universal-controller.html"
    ) {
      const res = await fetchStaticAsset(env, "/universal-controller.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
    }

    if (pathname === "/game-client.js" || pathname.startsWith("/bridges/")) {
      if (method === "OPTIONS") {
        return withSecurityHeaders(new Response(null, { status: 204 }), url, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Cross-Origin-Resource-Policy": "cross-origin",
        });
      }
      const assetRes = await env.ASSETS.fetch(request);
      return withSecurityHeaders(assetRes, url, {
        "Access-Control-Allow-Origin": "*",
        "Cross-Origin-Resource-Policy": "cross-origin",
      });
    }

    if (pathname === "/simulator" || pathname === "/simulator/") {
      if (env.ENABLE_SIMULATOR !== "true") {
        return withSecurityHeaders(
          new Response("Simulator is disabled in this environment.", {
            status: 404,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          }),
          url
        );
      }
      const res = await fetchStaticAsset(env, "/simulator.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
    }

    // 9a. Per-game translations endpoint: GET /games/translations/?id=<gameId>&language=<en|vi>
    if (
      (pathname === "/games/translations/" || pathname === "/games/translations") &&
      (method === "GET" || method === "HEAD")
    ) {
      const gameId = url.searchParams.get("id") || "";
      const language = normalizeLanguage(url.searchParams.get("language"));
      const translations = await loadGameTranslations(env, gameId, language, {
        allowLocal: isLocalWorkerRequest(url),
      });
      return jsonResponse(translations, url, 200, {
        "Cache-Control": "public, max-age=60",
      });
    }

    // 8. Games Static Assets (/games/<id>/*)
    if (pathname.startsWith("/games/")) {
      // Prevent opening game HTML pages directly outside a room host iframe
      if (
        (method === "GET" || method === "HEAD") &&
        request.headers.get("Sec-Fetch-Dest") === "document"
      ) {
        if (/^\/games\/[^/]+\/player\.html$/i.test(pathname)) {
          let gameId;
          try {
            gameId = decodeURIComponent(pathname.split("/")[2]);
          } catch {
            return withSecurityHeaders(new Response("Bad Request", { status: 400 }), url);
          }
          const games = await loadGamesManifest(env);
          const game = games.find((item) => item.id === gameId && item.enabled !== false);
          if (game && resolvePlayCapabilities(game).allowDirectPlay) {
            if (!isMobileRequest(request)) {
              return buildMobileOnlyGateResponse(game, url, method);
            }
            // Mobile direct-play standalone players (static or uploaded) are allowed as documents.
          } else {
            return withSecurityHeaders(new Response("Game Not Found", { status: 404 }), url);
          }
        }
        if (/^\/games\/[^/]+\/screen\.html$/i.test(pathname)) {
          return withSecurityHeaders(
            Response.redirect(new URL(`/screen${url.search}`, url.origin).toString(), 302),
            url
          );
        }
        if (/^\/games\/[^/]+\/controller\.html$/i.test(pathname)) {
          return withSecurityHeaders(
            Response.redirect(new URL(`/controller${url.search}`, url.origin).toString(), 302),
            url
          );
        }
      }

      const rel = pathname.slice("/games/".length);
      const slashIdx = rel.indexOf("/");
      let gameId = slashIdx >= 0 ? rel.slice(0, slashIdx) : rel;
      try {
        gameId = decodeURIComponent(gameId);
      } catch {
        return withSecurityHeaders(new Response("Bad Request", { status: 400 }), url);
      }
      const subPath = slashIdx >= 0 ? rel.slice(slashIdx + 1) : "";

      const uploadedGame = await getAdminStore(env).getAdminGame(gameId);
      if (uploadedGame?.enabled && uploadedGame.source !== "external" && env.GAME_ASSETS) {
        let decodedPath;
        try { decodedPath = decodeURIComponent(subPath); } catch {
          return withSecurityHeaders(new Response("Bad Request", { status: 400 }), url);
        }
        const cleanPath = safeUploadedPath(decodedPath);
        if (!cleanPath) return withSecurityHeaders(new Response("Not Found", { status: 404 }), url);
        const object = await env.GAME_ASSETS.get(`games/${gameId}/${cleanPath}`);
        if (object) {
          const headers = new Headers();
          object.writeHttpMetadata(headers);
          headers.set("ETag", object.httpEtag);
          if (!headers.has("Content-Type")) {
            const ext = cleanPath.slice(cleanPath.lastIndexOf(".")).toLowerCase();
            headers.set("Content-Type", INNER_MIME_TYPES[ext] || "application/octet-stream");
          }
          headers.set("Cache-Control", cleanPath.endsWith(".html") ? "no-cache" : "public, max-age=3600");
          return withSecurityHeaders(new Response(method === "HEAD" ? null : object.body, { headers }), url);
        }
      }

      const res = await fetchStaticAsset(env, pathname);
      if (!res.ok) {
        return withSecurityHeaders(
          new Response("Game Asset Not Found", { status: res.status }),
          url
        );
      }
      return withSecurityHeaders(res, url, getGameAssetHeaders(pathname));
    }

    // 10. Remaining Static Assets (CSS, etc.)
    const assetRes = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetRes, url);
  },
};
