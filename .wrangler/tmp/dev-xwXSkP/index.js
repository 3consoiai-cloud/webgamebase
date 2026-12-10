var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
import { DurableObject } from "cloudflare:workers";

// src/portal-games.json
var portal_games_default = {
  portalOrigin: "https://3consoi-evowars.tokujeremi.workers.dev",
  games: [
    {
      id: "evowars",
      portalOrigin: "https://3consoi-evowars.tokujeremi.workers.dev",
      serviceBinding: "EVOWARS_SERVICE",
      portalSlug: "",
      portalCover: "assets/images/logo-sheet0.png",
      name: "EvoWars.io",
      name_i18n: {
        en: "EvoWars.io",
        vi: "EvoWars.io \u2014 \u0110\u1EA5u Tr\u01B0\u1EDDng Ti\u1EBFn H\xF3a"
      },
      description: "Top-down IO sword-fighting arena! Collect orbs and defeat rivals to evolve your weapon and become a legend.",
      description_i18n: {
        en: "Top-down IO sword-fighting arena! Collect orbs and defeat rivals to evolve your weapon and become a legend.",
        vi: "\u0110\u1EA5u tr\u01B0\u1EDDng ch\u1EB7t ch\xE9m IO c\u1EF1c \u0111\u1EC9nh! Thu th\u1EADp ng\u1ECDc, h\u1EA1 g\u1EE5c \u0111\u1ED1i th\u1EE7 \u0111\u1EC3 ti\u1EBFn h\xF3a v\u0169 kh\xED v\xE0 tr\u1EDF th\xE0nh huy\u1EC1n tho\u1EA1i!"
      },
      author: "3ConSoi EvoWars",
      minPlayers: 1,
      maxPlayers: 1,
      orientation: "landscape",
      accent: "#f59e0b",
      tags: [
        "Action",
        "Party",
        "IO",
        "1P"
      ],
      engine: "html5-canvas",
      useVpsAssetBase: false,
      controllerTemplate: "trackpad",
      hideSelectors: [
        "#evowars-lang-switcher",
        "#tr-main-container",
        "#tr-lightbox",
        "#adContainer"
      ],
      controllerLayout: {
        pointerMode: true,
        arenaStick: true
      },
      sensorConfig: {
        shakeAction: "slash",
        shakeLabel: "SHAKE SLASH",
        shakeLabelVi: "L\u1EAEC CH\xC9M"
      },
      splitBrain: {
        enabled: true,
        roles: [
          {
            id: "aim",
            label: "MOVE & AIM",
            labelVi: "DI CHUY\u1EC2N",
            pointerOnly: "move"
          },
          {
            id: "trigger",
            label: "SLASH & SPRINT",
            labelVi: "CH\xC9M & T\u0102NG T\u1ED0C",
            pointerOnly: "click"
          }
        ]
      },
      keyMap: []
    },
    {
      id: "8-ball-pool-billiards-multiplayer",
      portalOrigin: "https://3consoi-8ballpool.tokujeremi.workers.dev",
      serviceBinding: "BALLPOOL_SERVICE",
      portalSlug: "",
      portalCover: "assets/lobby-bg.jpg",
      name: "8 Ball Pool Billiards Multiplayer",
      name_i18n: {
        en: "8 Ball Pool Billiards Multiplayer",
        vi: "Bi-a 8 B\xF3ng Multiplayer"
      },
      description: "Full 8-Ball Pool with realistic 2D/3D spin physics, 1v1 Phone-vs-Phone multiplayer, 4-tier AI Bots, Call Shot, and 7ft/9ft tables on AirConsole 1.12.0.",
      description_i18n: {
        en: "Full 8-Ball Pool with realistic 2D/3D spin physics, 1v1 Phone-vs-Phone multiplayer, 4-tier AI Bots, Call Shot, and 7ft/9ft tables on AirConsole 1.12.0.",
        vi: "Bi-a 8 b\xF3ng v\u1EADt l\xFD 3D xo\xE1y b\xF3ng ch\xE2n th\u1EF1c, \u0111\u1EA5u 1v1 b\u1EB1ng 2 \u0111i\u1EC7n tho\u1EA1i, \u0111\u1EA5u Bot 4 c\u1EA5p \u0111\u1ED9, Call Shot v\xE0 b\xE0n 7ft/9ft tr\xEAn AirConsole 1.12.0."
      },
      author: "3ConSoi 8 Ball Pool",
      minPlayers: 1,
      maxPlayers: 2,
      orientation: "landscape",
      accent: "#22c55e",
      tags: [
        "Sports",
        "Billiards",
        "1-2P",
        "Portal"
      ],
      engine: "html5-canvas",
      useVpsAssetBase: false,
      controllerTemplate: "billiards",
      hideSelectors: [
        ".lang-wrapper",
        "#btn-lang",
        "#lang-dropdown"
      ],
      controllerLayout: {
        pointerMode: true
      },
      keyMap: []
    }
  ]
};

// src/index.js
function normalizePortalOrigin(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(s) ? s : "";
}
__name(normalizePortalOrigin, "normalizePortalOrigin");
function getPortalGameOrigin(game, defaultOrigin = "") {
  return normalizePortalOrigin(game && game.portalOrigin || defaultOrigin);
}
__name(getPortalGameOrigin, "getPortalGameOrigin");
function getPortalUpstreamPrefix(game, defaultOrigin = "") {
  const origin = getPortalGameOrigin(game, defaultOrigin);
  if (!origin) return "";
  const rawSlug = String(game && game.portalSlug || "").trim().replace(/^\/+|\/+$/g, "");
  if (!rawSlug) return origin;
  const encodedSlug = rawSlug.split("/").filter(Boolean).map((seg) => encodeURIComponent(seg)).join("/");
  return encodedSlug ? `${origin}/${encodedSlug}` : origin;
}
__name(getPortalUpstreamPrefix, "getPortalUpstreamPrefix");
var PORTAL_ORIGIN = normalizePortalOrigin(portal_games_default?.portalOrigin);
var PORTAL_GAMES_BY_ID = /* @__PURE__ */ new Map();
var PORTAL_ALLOWED_COVERS = /* @__PURE__ */ new Map();
for (const pg of Array.isArray(portal_games_default?.games) ? portal_games_default.games : []) {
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
        headers: init.headers
      };
      const svcRes = await svc.fetch(new Request(upstreamUrl, svcInit));
      if (svcRes.status !== 503) {
        return svcRes;
      }
      try {
        await svcRes.body?.cancel();
      } catch {
      }
    } catch {
    }
  }
  return fetch(upstreamUrl, init);
}
__name(fetchPortalUpstream, "fetchPortalUpstream");
function safeInlineJson(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
__name(safeInlineJson, "safeInlineJson");
function buildPortalHeadInject(game) {
  const safeCfg = safeInlineJson(game);
  const upstreamPrefix = getPortalUpstreamPrefix(game, PORTAL_ORIGIN);
  const vpsBase = game.useVpsAssetBase && upstreamPrefix ? `window.__VPS_ASSET_BASE__=${safeInlineJson(`${upstreamPrefix}/`)};(function(){var o=window.fetch;if(typeof o!=="function")return;var p=window.__VPS_ASSET_BASE__,l="/games/"+encodeURIComponent(window.AC_PORTAL_GAME.id)+"/";window.fetch=function(i,n){try{var u=typeof i==="string"?i:(i&&i.url)||"";if(u.indexOf(p)===0){var r=u.slice(p.length);if(/^api\\/(assets\\/manifest|save)(\\?|$)/.test(r))return o.call(this,l+r,n);var sh=(n&&n.headers)||(i&&i.headers);if(sh){var h=new Headers(sh);if(h.has("cache-control")||h.has("pragma")){h.delete("cache-control");h.delete("pragma");return o.call(this,u,Object.assign({},n||{},{headers:h,cache:(n&&n.cache)||"no-store"}));}}}}catch(e){}return o.call(this,i,n);};})();` : "";
  return `<base href="/games/${encodeURIComponent(game.id)}/"><script>window.AC_PORTAL_GAME=${safeCfg};${vpsBase}<\/script><script src="/api/airconsole-1.12.0.js"><\/script>`;
}
__name(buildPortalHeadInject, "buildPortalHeadInject");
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
  if (cleanSub === "controller.html") {
    const tpl = ["gamepad", "racing", "trackpad", "fps", "billiards"].includes(game.controllerTemplate) ? game.controllerTemplate : "gamepad";
    const tplRes = await fetchStaticAsset(env, `/bridges/controllers/${tpl}.html`);
    if (!tplRes.ok) {
      return withSecurityHeaders(new Response("Controller template missing", { status: 500 }), url);
    }
    const rewritten = new HTMLRewriter().on("head", {
      element(el) {
        el.prepend(`<script>window.AC_PORTAL_GAME=${safeInlineJson(game)};<\/script>`, { html: true });
      }
    }).transform(tplRes);
    return withSecurityHeaders(rewritten, url, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache"
    });
  }
  const upstreamPrefix = getPortalUpstreamPrefix(game, PORTAL_ORIGIN);
  if (cleanSub === "screen.html" || cleanSub === "") {
    if (!upstreamPrefix) {
      return withSecurityHeaders(new Response("Portal Game Upstream Misconfigured", { status: 502 }), url);
    }
    const upstreamUrl = `${upstreamPrefix}/`;
    const upstreamRes2 = await fetchPortalUpstream(env, game, upstreamUrl, {
      headers: {
        Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
        "User-Agent": request.headers.get("User-Agent") || "Mozilla/5.0 AirConsoleProxy"
      },
      cf: { cacheTtl: 60, cacheEverything: false }
    });
    if (!upstreamRes2.ok) {
      return withSecurityHeaders(
        new Response(`Upstream portal game unavailable (${upstreamRes2.status})`, { status: 502 }),
        url
      );
    }
    const headHtml = buildPortalHeadInject(game);
    const rewritten = new HTMLRewriter().on("head", {
      element(el) {
        el.prepend(headHtml, { html: true });
      }
    }).on("body", {
      element(el) {
        el.append('<script src="/bridges/airconsole-portal-bridge.js"><\/script>', { html: true });
      }
    }).transform(upstreamRes2);
    return withSecurityHeaders(rewritten, url, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "Content-Encoding": null,
      "Content-Length": null,
      "Content-Security-Policy": null,
      "X-Frame-Options": null
    });
  }
  if (cleanSub === "api/assets/manifest") {
    return jsonResponse({ revision: 0, overrideCount: 0, overrides: {} }, url, 200, {
      "Cache-Control": "public, max-age=60"
    });
  }
  if (cleanSub === "api/save") {
    return jsonResponse({ ok: true, data: null }, url, 200);
  }
  if (!upstreamPrefix) {
    return withSecurityHeaders(new Response("Portal Game Upstream Misconfigured", { status: 502 }), url);
  }
  const upstreamAssetUrl = `${upstreamPrefix}/${cleanSub}${url.search}`;
  const upstreamRes = await fetchPortalUpstream(env, game, upstreamAssetUrl, {
    method: request.method === "HEAD" ? "HEAD" : "GET",
    headers: {
      Accept: request.headers.get("Accept") || "*/*"
    },
    cf: { cacheTtl: 3600, cacheEverything: true }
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
    "X-Frame-Options": null
  });
}
__name(handlePortalGameRequest, "handlePortalGameRequest");
var ROOM_TTL_MS = 2 * 60 * 60 * 1e3;
var MAX_WS_PAYLOAD_BYTES = 256 * 1024;
var VALID_LOBBY_NAV_ACTIONS = /* @__PURE__ */ new Set([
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
  "add_phones"
]);
var PARTY_COLORS = ["#437505", "#0084ff", "#e65100", "#d81b60", "#7c3aed", "#0d9488"];
var PARTY_EMOJI_PRESETS = /* @__PURE__ */ new Set(["laugh", "fire", "tomato", "clap", "skull", "sos", "shock", "crown"]);
var ALLOWED_AVATAR_STICKERS = /* @__PURE__ */ new Set([
  "fox",
  "cat",
  "panda",
  "frog",
  "lion",
  "monkey",
  "robot",
  "alien",
  "ghost",
  "dino",
  "unicorn",
  "flame"
]);
var AVATAR_DATA_URL_RE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;
function sanitizePlayerAvatar(raw) {
  if (raw === null || raw === "") return null;
  if (typeof raw !== "string") return void 0;
  if (raw.startsWith("sticker:")) {
    return ALLOWED_AVATAR_STICKERS.has(raw.slice(8)) ? raw : void 0;
  }
  if (raw.length <= 12288 && AVATAR_DATA_URL_RE.test(raw)) {
    return raw;
  }
  return void 0;
}
__name(sanitizePlayerAvatar, "sanitizePlayerAvatar");
var PARTY_EMOJI_COOLDOWN_MS = 1200;
var PARTY_TARGET_SHIELD_MS = 4e3;
var PARTY_MAX_TV_FX = 2;
var PARTY_SABOTAGE_CARDS = {
  ink_splat: { cost: 35, durationMs: 5e3, needsTarget: false, tvFx: true },
  screen_quake: { cost: 35, durationMs: 3500, needsTarget: false, tvFx: true },
  fog_blind: { cost: 45, durationMs: 5e3, needsTarget: false, tvFx: true },
  flip_controls: { cost: 60, durationMs: 5e3, needsTarget: true, tvFx: false },
  freeze_action: { cost: 50, durationMs: 2500, needsTarget: true, tvFx: false }
};
var DEFAULT_PUNISHMENTS_VI = [
  "M\u1EDDi tr\xE0 s\u1EEFa \u{1F9CB}",
  "H\xEDt \u0111\u1EA5t 10 c\xE1i \u{1F4AA}",
  "H\xE1t 1 \u0111o\u1EA1n \u0111i\u1EC7p kh\xFAc \u{1F3A4}",
  "U\u1ED1ng 1 ly n\u01B0\u1EDBc \u0111\u1EA7y \u{1F4A7}",
  "C\u1EA3 ph\xF2ng n\xE9m c\xE0 chua \u{1F345}",
  "\u0110\u1ED5i ch\u1ED7 ng\u1ED3i \u{1F504}",
  "V\xF2ng t\u1EDBi H\xE9t nh\u1EA3y \u{1F5E3}\uFE0F",
  "Mi\u1EC5n ph\u1EA1t may m\u1EAFn \u{1F340}"
];
var DEFAULT_PUNISHMENTS_EN = [
  "Buy Milk Tea \u{1F9CB}",
  "10 Push-ups \u{1F4AA}",
  "Sing a Chorus \u{1F3A4}",
  "Drink a Full Glass \u{1F4A7}",
  "Tomato Shower \u{1F345}",
  "Swap Seats \u{1F504}",
  "Scream-Jump Next \u{1F5E3}\uFE0F",
  "Lucky Immunity \u{1F340}"
];
function sanitizePlainText(raw, maxLen = 48) {
  return String(raw || "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLen);
}
__name(sanitizePlainText, "sanitizePlainText");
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
__name(sanitizePunishmentsList, "sanitizePunishmentsList");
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
    awards: []
  };
}
__name(createDefaultGauntletState, "createDefaultGauntletState");
function createDefaultGameVoteState() {
  return {
    active: false,
    voteId: 0,
    endsAt: 0,
    candidates: [],
    votes: {}
  };
}
__name(createDefaultGameVoteState, "createDefaultGameVoteState");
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
    gameVote: createDefaultGameVoteState()
  };
}
__name(createDefaultPartyState, "createDefaultPartyState");
function ensurePartyState(room) {
  if (!room.party) room.party = createDefaultPartyState();
  if (!room.party.stats) room.party.stats = {};
  if (!room.party.gauntlet) room.party.gauntlet = createDefaultGauntletState();
  if (!room.party.gameVote) room.party.gameVote = createDefaultGameVoteState();
  return room.party;
}
__name(ensurePartyState, "ensurePartyState");
function bumpPartyStat(party, deviceId, field) {
  if (!deviceId) return;
  const key = String(deviceId);
  if (!party.stats) party.stats = {};
  if (!party.stats[key]) party.stats[key] = { emojis: 0, sabotages: 0, cheers: 0, sabotagedCount: 0 };
  party.stats[key][field] = (Number(party.stats[key][field]) || 0) + 1;
}
__name(bumpPartyStat, "bumpPartyStat");
function serializePartyState(party) {
  return {
    chaosEnabled: Boolean(party.chaosEnabled),
    splitBrainEnabled: Boolean(party.splitBrainEnabled),
    seatOffset: Number(party.seatOffset) || 0,
    gauntlet: party.gauntlet || createDefaultGauntletState(),
    gameVote: party.gameVote || createDefaultGameVoteState()
  };
}
__name(serializePartyState, "serializePartyState");
function buildGauntletRounds(presetId, games, playerCount, customRounds) {
  const eligible = games.filter((g) => (Number(g.minPlayers) || 1) <= Math.max(1, playerCount));
  const eligibleIds = new Set(eligible.map((g) => g.id));
  if (Array.isArray(customRounds) && customRounds.length >= 2) {
    const valid = customRounds.filter((id) => eligibleIds.has(id)).slice(0, 5);
    if (valid.length >= 2) return valid;
  }
  const pickFromPreferred = /* @__PURE__ */ __name((pref, targetLen) => {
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
  }, "pickFromPreferred");
  if (presetId === "mega_5") {
    return pickFromPreferred(["evowars", "8-ball-pool-billiards-multiplayer", "demo-arena"], 5);
  }
  if (presetId === "random_4") {
    const pool = eligible.map((g) => g.id);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return pool.slice(0, Math.min(4, pool.length));
  }
  return pickFromPreferred(["evowars", "8-ball-pool-billiards-multiplayer", "demo-arena"], 3);
}
__name(buildGauntletRounds, "buildGauntletRounds");
function computeGauntletLeaderboardAndAwards(room, party, lang) {
  const isVi = lang === "vi";
  const g = party.gauntlet;
  const ids = /* @__PURE__ */ new Set();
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
      score: Number(g.scores && g.scores[String(id)]) || 0
    };
  });
  list.sort((a, b) => b.score - a.score || a.id - b.id);
  const awards = [];
  if (list.length) {
    awards.push({
      id: "king",
      icon: "\u{1F451}",
      title: isVi ? "Vua \u0110\u1EA1i H\u1ED9i" : "Gauntlet King",
      nickname: list[0].nickname,
      detail: `${list[0].score} ${isVi ? "\u0111i\u1EC3m" : "pts"}`
    });
  }
  const pickTopStat = /* @__PURE__ */ __name((field, id, icon, titleVi, titleEn, unitVi, unitEn) => {
    let best = null;
    let bestVal = 0;
    for (const p of list) {
      const st = party.stats && party.stats[String(p.id)];
      const v = st ? Number(st[field]) || 0 : 0;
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
        detail: `${bestVal} ${isVi ? unitVi : unitEn}`
      });
    }
  }, "pickTopStat");
  pickTopStat("sabotages", "chaos", "\u{1F608}", "K\u1EBB Ph\xE1 Ho\u1EA1i", "Chaos Agent", "chi\xEAu", "casts");
  pickTopStat("emojis", "meme", "\u{1F602}", "C\xE2y H\xE0i", "Meme Lord", "emoji", "emojis");
  pickTopStat("sabotagedCount", "target", "\u{1F3AF}", "Bia \u0110\u1EE1 \u0110\u1EA1n", "Sabotage Magnet", "l\u1EA7n d\xEDnh", "hits");
  pickTopStat("cheers", "fan", "\u{1F4E3}", "Fan C\u1EE9ng", "Super Fan", "c\u1ED5 v\u0169", "cheers");
  return { leaderboard: list, awards };
}
__name(computeGauntletLeaderboardAndAwards, "computeGauntletLeaderboardAndAwards");
function getTodayDayKey() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
__name(getTodayDayKey, "getTodayDayKey");
function normalizeVenueKey(raw) {
  const s = sanitizePlainText(raw, 36);
  return s || "default";
}
__name(normalizeVenueKey, "normalizeVenueKey");
function computeEffectiveMaxPlayers(games, gameId, ctrlCount, splitBrainEnabled) {
  if (!gameId) return Infinity;
  const g = games.find((x) => x.id === gameId);
  const maxP = Math.max(1, Number(g && g.maxPlayers) || 4);
  if (maxP === 1 && g && g.splitBrain && splitBrainEnabled && ctrlCount >= 2) return 2;
  return maxP;
}
__name(computeEffectiveMaxPlayers, "computeEffectiveMaxPlayers");
function getSpectatorEnergy(party, deviceId, now) {
  const key = String(deviceId);
  const entry = party.energy[key] || { value: 50, updatedAt: Number(party.gameStartedAt) || now };
  const rate = party.cheers[key] ? 12.5 : 10;
  const dt = Math.max(0, (now - entry.updatedAt) / 1e3);
  return Math.min(100, entry.value + dt * rate);
}
__name(getSpectatorEnergy, "getSpectatorEnergy");
var INNER_MIME_TYPES = {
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
  ".txt": "text/plain; charset=utf-8"
};
var FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#06b6d4"/><stop offset="60%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#f43f5e"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-family="sans-serif" font-weight="900" font-size="28" fill="#fff">AC</text></svg>';
var textEncoder = new TextEncoder();
function formatRoomCode(raw6) {
  return `${raw6.slice(0, 3)} ${raw6.slice(3, 6)}`;
}
__name(formatRoomCode, "formatRoomCode");
function generateRandomRawCode() {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  const num = 1e5 + buf[0] % 9e5;
  return String(num);
}
__name(generateRandomRawCode, "generateRandomRawCode");
function generateHexId(prefix) {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return `${prefix}-${hex}`;
}
__name(generateHexId, "generateHexId");
function getClientIp(request) {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff && xff.trim()) return xff.split(",")[0].trim();
  return "127.0.0.1";
}
__name(getClientIp, "getClientIp");
function isOriginAllowed(request, env, url) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  const allowed = /* @__PURE__ */ new Set([url.origin]);
  const extra = String(env.ALLOWED_ORIGINS || "").trim();
  if (extra) {
    for (const entry of extra.split(",")) {
      const cleaned = entry.trim().replace(/\/+$/, "");
      if (cleaned) allowed.add(cleaned);
    }
  }
  return allowed.has(origin.replace(/\/+$/, ""));
}
__name(isOriginAllowed, "isOriginAllowed");
function isMobileUserAgent(ua) {
  return /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
    ua || ""
  );
}
__name(isMobileUserAgent, "isMobileUserAgent");
function withSecurityHeaders(response, url, extraHeaders = {}) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  if (url.protocol === "https:") {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (v === null || v === void 0) {
      headers.delete(k);
    } else {
      headers.set(k, String(v));
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
__name(withSecurityHeaders, "withSecurityHeaders");
function jsonResponse(data, url, status = 200, extraHeaders = {}) {
  const resp = new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
  return withSecurityHeaders(resp, url, extraHeaders);
}
__name(jsonResponse, "jsonResponse");
async function fetchStaticAsset(env, pathname) {
  const req = new Request(`https://assets.local${pathname}`, { method: "GET" });
  return env.ASSETS.fetch(req);
}
__name(fetchStaticAsset, "fetchStaticAsset");
async function loadGamesManifest(env) {
  try {
    const res = await fetchStaticAsset(env, "/api/games.json");
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.games) ? data.games : [];
  } catch {
    return [];
  }
}
__name(loadGamesManifest, "loadGamesManifest");
function normalizeLanguage(lang) {
  const s = String(lang || "").trim().toLowerCase();
  if (s === "vi" || s.startsWith("vi-") || s.startsWith("vi_")) return "vi";
  return "en";
}
__name(normalizeLanguage, "normalizeLanguage");
function extractLanguageTranslations(raw, lang) {
  if (!raw || typeof raw !== "object") return {};
  const target = normalizeLanguage(lang);
  const hasLangBuckets = raw.en && typeof raw.en === "object" && !Array.isArray(raw.en) || raw.vi && typeof raw.vi === "object" && !Array.isArray(raw.vi) || raw[target] && typeof raw[target] === "object" && !Array.isArray(raw[target]);
  if (hasLangBuckets) {
    const base = raw.en && typeof raw.en === "object" ? raw.en : {};
    const localized = raw[target] && typeof raw[target] === "object" ? raw[target] : {};
    const merged = {};
    for (const [k, v] of Object.entries(base)) {
      if (typeof v === "string") merged[k] = v;
    }
    for (const [k, v] of Object.entries(localized)) {
      if (typeof v === "string") merged[k] = v;
    }
    return merged;
  }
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
__name(extractLanguageTranslations, "extractLanguageTranslations");
async function loadGameTranslations(env, gameId, language) {
  if (!gameId) return {};
  const cleanId = String(gameId).trim();
  if (!cleanId || cleanId.includes("..") || cleanId.includes("/") || cleanId.includes("\\")) {
    return {};
  }
  const safeId = encodeURIComponent(cleanId);
  const lang = normalizeLanguage(language);
  try {
    const res = await fetchStaticAsset(env, `/games/${safeId}/translation.json`);
    if (res.ok) {
      const raw = await res.json();
      return extractLanguageTranslations(raw, lang);
    }
  } catch {
  }
  const fallbacks = [
    `/games/${safeId}/translations/${encodeURIComponent(lang)}.json`,
    `/games/${safeId}/translations.json`
  ];
  for (const p of fallbacks) {
    try {
      const res = await fetchStaticAsset(env, p);
      if (res.ok) {
        const raw = await res.json();
        return extractLanguageTranslations(raw, lang);
      }
    } catch {
    }
  }
  return {};
}
__name(loadGameTranslations, "loadGameTranslations");
function canonicalizeLocation(loc) {
  if (!loc || typeof loc !== "string") return loc;
  try {
    const parsed = new URL(loc);
    if (parsed.pathname.startsWith("/games/")) {
      return parsed.pathname + parsed.search + parsed.hash;
    }
  } catch {
  }
  return loc;
}
__name(canonicalizeLocation, "canonicalizeLocation");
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
__name(parseNavigateTarget, "parseNavigateTarget");
function cloneDeviceForWire(dev, extraFlags = null) {
  if (!dev) return null;
  const copy = { ...dev };
  if (extraFlags) Object.assign(copy, extraFlags);
  return copy;
}
__name(cloneDeviceForWire, "cloneDeviceForWire");
function serializeDevicesArray(room) {
  return room.devices.map((d) => d ? { ...d } : null);
}
__name(serializeDevicesArray, "serializeDevicesArray");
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
    const uidArr = Array.isArray(entry.uids) ? entry.uids : String(entry.uids || "").split("|").filter(Boolean);
    const isRequested = uidArr.some((u) => reqSet.has(u));
    return {
      level_name: entry.level_name || "",
      level_version: entry.level_version || "",
      score: entry.score,
      score_string: entry.score_string || `${Math.floor(entry.score)} points`,
      ranks: rankObj,
      data: entry.data !== void 0 ? entry.data : null,
      uids: uidArr,
      nicknames: Array.isArray(entry.nicknames) ? entry.nicknames : [entry.nickname || "Player"],
      timestamp: entry.timestamp || Math.floor(Date.now() / 1e3),
      relationship: isRequested ? "requested" : "airconsole",
      location_country_code: "CF",
      location_country_name: "Cloudflare Edge",
      location_region_code: "EDGE",
      location_region_name: "Global",
      location_city_name: "Edge",
      share_url: "",
      share_image: ""
    };
  });
  const result = [];
  const added = /* @__PURE__ */ new Set();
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
__name(computeRankedHighScores, "computeRankedHighScores");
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
    headers["Content-Type"] = INNER_MIME_TYPES[ext] || "application/octet-stream";
  }
  if (ext === ".html" || ext === ".htm") {
    headers["Cache-Control"] = "no-cache";
  } else {
    headers["Cache-Control"] = "public, max-age=3600";
  }
  return headers;
}
__name(getGameAssetHeaders, "getGameAssetHeaders");
var PlatformStoreDO = class extends DurableObject {
  static {
    __name(this, "PlatformStoreDO");
  }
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
    const rows = this.sql.exec(
      "SELECT code, raw_code, game_id, updated_at FROM ip_rooms WHERE ip = ?",
      ip
    ).toArray();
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
      gameId: row.game_id || null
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
      const rows = this.sql.exec(
        "SELECT data FROM persistent_data WHERE game = ? AND uid = ?",
        gameKey,
        uid
      ).toArray();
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
    const rows = this.sql.exec(
      "SELECT data FROM persistent_data WHERE game = ? AND uid = ?",
      gameKey,
      safeUid
    ).toArray();
    if (rows.length) {
      try {
        current = JSON.parse(rows[0].data) || {};
      } catch {
        current = {};
      }
    }
    if (key !== void 0) {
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
    data
  }) {
    const gameKey = game || "_global";
    const lvlName = String(levelName || "");
    const lvlVer = String(levelVersion || "");
    const numScore = Number(score);
    const ts = Math.floor(Date.now() / 1e3);
    const scoreStr = scoreString || `${Math.floor(numScore)} points`;
    const serializedData = data !== void 0 && data !== null ? JSON.stringify(data) : null;
    const serializedNicks = JSON.stringify(
      Array.isArray(nicknames) ? nicknames : ["Player"]
    );
    const existing = this.sql.exec(
      `SELECT id, score FROM highscores
         WHERE game = ? AND level_name = ? AND level_version = ? AND uids = ?
         LIMIT 1`,
      gameKey,
      lvlName,
      lvlVer,
      rawUid
    ).toArray();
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
    top
  }) {
    const gameKey = game || "_global";
    const lvlName = String(levelName || "");
    const lvlVer = String(levelVersion || "");
    const bucket = this._readHighScoreBucket(gameKey, lvlName, lvlVer);
    return computeRankedHighScores(bucket, requestedUids, ranks, total, top);
  }
  _readHighScoreBucket(gameKey, lvlName, lvlVer) {
    const rows = this.sql.exec(
      `SELECT level_name, level_version, uids, nicknames, score, score_string, data, timestamp
         FROM highscores
         WHERE game = ? AND level_name = ? AND level_version = ?
         ORDER BY score DESC, timestamp DESC`,
      gameKey,
      lvlName,
      lvlVer
    ).toArray();
    return rows.map((r) => {
      let nicknames = ["Player"];
      let parsedData = null;
      try {
        nicknames = JSON.parse(r.nicknames);
      } catch {
        nicknames = ["Player"];
      }
      if (r.data !== null && r.data !== void 0) {
        try {
          parsedData = JSON.parse(r.data);
        } catch {
          parsedData = null;
        }
      }
      const uidArr = String(r.uids || "").split("|").filter(Boolean);
      return {
        level_name: r.level_name,
        level_version: r.level_version,
        uids: uidArr,
        nicknames,
        score: Number(r.score),
        score_string: r.score_string,
        data: parsedData,
        timestamp: Number(r.timestamp)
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
    const rows = this.sql.exec(
      `SELECT uid, nickname, avatar, score, updated_at
         FROM venue_leaderboard
         WHERE venue = ? AND day = ?
         ORDER BY score DESC, updated_at DESC
         LIMIT 10`,
      venue,
      day
    ).toArray();
    return {
      venue,
      day,
      entries: rows.map((r) => ({
        uid: r.uid,
        nickname: r.nickname,
        avatar: r.avatar || null,
        score: Number(r.score) || 0,
        updatedAt: Number(r.updated_at) || 0
      }))
    };
  }
};
var GameRoomDO = class extends DurableObject {
  static {
    __name(this, "GameRoomDO");
  }
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );
    this._room = null;
    this._roomLoaded = false;
    this.rateWindows = /* @__PURE__ */ new Map();
  }
  _platformStore() {
    return this.env.PLATFORM_STORE.get(
      this.env.PLATFORM_STORE.idFromName("global")
    );
  }
  async _loadRoom() {
    if (!this._roomLoaded) {
      this._room = await this.ctx.storage.get("room") || null;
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
      if (att.deviceId === null || att.deviceId === void 0) continue;
      if (excludeDeviceId !== null && att.deviceId === excludeDeviceId) continue;
      try {
        sock.send(payload);
      } catch {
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
    const active = /* @__PURE__ */ new Set();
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
    const offset = n > 0 ? (party.seatOffset % n + n) % n : 0;
    const slot = ((rawIdx - offset) % n + n) % n;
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
      if (att && !att.disconnected && att.role === "controller" && typeof att.deviceId === "number" && att.deviceId >= 1) {
        count++;
      }
    }
    return count;
  }
  _computeMasterControllerId(room) {
    if (!room || !Array.isArray(room.devices)) return void 0;
    let firstCtrl = void 0;
    for (let i = 1; i < room.devices.length; i++) {
      const dev = room.devices[i];
      if (!dev || !this._hasActiveDevice(i)) continue;
      if (dev.premium) return i;
      if (firstCtrl === void 0) firstCtrl = i;
    }
    return firstCtrl;
  }
  _checkMessageRateLimit(socketId) {
    const maxPerSec = Math.max(
      1,
      parseInt(this.env.MSG_RATE_LIMIT_PER_SEC || "30", 10) || 30
    );
    const now = Date.now();
    const cutoff = now - 1e3;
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
      disconnected: false
    });
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, message) {
    if (typeof message !== "string") return;
    if (message.length > MAX_WS_PAYLOAD_BYTES || textEncoder.encode(message).byteLength > MAX_WS_PAYLOAD_BYTES) {
      this._sendJson(ws, {
        type: "error",
        code: "PAYLOAD_TOO_LARGE",
        message: "Payload exceeds 256 KiB limit."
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
          serverTime: Date.now()
        });
        break;
      }
      case "create_room": {
        if (att.role !== "screen") {
          this._sendJson(ws, {
            type: "error",
            code: "FORBIDDEN_ROLE",
            message: "Only screen sockets can create a room."
          });
          return;
        }
        const games = await loadGamesManifest(this.env);
        const rawCode = att.rawCode;
        const code = formatRoomCode(rawCode);
        const uid = msg.uid || generateHexId("screen");
        const screenDevice = {
          uid,
          location: null,
          url: null,
          client: { app: "cf-worker-web", version: 1 },
          language: normalizeLanguage(msg.language),
          auth: true,
          environment: { id: "cloudflare-edge", partner: "self-hosted" }
        };
        for (const sock of this.ctx.getWebSockets()) {
          if (sock === ws) continue;
          const other = sock.deserializeAttachment();
          if (other && other.role === "screen" && other.deviceId === 0) {
            sock.serializeAttachment({ ...other, disconnected: true });
            try {
              sock.close(1e3, "Replaced by new screen");
            } catch {
            }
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
          party: createDefaultPartyState(screenLang, msg.venue || "")
        };
        ws.serializeAttachment({ ...att, deviceId: 0 });
        await this._saveRoom(room);
        try {
          await this._platformStore().registerRoom(
            att.clientIp,
            code,
            rawCode,
            null
          );
        } catch {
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
          party: serializePartyState(room.party)
        });
        break;
      }
      case "join_room": {
        const room = await this._loadRoom();
        if (!room || !this._hasActiveScreen()) {
          this._sendJson(ws, {
            type: "error",
            code: "ROOM_NOT_FOUND",
            message: `Room "${msg.code || att.rawCode}" was not found. Make sure a Screen is open.`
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
            message: `Room is full (max ${maxControllers} controllers).`
          });
          return;
        }
        let deviceId = null;
        if (typeof msg.preferredDeviceId === "number" && msg.preferredDeviceId >= 1 && !this._hasActiveDevice(msg.preferredDeviceId)) {
          deviceId = msg.preferredDeviceId;
          if (deviceId >= room.nextDeviceId) room.nextDeviceId = deviceId + 1;
        } else {
          deviceId = room.nextDeviceId++;
        }
        const uid = msg.uid || generateHexId("ctrl");
        const nickname = String(msg.nickname || "").trim().slice(0, 24) || `Player ${deviceId}`;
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
          location: null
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
          party: serializePartyState(ensurePartyState(room))
        });
        this._broadcast(
          {
            type: "peer_joined",
            device_id: deviceId,
            device_data: cloneDeviceForWire(ctrlDevice)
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
        const selectedGame = msg.gameId ? games.find((g) => g.id === msg.gameId) || null : null;
        const nextGame = selectedGame ? selectedGame.id : null;
        const nextHash = typeof msg.hash === "string" ? msg.hash : "";
        if (nextGame !== null) {
          const activeControllers = this._getActiveControllerCount();
          if (activeControllers < 1) {
            this._sendJson(ws, {
              type: "error",
              code: "NO_PLAYERS_IN_ROOM",
              message: "At least 1 player must join the room before selecting a game."
            });
            return;
          }
          const masterId = this._computeMasterControllerId(room);
          if (att.deviceId !== 0 && att.deviceId !== masterId) {
            this._sendJson(ws, {
              type: "error",
              code: "MASTER_ONLY",
              message: "Only the Master Controller or Screen can select a game."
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
              message: `This game requires at least ${minPlayers} players in the room.`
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
            room.devices[i].url = nextGame ? `/games/${encodeURIComponent(nextGame)}/` : null;
          }
        }
        await this._saveRoom(room);
        try {
          await this._platformStore().updateRoomGame(
            room.screenIp,
            room.rawCode,
            nextGame
          );
        } catch {
        }
        this._broadcast({
          type: "load_game",
          gameId: nextGame,
          hash: nextHash,
          party: serializePartyState(partyOnLoad)
        });
        break;
      }
      case "lobby_nav": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0 || deviceId === 0) {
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
          query: typeof msg.query === "string" ? msg.query.slice(0, 64) : void 0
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
            focusedGameId: typeof msg.focusedGameId === "string" && msg.focusedGameId ? msg.focusedGameId.slice(0, 128) : null,
            focusedGameName: typeof msg.focusedGameName === "string" ? msg.focusedGameName.slice(0, 128) : "",
            isFavorite: typeof msg.isFavorite === "boolean" ? msg.isFavorite : void 0,
            muted: typeof msg.muted === "boolean" ? msg.muted : void 0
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
        const translations = msg.translation ? await loadGameTranslations(
          this.env,
          room.currentGame,
          dev.language
        ) : void 0;
        this._sendJson(ws, {
          type: "sdk_ready_ack",
          device_id: deviceId,
          code: room.code,
          devices: serializeDevicesArray(room),
          server_time_offset: 0,
          translations,
          gameConfiguration: {
            transparentVideoSupport: true,
            unityVideoSupport: true
          },
          gameSafeArea: { top: 0, left: 0, bottom: 1, right: 1 }
        });
        this._broadcast(
          {
            type: "sdk_update",
            device_id: deviceId,
            device_data: cloneDeviceForWire(dev)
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
        if (to === void 0 || to === null) {
          this._broadcast(
            {
              type: "sdk_message",
              from: deviceId,
              to: void 0,
              data: msg.data
            },
            deviceId
          );
        } else {
          this._sendToDevice(Number(to), {
            type: "sdk_message",
            from: deviceId,
            to: Number(to),
            data: msg.data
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
              device_data: cloneDeviceForWire(dev, { _is_custom_update: 1 })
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
                device_data: cloneDeviceForWire(dev, { _is_players_update: 1 })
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
                message: "At least 1 player must join the room before selecting a game."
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
                message: `This game requires at least ${minPlayers} players in the room.`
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
              room.devices[i].url = gameId ? `/games/${encodeURIComponent(gameId)}/` : null;
            }
          }
          await this._saveRoom(room);
          try {
            await this._platformStore().updateRoomGame(
              room.screenIp,
              room.rawCode,
              gameId
            );
          } catch {
          }
          this._broadcast({ type: "load_game", gameId, hash });
        } else if (key === "persistentrequest") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const uids = value && Array.isArray(value.uids) ? value.uids : [];
          const data = await this._platformStore().getPersistent(gameKey, uids);
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "persistentrequest", data }
          });
        } else if (key === "persistentstore") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const uid = value && value.uid ? String(value.uid) : dev.uid;
          const pKey = value && value.key;
          await this._platformStore().setPersistent(
            gameKey,
            uid,
            pKey,
            value ? value.value : void 0
          );
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "persistentstore", uid }
          });
        } else if (key === "highscore") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const levelName = String(value && value.level_name || "");
          const levelVersion = String(value && value.level_version || "");
          const score = Number(value && value.score);
          const rawUid = String(value && value.uid || dev.uid);
          const uidArr = rawUid.split("|").filter(Boolean);
          const nicknames = uidArr.map((u) => {
            const matchDev = room.devices.find((d) => d && d.uid === u);
            return matchDev && matchDev.nickname || "Player";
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
            data: value && value.data !== void 0 ? value.data : null
          });
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "highscore", highscore: storedRecord }
          });
        } else if (key === "highscores") {
          const gameKey = room.currentGame || room.lastGame || "_global";
          const levelName = String(value && value.level_name || "");
          const levelVersion = String(value && value.level_version || "");
          const list = await this._platformStore().getHighScores({
            game: gameKey,
            levelName,
            levelVersion,
            requestedUids: value && value.uids,
            ranks: value && value.ranks,
            total: value && value.total,
            top: value && value.top
          });
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "highscores", highscores: list }
          });
        } else if (key === "ad") {
          this._broadcast({
            type: "sdk_post",
            payload: { action: "ad", complete: true }
          });
        } else if (key === "premium") {
          dev.premium = true;
          await this._saveRoom(room);
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "premium", device_id: deviceId }
          });
          this._broadcast(
            {
              type: "sdk_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, { _is_premium_update: 1 })
            },
            deviceId
          );
        } else if (key === "email") {
          const slug = String(dev.nickname || `device${deviceId}`).toLowerCase().replace(/[^a-z0-9]+/g, "") || "player";
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "email", email: `${slug}@airconsole.local` }
          });
        } else if (key === "photonengineauth") {
          this._sendJson(ws, {
            type: "sdk_post",
            payload: { action: "photonengineauth", data: { ticket: null } }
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
        const translations = room.currentGame ? await loadGameTranslations(this.env, room.currentGame, nextLang) : {};
        this._sendJson(ws, {
          type: "language_changed",
          language: nextLang,
          translations
        });
        this._broadcast(
          {
            type: "sdk_update",
            device_id: deviceId,
            device_data: cloneDeviceForWire(dev)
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
        const nextName = String(msg.nickname || "").trim().slice(0, 24);
        let changed = false;
        if (nextName && nextName !== dev.nickname) {
          dev.nickname = nextName;
          dev.auth = true;
          changed = true;
        }
        if (Object.prototype.hasOwnProperty.call(msg, "avatar")) {
          const nextAvatar = sanitizePlayerAvatar(msg.avatar);
          if (nextAvatar !== void 0) {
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
              picture: dev.picture
            }
          });
          this._broadcast(
            {
              type: "sdk_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, { _is_profile_update: 1 })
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
            payload: { action: "event", type: "promptUserMediaPermission" }
          });
        } else if (msg.eventType === "userMediaPermissionGranted" || msg.eventType === "userMediaPermissionDenied") {
          dev.userMediaPermission = {
            granted: msg.eventType === "userMediaPermissionGranted"
          };
          await this._saveRoom(room);
          this._broadcast(
            {
              type: "sdk_update",
              device_id: deviceId,
              device_data: cloneDeviceForWire(dev, {
                _is_userMediaPermission_update: 1
              })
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
        if (!room || deviceId === null || deviceId === void 0 || deviceId === 0 || !room.devices[deviceId]) return;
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
            remainingMs: PARTY_EMOJI_COOLDOWN_MS - (now - lastAt)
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
          presetId
        });
        break;
      }
      case "party_config": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0) return;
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
        if (!room || deviceId === null || deviceId === void 0) return;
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
        if (!room || deviceId === null || deviceId === void 0 || deviceId === 0 || !room.devices[deviceId]) return;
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
          color: PARTY_COLORS[(targetId - 1) % PARTY_COLORS.length]
        });
        this._sendJson(ws, { type: "party_energy", energy: curEnergy, cheering: targetId });
        break;
      }
      case "party_sabotage": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0 || deviceId === 0 || !room.devices[deviceId]) return;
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
              remainingMs: shieldUntil - now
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
          senderEnergy: nextEnergy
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
        if (!room || deviceId === null || deviceId === void 0) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const ctrlCount = this._getActiveControllerCount();
        if (ctrlCount < 1) return;
        const games = await loadGamesManifest(this.env);
        const party = ensurePartyState(room);
        const lang = room.devices[0] && room.devices[0].language || "en";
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
          punishments: Array.isArray(prevPunishments) && prevPunishments.length >= 2 ? prevPunishments : (lang === "vi" ? DEFAULT_PUNISHMENTS_VI : DEFAULT_PUNISHMENTS_EN).slice()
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
        try {
          await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, firstGame);
        } catch {
        }
        this._broadcast({
          type: "load_game",
          gameId: firstGame,
          hash: "",
          party: serializePartyState(party)
        });
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }
      case "gauntlet_end_round": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0) return;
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
        if (!room || deviceId === null || deviceId === void 0 || deviceId === 0 || !room.devices[deviceId]) return;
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
        if (!room || deviceId === null || deviceId === void 0) return;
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
          const tally = /* @__PURE__ */ new Map();
          for (const tid of Object.values(g.roundVotes || {})) {
            const n = Number(tid);
            if (n >= 1 && room.devices[n]) tally.set(n, (tally.get(n) || 0) + 1);
          }
          ranked = Array.from(tally.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([id]) => id).slice(0, 3);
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
          try {
            await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, nextGame);
          } catch {
          }
          this._broadcast({
            type: "load_game",
            gameId: nextGame,
            hash: "",
            party: serializePartyState(party)
          });
          this._broadcast({ type: "gauntlet_state", gauntlet: g });
        } else {
          g.phase = "podium";
          const lang = room.devices[0] && room.devices[0].language || "en";
          const { leaderboard, awards } = computeGauntletLeaderboardAndAwards(room, party, lang);
          g.leaderboard = leaderboard;
          g.awards = awards;
          await this._saveRoom(room);
          try {
            await this._platformStore().recordVenueLeaderboard(g.venue || "default", leaderboard);
          } catch {
          }
          this._broadcast({ type: "gauntlet_state", gauntlet: g });
        }
        break;
      }
      case "gauntlet_stop": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0) return;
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
        try {
          await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, null);
        } catch {
        }
        this._broadcast({
          type: "load_game",
          gameId: null,
          hash: "",
          party: serializePartyState(party)
        });
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }
      case "party_wheel_open": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0) return;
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
        if (!room || deviceId === null || deviceId === void 0) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const lang = room.devices[0] && room.devices[0].language || "en";
        party.gauntlet.punishments = sanitizePunishmentsList(msg.punishments, lang);
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }
      case "party_wheel_spin": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0) return;
        const masterId = this._computeMasterControllerId(room);
        if (deviceId !== 0 && deviceId !== masterId) return;
        const party = ensurePartyState(room);
        const lang = room.devices[0] && room.devices[0].language || "en";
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
          victimName: victimDev && victimDev.nickname || (lang === "vi" ? "Ng\u01B0\u1EDDi ch\u01A1i" : "Player"),
          victimAvatar: victimDev && victimDev.avatar || null,
          spunAt: Date.now()
        };
        await this._saveRoom(room);
        this._broadcast({ type: "gauntlet_state", gauntlet: party.gauntlet });
        break;
      }
      case "game_vote_start": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0) return;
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
          const tmp = pool[i];
          pool[i] = pool[j];
          pool[j] = tmp;
        }
        const candidates = pool.slice(0, Math.min(4, pool.length));
        const party = ensurePartyState(room);
        party.gameVote = {
          active: true,
          voteId: Date.now(),
          endsAt: Date.now() + 12e3,
          candidates,
          votes: {}
        };
        await this._saveRoom(room);
        this._broadcast({ type: "game_vote_state", gameVote: party.gameVote });
        break;
      }
      case "game_vote_cast": {
        const room = await this._loadRoom();
        const deviceId = att.deviceId;
        if (!room || deviceId === null || deviceId === void 0 || deviceId === 0 || !room.devices[deviceId]) return;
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
        if (!room || deviceId === null || deviceId === void 0) return;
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
          if (c > maxV) {
            maxV = c;
            leaders = [gid];
          } else if (c === maxV) leaders.push(gid);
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
          try {
            await this._platformStore().updateRoomGame(room.screenIp, room.rawCode, winnerGame);
          } catch {
          }
          this._broadcast({
            type: "load_game",
            gameId: winnerGame,
            hash: "",
            party: serializePartyState(party)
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
      ws.close(code || 1e3, reason || "Closed");
    } catch {
    }
    if (att.deviceId === null || att.deviceId === void 0) return;
    if (this._hasActiveDevice(att.deviceId, ws)) return;
    const room = await this._loadRoom();
    if (!room) return;
    if (att.role === "screen" && att.deviceId === 0) {
      this._broadcast({ type: "screen_disconnected" }, 0, ws);
      try {
        await this._platformStore().deleteRoom(room.screenIp, room.rawCode);
      } catch {
      }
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
        } catch {
        }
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
};
var src_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();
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
    if (pathname === "/api/games" && method === "GET") {
      const res = await fetchStaticAsset(env, "/api/games.json");
      if (!res.ok) {
        return jsonResponse({ games: [] }, url, 200);
      }
      return withSecurityHeaders(res, url, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=60"
      });
    }
    if (pathname === "/api/player") {
      return jsonResponse({ ok: true, player: null }, url, 200);
    }
    if (pathname === "/api/venue-leaderboard" && method === "GET") {
      const venueParam = url.searchParams.get("venue") || "default";
      const store = env.PLATFORM_STORE.get(
        env.PLATFORM_STORE.idFromName("global")
      );
      const data = await store.getVenueLeaderboard(venueParam);
      return jsonResponse({ ok: true, ...data }, url, 200);
    }
    if (pathname === "/api/info" && method === "GET") {
      const ip = getClientIp(request);
      const store = env.PLATFORM_STORE.get(
        env.PLATFORM_STORE.idFromName("global")
      );
      const [latest, games] = await Promise.all([
        store.lookupLatestRoom(ip),
        loadGamesManifest(env)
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
          games
        },
        url,
        200
      );
    }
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
        "Cache-Control": "public, max-age=86400"
      });
    }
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
      if (!/^\d{6}$/.test(rawCode) || role !== "screen" && role !== "controller") {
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
          headers
        }
      );
      return roomStub.fetch(doReq);
    }
    if (pathname === "/favicon.ico") {
      return withSecurityHeaders(
        new Response(FAVICON_SVG, {
          status: 200,
          headers: {
            "Content-Type": "image/svg+xml",
            "Cache-Control": "public, max-age=86400"
          }
        }),
        url
      );
    }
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
        "Cache-Control": "no-cache"
      });
    }
    if (pathname === "/screen" || pathname === "/screen/") {
      const res = await fetchStaticAsset(env, "/host-screen.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
      });
    }
    if (pathname === "/controller" || pathname === "/controller/") {
      const res = await fetchStaticAsset(env, "/host-controller.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
      });
    }
    if (pathname === "/simulator" || pathname === "/simulator/") {
      if (env.ENABLE_SIMULATOR !== "true") {
        return withSecurityHeaders(
          new Response("Simulator is disabled in this environment.", {
            status: 404,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          }),
          url
        );
      }
      const res = await fetchStaticAsset(env, "/simulator.html");
      return withSecurityHeaders(res, url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
      });
    }
    if ((pathname === "/games/translations/" || pathname === "/games/translations") && (method === "GET" || method === "HEAD")) {
      const gameId = url.searchParams.get("id") || "";
      const language = normalizeLanguage(url.searchParams.get("language"));
      const translations = await loadGameTranslations(env, gameId, language);
      return jsonResponse(translations, url, 200, {
        "Cache-Control": "public, max-age=60"
      });
    }
    if (pathname.startsWith("/portal-assets/") && (method === "GET" || method === "HEAD")) {
      const coverKey = pathname.slice("/portal-assets/".length).replace(/^\/+/, "");
      let decodedCoverKey = coverKey;
      try {
        decodedCoverKey = decodeURIComponent(coverKey);
      } catch {
        return withSecurityHeaders(new Response("Bad Request", { status: 400 }), url);
      }
      const coverEntry = PORTAL_ALLOWED_COVERS.get(coverKey) || PORTAL_ALLOWED_COVERS.get(decodedCoverKey);
      if (!coverEntry) {
        return withSecurityHeaders(new Response("Cover Not Found", { status: 404 }), url);
      }
      const coverRes = await fetchPortalUpstream(env, coverEntry.game, coverEntry.url, {
        method: method === "HEAD" ? "HEAD" : "GET",
        cf: { cacheTtl: 86400, cacheEverything: true }
      });
      if (!coverRes.ok) {
        return withSecurityHeaders(new Response("Cover Unavailable", { status: coverRes.status }), url);
      }
      return withSecurityHeaders(coverRes, url, {
        "Content-Type": coverRes.headers.get("Content-Type") || "image/jpeg",
        "Cache-Control": "public, max-age=86400",
        "Content-Encoding": null,
        "Content-Length": null
      });
    }
    if (pathname.startsWith("/games/")) {
      if ((method === "GET" || method === "HEAD") && request.headers.get("Sec-Fetch-Dest") === "document") {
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
      const res = await fetchStaticAsset(env, pathname);
      if (!res.ok) {
        return withSecurityHeaders(
          new Response("Game Asset Not Found", { status: res.status }),
          url
        );
      }
      return withSecurityHeaders(res, url, getGameAssetHeaders(pathname));
    }
    const assetRes = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetRes, url);
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-DsUTgJ/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-DsUTgJ/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  GameRoomDO,
  PlatformStoreDO,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
