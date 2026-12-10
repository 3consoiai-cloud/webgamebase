import { DurableObject } from "cloudflare:workers";
import portalGamesRegistry from "./portal-games.json";

/**
 * AirConsole-Compatible Host on Cloudflare Workers + SQLite Durable Objects
 * Zero external runtime dependencies — clean ES Modules.
 */

function normalizePortalOrigin(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(s) ? s : "";
}

function getPortalGameOrigin(game, defaultOrigin = "") {
  return normalizePortalOrigin((game && game.portalOrigin) || defaultOrigin);
}

function getPortalUpstreamPrefix(game, defaultOrigin = "") {
  const origin = getPortalGameOrigin(game, defaultOrigin);
  if (!origin) return "";
  const rawSlug = String((game && game.portalSlug) || "").trim().replace(/^\/+|\/+$/g, "");
  if (!rawSlug) return origin;
  const encodedSlug = rawSlug
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return encodedSlug ? `${origin}/${encodedSlug}` : origin;
}

const PORTAL_ORIGIN = normalizePortalOrigin(portalGamesRegistry?.portalOrigin);
const PORTAL_GAMES_BY_ID = new Map();
const PORTAL_ALLOWED_COVERS = new Map();
for (const pg of Array.isArray(portalGamesRegistry?.games) ? portalGamesRegistry.games : []) {
  const origin = getPortalGameOrigin(pg, PORTAL_ORIGIN);
  if (!pg || !pg.id || !origin) continue;
  PORTAL_GAMES_BY_ID.set(pg.id, pg);
  if (pg.portalCover) {
    const cleanCover = String(pg.portalCover).replace(/^\/+/, "");
    if (cleanCover) {
      const upstreamCoverUrl = `${origin}/${cleanCover}`;
      const coverEntry = { url: upstreamCoverUrl, game: pg };
      PORTAL_ALLOWED_COVERS.set(`${pg.id}/${cleanCover}`, coverEntry);
      if (!PORTAL_ALLOWED_COVERS.has(cleanCover)) {
        PORTAL_ALLOWED_COVERS.set(cleanCover, coverEntry);
      }
    }
  }
}

async function fetchPortalUpstream(env, game, upstreamUrl, init = {}) {
  const bindingName = game && typeof game.serviceBinding === "string" ? game.serviceBinding : "";
  const svc = bindingName && env ? env[bindingName] : null;
  if (svc && typeof svc.fetch === "function") {
    try {
      const svcInit = {
        method: init.method || "GET",
        headers: init.headers,
      };
      const svcRes = await svc.fetch(new Request(upstreamUrl, svcInit));
      if (svcRes.status !== 503) {
        return svcRes;
      }
      // In `wrangler dev --local`, unbound service bindings return 503; fall back to public HTTPS fetch.
      try {
        await svcRes.body?.cancel();
      } catch {}
    } catch {
      // Fallback to public HTTPS fetch when local dev service binding is unavailable
    }
  }
  return fetch(upstreamUrl, init);
}

function safeInlineJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildPortalHeadInject(game) {
  const safeCfg = safeInlineJson(game);
  const upstreamPrefix = getPortalUpstreamPrefix(game, PORTAL_ORIGIN);
  const vpsBase = game.useVpsAssetBase && upstreamPrefix
    ? `window.__VPS_ASSET_BASE__=${safeInlineJson(`${upstreamPrefix}/`)};` +
      `(function(){var o=window.fetch;if(typeof o!=="function")return;var p=window.__VPS_ASSET_BASE__,l="/games/"+encodeURIComponent(window.AC_PORTAL_GAME.id)+"/";window.fetch=function(i,n){try{var u=typeof i==="string"?i:(i&&i.url)||"";if(u.indexOf(p)===0){var r=u.slice(p.length);if(/^api\\/(assets\\/manifest|save)(\\?|$)/.test(r))return o.call(this,l+r,n);var sh=(n&&n.headers)||(i&&i.headers);if(sh){var h=new Headers(sh);if(h.has("cache-control")||h.has("pragma")){h.delete("cache-control");h.delete("pragma");return o.call(this,u,Object.assign({},n||{},{headers:h,cache:(n&&n.cache)||"no-store"}));}}}}catch(e){}return o.call(this,i,n);};})();`
    : "";
  return (
    `<base href="/games/${encodeURIComponent(game.id)}/">` +
    `<script>window.AC_PORTAL_GAME=${safeCfg};${vpsBase}</script>` +
    `<script src="/api/airconsole-1.12.0.js"></script>`
  );
}

async function handlePortalGameRequest(request, env, url, game, subPath) {
  const cleanSub = String(subPath || "").replace(/^\/+/, "");
  let decodedSub = cleanSub;
  try {
    decodedSub = decodeURIComponent(cleanSub);
  } catch {
    return withSecurityHeaders(new Response("Bad Request", { status: 400 }), url);
  }
  if (decodedSub.includes("..") || decodedSub.includes("\\")) {
    return withSecurityHeaders(new Response("Forbidden", { status: 403 }), url);
  }

  // 1. Generic AirConsole Controller Template injected with game config
  if (cleanSub === "controller.html") {
    const tpl = ["gamepad", "racing", "trackpad", "fps", "billiards"].includes(game.controllerTemplate)
      ? game.controllerTemplate
      : "gamepad";
    const tplRes = await fetchStaticAsset(env, `/bridges/controllers/${tpl}.html`);
    if (!tplRes.ok) {
      return withSecurityHeaders(new Response("Controller template missing", { status: 500 }), url);
    }
    const rewritten = new HTMLRewriter()
      .on("head", {
        element(el) {
          el.prepend(`<script>window.AC_PORTAL_GAME=${safeInlineJson(game)};</script>`, { html: true });
        },
      })
      .transform(tplRes);
    return withSecurityHeaders(rewritten, url, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
    });
  }

  // 2. Proxied Portal Screen HTML + HTMLRewriter injection (AirConsole SDK + Universal Bridge)
  const upstreamPrefix = getPortalUpstreamPrefix(game, PORTAL_ORIGIN);
  if (cleanSub === "screen.html" || cleanSub === "") {
    if (!upstreamPrefix) {
      return withSecurityHeaders(new Response("Portal Game Upstream Misconfigured", { status: 502 }), url);
    }
    const upstreamUrl = `${upstreamPrefix}/`;
    const upstreamRes = await fetchPortalUpstream(env, game, upstreamUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        "User-Agent": request.headers.get("User-Agent") || "Mozilla/5.0 AirConsoleProxy",
      },
      cf: { cacheTtl: 60, cacheEverything: false },
    });
    if (!upstreamRes.ok) {
      return withSecurityHeaders(
        new Response(`Upstream portal game unavailable (${upstreamRes.status})`, { status: 502 }),
        url
      );
    }
    const headHtml = buildPortalHeadInject(game);
    const rewritten = new HTMLRewriter()
      .on("head", {
        element(el) {
          el.prepend(headHtml, { html: true });
        },
      })
      .on("body", {
        element(el) {
          el.append('<script src="/bridges/airconsole-portal-bridge.js"></script>', { html: true });
        },
      })
      .transform(upstreamRes);
    return withSecurityHeaders(rewritten, url, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "Content-Encoding": null,
      "Content-Length": null,
      "Content-Security-Policy": null,
      "X-Frame-Options": null,
    });
  }

  // 3. Portal wrapper internal API stubs (avoid 404/405 console noise inside AirConsole iframe)
  if (cleanSub === "api/assets/manifest") {
    return jsonResponse({ revision: 0, overrideCount: 0, overrides: {} }, url, 200, {
      "Cache-Control": "public, max-age=60",
    });
  }
  if (cleanSub === "api/save") {
    return jsonResponse({ ok: true, data: null }, url, 200);
  }

  // 4. Transparent Edge Proxy for all remaining relative assets (CSS, JS, WASM, SWF, locales, images)
  if (!upstreamPrefix) {
    return withSecurityHeaders(new Response("Portal Game Upstream Misconfigured", { status: 502 }), url);
  }
  const upstreamAssetUrl = `${upstreamPrefix}/${cleanSub}${url.search}`;
  const upstreamRes = await fetchPortalUpstream(env, game, upstreamAssetUrl, {
    method: request.method === "HEAD" ? "HEAD" : "GET",
    headers: {
      Accept: request.headers.get("Accept") || "*/*",
    },
    cf: { cacheTtl: 3600, cacheEverything: true },
  });
  if (!upstreamRes.ok) {
    return withSecurityHeaders(
      new Response("Portal Asset Not Found", { status: upstreamRes.status }),
      url
    );
  }
  const ct = upstreamRes.headers.get("Content-Type") || getGameAssetHeaders(cleanSub)["Content-Type"] || "application/octet-stream";
  return withSecurityHeaders(upstreamRes, url, {
    "Content-Type": ct,
    "Cache-Control": "public, max-age=3600",
    "Content-Encoding": null,
    "Content-Length": null,
    "Content-Security-Policy": null,
    "X-Frame-Options": null,
  });
}

const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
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
    return pickFromPreferred(["evowars", "8-ball-pool-billiards-multiplayer", "demo-arena"], 5);
  }
  if (presetId === "random_4") {
    const pool = eligible.map((g) => g.id);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, Math.min(4, pool.length));
  }
  return pickFromPreferred(["evowars", "8-ball-pool-billiards-multiplayer", "demo-arena"], 3);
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

function isMobileUserAgent(ua) {
  return /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    ua || ""
  );
}

function withSecurityHeaders(response, url, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  // MUST NOT be "no-referrer" because airconsole-1.12.0.js inspects document.referrer!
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
  return games;
}

const ADMIN_COOKIE_NAME = "ac_admin_session";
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
  return /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(String(id || ""));
}

function safeUploadedPath(raw) {
  const path = String(raw || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!path || path.length > 240 || path.split("/").some((part) => !part || part === "." || part === "..")) return "";
  if (path.split("/").some((part) => part.startsWith("."))) return "";
  return path;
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
    return jsonResponse({ configured: String(env.ADMIN_PASSWORD || "").length >= 8, authenticated: await hasAdminSession(request, env) }, url);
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
    const headers = new Headers({ "Set-Cookie": `${ADMIN_COOKIE_NAME}=${expiry}.${signature}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ADMIN_SESSION_SECONDS}` });
    return jsonResponse({ ok: true }, url, 200, Object.fromEntries(headers.entries()));
  }

  if (method === "POST" && pathname === "/api/admin/logout") {
    return jsonResponse({ ok: true }, url, 200, { "Set-Cookie": `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
  }

  if (!(await hasAdminSession(request, env))) return jsonResponse({ error: "Cần đăng nhập admin." }, url, 401);
  if (!isSameOriginMutation(request, url) && method !== "GET") return jsonResponse({ error: "Origin not allowed" }, url, 403);

  if (method === "GET" && pathname === "/api/admin/games") {
    return jsonResponse({ games: await getAdminStore(env).listAdminGames() }, url);
  }

  if (method === "POST" && pathname === "/api/admin/games") {
    if (!env.GAME_ASSETS) return jsonResponse({ error: "R2 binding GAME_ASSETS chưa được cấu hình." }, url, 503);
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
    if (!uploadedGameIdIsValid(id) || !name || !ADMIN_CATEGORIES.has(category) || !["offline", "same_room", "online"].includes(playMode)) {
      return jsonResponse({ error: "Thông tin game không hợp lệ." }, url, 400);
    }

    const pathsRaw = String(form.get("paths") || "[]");
    let paths;
    try { paths = JSON.parse(pathsRaw); } catch { paths = null; }
    const files = form.getAll("files").filter((file) => file && typeof file.stream === "function");
    if (!Array.isArray(paths) || paths.length !== files.length || files.length < 3 || files.length > 300) {
      return jsonResponse({ error: "Chọn thư mục game có tối đa 300 file." }, url, 400);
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

    const requiresRoom = maxPlayers >= 2;
    if (requiresRoom && (!byPath.has("screen.html") || !byPath.has("controller.html"))) {
      return jsonResponse({ error: "Game từ 2 người trở lên cần có screen.html và controller.html ở cấp gốc." }, url, 400);
    }
    if (!requiresRoom && !byPath.has("player.html")) {
      return jsonResponse({ error: "Game một người cần có player.html ở cấp gốc để chơi trực tiếp." }, url, 400);
    }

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
      tags: [categoryTag, requiresRoom ? (playMode === "online" ? "online" : "local") : "single-player", `${minPlayers}-${maxPlayers}P`],
      category, playMode, source: "uploaded", engine: String(sourceManifest.engine || "html5"),
      requiresRoom,
      inputModes: [...new Set(form.getAll("inputModes").map((mode) => String(mode)).filter((mode) => ["keyboard", "mouse", "touch", "controller"].includes(mode)))],
      hasTranslation: byPath.has("translation.json"),
      playerUrl: requiresRoom ? null : `/games/${encodeURIComponent(id)}/player.html`,
      screenUrl: requiresRoom ? `/games/${encodeURIComponent(id)}/screen.html` : null,
      controllerUrl: requiresRoom ? `/games/${encodeURIComponent(id)}/controller.html` : null,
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
    const id = decodeURIComponent(match[1]);
    if (method === "PATCH" && match[2] === "status") {
      let body;
      try { body = await request.json(); } catch { body = {}; }
      const enabled = Boolean(body?.enabled);
      const result = await getAdminStore(env).setAdminGameEnabled(id, enabled);
      return result ? jsonResponse({ ok: true, enabled }, url) : jsonResponse({ error: "Không tìm thấy game." }, url, 404);
    }
    if (method === "DELETE" && !match[2]) {
      const result = await getAdminStore(env).deleteAdminGame(id);
      if (!result) return jsonResponse({ error: "Không tìm thấy game." }, url, 404);
      if (env.GAME_ASSETS) await deleteUploadedGameAssets(env.GAME_ASSETS, id);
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

async function loadGameTranslations(env, gameId, language) {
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
    if (game?.enabled && env.GAME_ASSETS) {
      const object = await env.GAME_ASSETS.get(`games/${cleanId}/translation.json`);
      if (object) return extractLanguageTranslations(await object.json(), lang);
    }
  } catch {
    // An uploaded game without translations can still run normally.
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
      relationship: isRequested ? "requested" : "airconsole",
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

  async listAdminGames() {
    return this.sql.exec(
      "SELECT metadata, enabled, created_at, updated_at FROM admin_games ORDER BY updated_at DESC"
    ).toArray().map((row) => ({
      ...JSON.parse(row.metadata),
      enabled: Boolean(row.enabled),
      createdAt: Number(row.created_at) || 0,
      updatedAt: Number(row.updated_at) || 0,
    }));
  }

  async getAdminGame(id) {
    const rows = this.sql.exec("SELECT metadata, enabled, created_at, updated_at FROM admin_games WHERE id = ?", id).toArray();
    if (!rows.length) return null;
    const row = rows[0];
    return {
      ...JSON.parse(row.metadata),
      enabled: Boolean(row.enabled),
      createdAt: Number(row.created_at) || 0,
      updatedAt: Number(row.updated_at) || 0,
    };
  }

  async saveAdminGame(game) {
    const now = Date.now();
    this.sql.exec(
      `INSERT INTO admin_games (id, metadata, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         metadata = excluded.metadata,
         enabled = excluded.enabled,
         updated_at = excluded.updated_at`,
      game.id,
      JSON.stringify(game),
      game.enabled ? 1 : 0,
      Number(game.createdAt) || now,
      now
    );
    return { ok: true };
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
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );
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
      if (!att || att.disconnected) continue;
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
      if (!att || att.disconnected) continue;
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
      if (att && !att.disconnected && att.role === "screen" && att.deviceId === 0) {
        return true;
      }
    }
    return false;
  }

  _getOrderedControllerIds(room) {
    const active = new Set();
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (att && !att.disconnected && att.role === "controller" && att.deviceId >= 1) {
        active.add(att.deviceId);
      }
    }
    const ids = [];
    for (let i = 1; i < room.devices.length; i++) {
      if (room.devices[i] && active.has(i)) ids.push(i);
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
      if (att && !att.disconnected && att.deviceId === deviceId) {
        return true;
      }
    }
    return false;
  }

  _getActiveControllerCount() {
    let count = 0;
    for (const sock of this.ctx.getWebSockets()) {
      const att = sock.deserializeAttachment();
      if (
        att &&
        !att.disconnected &&
        att.role === "controller" &&
        typeof att.deviceId === "number" &&
        att.deviceId >= 1
      ) {
        count++;
      }
    }
    return count;
  }

  _computeMasterControllerId(room) {
    if (!room || !Array.isArray(room.devices)) return undefined;
    let firstCtrl = undefined;
    for (let i = 1; i < room.devices.length; i++) {
      const dev = room.devices[i];
      if (!dev || !this._hasActiveDevice(i)) continue;
      if (dev.premium) return i;
      if (firstCtrl === undefined) firstCtrl = i;
    }
    return firstCtrl;
  }

  _checkMessageRateLimit(socketId) {
    const maxPerSec = Math.max(
      1,
      parseInt(this.env.MSG_RATE_LIMIT_PER_SEC || "30", 10) || 30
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
    return Boolean(room && this._hasActiveScreen());
  }

  async fetch(request) {
    if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket Upgrade", { status: 426 });
    }

    const url = new URL(request.url);
    const rawCode = String(url.searchParams.get("room") || "").replace(/\D+/g, "");
    const role = url.searchParams.get("role") === "screen" ? "screen" : "controller";
    const clientIp = request.headers.get("X-Client-IP") || "127.0.0.1";

    if (!/^\d{6}$/.test(rawCode)) {
      return new Response("Invalid room code", { status: 400 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const socketId = crypto.randomUUID();

    this.ctx.acceptWebSocket(server, [role, socketId]);
    server.serializeAttachment({
      role,
      deviceId: null,
      rawCode,
      clientIp,
      socketId,
      disconnected: false,
    });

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

    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    const att = ws.deserializeAttachment();
    if (!att || att.disconnected) return;

    switch (msg.type) {
      case "ping_sync": {
        this._sendJson(ws, {
          type: "pong_sync",
          t0: msg.t0,
          serverTime: Date.now(),
        });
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

        const games = await loadGamesManifest(this.env);
        const rawCode = att.rawCode;
        const code = formatRoomCode(rawCode);

        // Room-first flow: every newly created room always starts in the Waiting Room
        // (currentGame = null). Players must join the room before selecting a game.
        const uid = msg.uid || generateHexId("screen");
        const screenDevice = {
          uid,
          location: null,
          url: null,
          client: { app: "cf-worker-web", version: 1 },
          language: normalizeLanguage(msg.language),
          auth: true,
          environment: { id: "cloudflare-edge", partner: "self-hosted" },
        };

        // Close any stale previous screen socket in this DO
        for (const sock of this.ctx.getWebSockets()) {
          if (sock === ws) continue;
          const other = sock.deserializeAttachment();
          if (other && other.role === "screen" && other.deviceId === 0) {
            sock.serializeAttachment({ ...other, disconnected: true });
            try {
              sock.close(1000, "Replaced by new screen");
            } catch {}
          }
        }

        const screenLang = normalizeLanguage(msg.language);
        const room = {
          rawCode,
          code,
          createdAt: Date.now(),
          currentGame: null,
          lastGame: null,
          currentHash: "",
          paused: false,
          nextDeviceId: 1,
          devices: [screenDevice],
          screenIp: att.clientIp,
          party: createDefaultPartyState(screenLang, msg.venue || ""),
        };

        ws.serializeAttachment({ ...att, deviceId: 0 });
        await this._saveRoom(room);

        // Keep IP -> Room lookup fresh
        try {
          await this._platformStore().registerRoom(
            att.clientIp,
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

      case "join_room": {
        const room = await this._loadRoom();
        if (!room || !this._hasActiveScreen()) {
          this._sendJson(ws, {
            type: "error",
            code: "ROOM_NOT_FOUND",
            message: `Room "${msg.code || att.rawCode}" was not found. Make sure a Screen is open.`,
          });
          return;
        }

        const maxControllers = Math.max(
          1,
          parseInt(this.env.MAX_CONTROLLERS || "16", 10) || 16
        );
        if (this._getActiveControllerCount() >= maxControllers) {
          this._sendJson(ws, {
            type: "error",
            code: "ROOM_FULL",
            message: `Room is full (max ${maxControllers} controllers).`,
          });
          return;
        }

        let deviceId = null;
        if (
          typeof msg.preferredDeviceId === "number" &&
          msg.preferredDeviceId >= 1 &&
          !this._hasActiveDevice(msg.preferredDeviceId)
        ) {
          deviceId = msg.preferredDeviceId;
          if (deviceId >= room.nextDeviceId) room.nextDeviceId = deviceId + 1;
        } else {
          deviceId = room.nextDeviceId++;
        }

        const uid = msg.uid || generateHexId("ctrl");
        const nickname =
          String(msg.nickname || "")
            .trim()
            .slice(0, 24) || `Player ${deviceId}`;
        const initAvatar = sanitizePlayerAvatar(msg.avatar);
        const ctrlDevice = {
          uid,
          nickname,
          avatar: initAvatar || null,
          auth: true,
          picture: 1,
          premium: false,
          client: { app: "cf-worker-web", version: 1 },
          language: normalizeLanguage(msg.language),
          location: null,
        };

        while (room.devices.length <= deviceId) {
          room.devices.push(null);
        }
        room.devices[deviceId] = ctrlDevice;

        ws.serializeAttachment({ ...att, deviceId });
        await this._saveRoom(room);

        const games = await loadGamesManifest(this.env);
        this._sendJson(ws, {
          type: "room_joined",
          code: room.code,
          rawCode: room.rawCode,
          device_id: deviceId,
          gameId: room.currentGame,
          hash: room.currentHash,
          games,
          serverTime: Date.now(),
          devices: serializeDevicesArray(room),
          party: serializePartyState(ensurePartyState(room)),
        });

        this._broadcast(
          {
            type: "peer_joined",
            device_id: deviceId,
            device_data: cloneDeviceForWire(ctrlDevice),
          },
          deviceId
        );
        break;
      }

      case "select_game":
      case "load_game": {
        const room = await this._loadRoom();
        if (!room || att.deviceId === null) return;
        const games = await loadGamesManifest(this.env);
        const selectedGame = msg.gameId
          ? games.find((g) => g.id === msg.gameId) || null
          : null;
        const nextGame = selectedGame ? selectedGame.id : null;
        const nextHash = typeof msg.hash === "string" ? msg.hash : "";

        // Enforce room-first flow: games can only be launched once at least 1 player
        // has joined the room, and only by the Screen or Master Controller.
        if (nextGame !== null) {
          const activeControllers = this._getActiveControllerCount();
          if (activeControllers < 1) {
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
          if (activeControllers < minPlayers) {
            this._sendJson(ws, {
              type: "error",
              code: "NOT_ENOUGH_PLAYERS",
              required: minPlayers,
              current: activeControllers,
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
              ? `/games/${encodeURIComponent(nextGame)}/`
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
          { type: "sdk_post", payload: { action: msg.type } },
          att.deviceId
        );
        break;
      }

      case "sdk_ready": {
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
              dev.language
            )
          : undefined;

        this._sendJson(ws, {
          type: "sdk_ready_ack",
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
            type: "sdk_update",
            device_id: deviceId,
            device_data: cloneDeviceForWire(dev),
          },
          deviceId
        );
        break;
      }

      case "sdk_message": {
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
              type: "sdk_message",
              from: deviceId,
              to: undefined,
              data: msg.data,
            },
            deviceId
          );
        } else {
          this._sendToDevice(Number(to), {
            type: "sdk_message",
            from: deviceId,
            to: Number(to),
            data: msg.data,
          });
        }
        break;
      }

      case "sdk_set": {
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
              type: "sdk_update",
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
                type: "sdk_update",
                device_id: 0,
                device_data: cloneDeviceForWire(dev, { _is_players_update: 1 }),
              },
              0
            );
          }
        } else if (key === "home") {
          const games = await loadGamesManifest(this.env);
          const { gameId, hash } = parseNavigateTarget(value, games);
          if (gameId !== null) {
            const activeControllers = this._getActiveControllerCount();
            if (activeControllers < 1) {
              this._sendJson(ws, {
                type: "error",
                code: "NO_PLAYERS_IN_ROOM",
                message:
                  "At least 1 player must join the room before selecting a game.",
              });
              return;
            }
            const targetGame = games.find((g) => g.id === gameId);
            const minPlayers = Math.max(1, Number(targetGame?.minPlayers) || 1);
            if (activeControllers < minPlayers) {
              this._sendJson(ws, {
                type: "error",
                code: "NOT_ENOUGH_PLAYERS",
                required: minPlayers,
                current: activeControllers,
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
                ? `/games/${encodeURIComponent(gameId)}/`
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
            type: "sdk_post",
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
            type: "sdk_post",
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
            type: "sdk_post",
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
            type: "sdk_post",
            payload: { action: "highscores", highscores: list },
          });
        } else if (key === "ad") {
          this._broadcast({
            type: "sdk_post",
            payload: { action: "ad", complete: true },
          });
        } else if (key === "premium") {
          dev.premium = true;
          await this._saveRoom(room);
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "premium", device_id: deviceId },
          });
          this._broadcast(
            {
              type: "sdk_update",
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
            type: "sdk_post",
            payload: { action: "email", email: `${slug}@airconsole.local` },
          });
        } else if (key === "photonengineauth") {
          this._sendJson(ws, {
            type: "sdk_post",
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
          ? await loadGameTranslations(this.env, room.currentGame, nextLang)
          : {};

        this._sendJson(ws, {
          type: "language_changed",
          language: nextLang,
          translations,
        });

        this._broadcast(
          {
            type: "sdk_update",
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
            type: "sdk_post",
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
              type: "sdk_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, { _is_profile_update: 1 }),
            },
            deviceId
          );
        }
        break;
      }

      case "sdk_event": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || !room.devices[deviceId]) return;
        const dev = room.devices[deviceId];
        if (msg.eventType === "requestUserMediaPermission") {
          this._sendJson(ws, {
            type: "sdk_post",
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
              type: "sdk_update",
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
        const games = await loadGamesManifest(this.env);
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
        const ctrlCount = this._getActiveControllerCount();
        if (ctrlCount < 1) return;
        const games = await loadGamesManifest(this.env);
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
            room.devices[i].url = `/games/${encodeURIComponent(firstGame)}/`;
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
              room.devices[i].url = `/games/${encodeURIComponent(nextGame)}/`;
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
        const ctrlCount = this._getActiveControllerCount();
        if (ctrlCount < 1) return;
        const games = (await loadGamesManifest(this.env)).filter((g) => (Number(g.minPlayers) || 1) <= ctrlCount);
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
              room.devices[i].url = `/games/${encodeURIComponent(winnerGame)}/`;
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

  async _handleDisconnect(ws, code, reason) {
    const att = ws.deserializeAttachment();
    if (!att || att.disconnected) return;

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

    if (att.role === "screen" && att.deviceId === 0) {
      this._broadcast({ type: "screen_disconnected" }, 0, ws);
      try {
        await this._platformStore().deleteRoom(room.screenIp, room.rawCode);
      } catch {}
      await this._saveRoom(null);
    } else if (att.deviceId >= 1) {
      room.devices[att.deviceId] = null;
      const remainingControllers = this._getActiveControllerCount();
      const becameEmpty = remainingControllers === 0 && room.currentGame !== null;

      await this._saveRoom(room);
      this._broadcast(
        { type: "sdk_update", device_id: att.deviceId, device_data: null },
        att.deviceId,
        ws
      );
      this._broadcast(
        { type: "peer_left", device_id: att.deviceId },
        att.deviceId,
        ws
      );

      // If the last player left an active game, return the Screen to the Room Waiting screen
      // so no game runs unattended outside an occupied room.
      if (becameEmpty) {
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
        await this._saveRoom(room);
        try {
          await this._platformStore().updateRoomGame(
            room.screenIp,
            room.rawCode,
            null
          );
        } catch {}
        const partyEmpty = ensurePartyState(room);
        partyEmpty.gauntlet.active = false;
        partyEmpty.gauntlet.phase = "idle";
        partyEmpty.gauntlet.wheelOpen = false;
        partyEmpty.gameVote = createDefaultGameVoteState();
        await this._saveRoom(room);
        this._broadcast(
          { type: "load_game", gameId: null, hash: "", reason: "room_empty", party: serializePartyState(partyEmpty) },
          att.deviceId,
          ws
        );
      }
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

    // Single-player games launch directly without creating a room.
    const soloMatch = pathname.match(/^\/play\/([a-z0-9-]+)\/?$/i);
    if (soloMatch && (method === "GET" || method === "HEAD")) {
      const gameId = decodeURIComponent(soloMatch[1]);
      const games = await loadGamesManifest(env);
      const game = games.find((item) => item.id === gameId && item.enabled !== false);
      if (!game) return withSecurityHeaders(new Response("Game Not Found", { status: 404 }), url);
      const requiresRoom = game.requiresRoom === true || Number(game.maxPlayers) >= 2;
      const entry = game.playerUrl || (game.source === "uploaded" && !requiresRoom ? `/games/${encodeURIComponent(game.id)}/player.html` : null);
      if (requiresRoom || !entry) return withSecurityHeaders(new Response("This game requires a room", { status: 409 }), url);
      return withSecurityHeaders(Response.redirect(new URL(entry, url.origin).toString(), 302), url);
    }

    // Portal SDK optional player-profile stub (prevents 404 noise from CrazyGames/VPS wrappers)
    if (pathname === "/api/player") {
      return jsonResponse({ ok: true, player: null }, url, 200);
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

    // 5. Unmodified AirConsole SDK route (/api/airconsole-*.js)
    if (/^\/api\/airconsole-[^/]+\.js$/.test(pathname) && (method === "GET" || method === "HEAD")) {
      const res = await fetchStaticAsset(env, "/api/airconsole-1.12.0.js");
      if (!res.ok) {
        return withSecurityHeaders(
          new Response("SDK Not Found", { status: 404 }),
          url
        );
      }
      return withSecurityHeaders(res, url, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=86400",
      });
    }

    // 6. WebSocket Room Hub Upgrade -> GameRoomDO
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
      if (pathname === "/" && env.AUTO_ROLE_REDIRECT === "true") {
        const ua = request.headers.get("User-Agent") || "";
        const target = isMobileUserAgent(ua) ? "/controller" : "/screen";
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
      const translations = await loadGameTranslations(env, gameId, language);
      return jsonResponse(translations, url, 200, {
        "Cache-Control": "public, max-age=60",
      });
    }

    // 9a-bis. Strictly Allowlisted Portal Cover Images Proxy (/portal-assets/*)
    if (pathname.startsWith("/portal-assets/") && (method === "GET" || method === "HEAD")) {
      const coverKey = pathname.slice("/portal-assets/".length).replace(/^\/+/, "");
      let decodedCoverKey = coverKey;
      try {
        decodedCoverKey = decodeURIComponent(coverKey);
      } catch {
        return withSecurityHeaders(new Response("Bad Request", { status: 400 }), url);
      }
      const coverEntry =
        PORTAL_ALLOWED_COVERS.get(coverKey) || PORTAL_ALLOWED_COVERS.get(decodedCoverKey);
      if (!coverEntry) {
        return withSecurityHeaders(new Response("Cover Not Found", { status: 404 }), url);
      }
      const coverRes = await fetchPortalUpstream(env, coverEntry.game, coverEntry.url, {
        method: method === "HEAD" ? "HEAD" : "GET",
        cf: { cacheTtl: 86400, cacheEverything: true },
      });
      if (!coverRes.ok) {
        return withSecurityHeaders(new Response("Cover Unavailable", { status: coverRes.status }), url);
      }
      return withSecurityHeaders(coverRes, url, {
        "Content-Type": coverRes.headers.get("Content-Type") || "image/jpeg",
        "Cache-Control": "public, max-age=86400",
        "Content-Encoding": null,
        "Content-Length": null,
      });
    }

    // 9b. Games Static Assets & Zero-Copy Portal Proxy (/games/<id>/*)
    if (pathname.startsWith("/games/")) {
      // Prevent opening game HTML pages directly outside a room host iframe
      if (
        (method === "GET" || method === "HEAD") &&
        request.headers.get("Sec-Fetch-Dest") === "document"
      ) {
        if (/^\/games\/[^/]+\/player\.html$/i.test(pathname)) {
          const gameId = decodeURIComponent(pathname.split("/")[2]);
          const games = await loadGamesManifest(env);
          const game = games.find((item) => item.id === gameId && item.enabled !== false);
          if (game && Number(game.maxPlayers) < 2 && game.source === "uploaded") {
            // Solo player pages are intentionally opened as documents.
          } else if (!game || Number(game.maxPlayers) >= 2) {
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

      const portalGame = PORTAL_GAMES_BY_ID.get(gameId);
      if (portalGame) {
        return handlePortalGameRequest(request, env, url, portalGame, subPath);
      }

      const uploadedGame = await getAdminStore(env).getAdminGame(gameId);
      if (uploadedGame?.enabled && env.GAME_ASSETS) {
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
