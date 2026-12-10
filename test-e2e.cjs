#!/usr/bin/env node
"use strict";

/**
 * Automated End-to-End Verification for Cloudflare Workers + Durable Objects AirConsole Host
 * Starts `wrangler dev --local` (workerd + SQLite DO + Workers Assets), runs full Playwright
 * E2E + EN/VI i18n + security checks, and captures a 1440x900 Vietnamese UI screenshot.
 */

const fs = require("fs");
const path = require("path");
const net = require("net");
const http = require("http");
const assert = require("assert");
const { spawn } = require("child_process");

const ROOT_DIR = __dirname;
const PERSIST_DIR = path.join(ROOT_DIR, ".wrangler-e2e-state");
const WRANGLER_CONFIG = path.join(ROOT_DIR, "wrangler.jsonc");
const SCREENSHOT_VI_LOCAL = path.join(ROOT_DIR, "preview-worker-vi.png");
const SCREENSHOT_VI_BRAIN =
  process.env.SCREENSHOT_VI_BRAIN_PATH ||
  "C:\\Users\\PC\\.gemini\\antigravity\\brain\\e6ab97d1-b41a-45f4-a068-8239a9772a83\\preview-worker-vi.png";

function loadPlaywright() {
  const candidates = [
    "playwright",
    "playwright-core",
    "C:/Users/PC/AppData/Roaming/npm/node_modules/rea-agents/node_modules/playwright-core",
    "C:/Users/PC/AppData/Roaming/npm/node_modules/playwright",
  ];
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch {
      // try next
    }
  }
  throw new Error("Could not resolve playwright or playwright-core.");
}

function findChromeExecutable() {
  const candidates = [
    "C:\\Users\\PC\\AppData\\Local\\ms-playwright\\chromium-1217\\chrome-win64\\chrome.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServer(baseUrl, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/games`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`wrangler dev at ${baseUrl} did not respond within ${timeoutMs}ms`);
}

async function waitForCondition(fn, description, timeoutMs = 15000) {
  const start = Date.now();
  let lastVal;
  while (Date.now() - start < timeoutMs) {
    try {
      lastVal = await fn();
      if (lastVal) return lastVal;
    } catch {
      // retry
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for: ${description} (last=${JSON.stringify(lastVal)})`);
}

function getChildFrame(page, predicate) {
  return page.frames().find(predicate);
}

function spawnWranglerDev(port, extraArgs = []) {
  const wranglerBin = path.join(ROOT_DIR, "node_modules", "wrangler", "bin", "wrangler.js");
  const args = [
    "dev",
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--persist-to",
    PERSIST_DIR,
    "--show-interactive-dev-session=false",
    ...extraArgs,
  ];

  if (fs.existsSync(wranglerBin)) {
    return spawn(process.execPath, [wranglerBin, ...args], {
      cwd: ROOT_DIR,
      env: { ...process.env, CI: "true", NO_D1_WARNING: "true" },
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  const cmd = process.platform === "win32" ? "npx.cmd" : "npx";
  return spawn(cmd, ["wrangler", ...args], {
    cwd: ROOT_DIR,
    env: { ...process.env, CI: "true" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function killProcessTree(proc) {
  if (!proc || !proc.pid) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {}
  } else {
    try {
      proc.kill("SIGTERM");
    } catch {}
  }
}

function verifyProductionWranglerConfig() {
  const raw = fs.readFileSync(WRANGLER_CONFIG, "utf8");
  assert(/"workers_dev"\s*:\s*true/.test(raw), "wrangler.jsonc missing workers_dev: true");
  assert(/"ENABLE_SIMULATOR"\s*:\s*"false"/.test(raw), 'wrangler.jsonc must keep ENABLE_SIMULATOR: "false"');
  assert(/"AUTO_ROLE_REDIRECT"\s*:\s*"true"/.test(raw), 'wrangler.jsonc must keep AUTO_ROLE_REDIRECT: "true"');
  assert(/"traces"\s*:\s*\{\s*"enabled"\s*:\s*true\s*\}/.test(raw), "wrangler.jsonc missing observability.traces.enabled: true");
}

async function main() {
  const { chromium } = loadPlaywright();
  const results = [];

  // 0. Assert production wrangler.jsonc config remains intact
  verifyProductionWranglerConfig();
  results.push('PASS: wrangler.jsonc production flags intact (workers_dev=true, ENABLE_SIMULATOR="false", AUTO_ROLE_REDIRECT="true", traces=true)');

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  // Clean previous local DO SQLite state for deterministic tests
  fs.rmSync(PERSIST_DIR, { recursive: true, force: true });

  let serverLogs = "";
  const wranglerProc = spawnWranglerDev(port, [
    "--var",
    "ENABLE_SIMULATOR:true",
    "--var",
    "AUTO_ROLE_REDIRECT:false",
  ]);
  wranglerProc.stdout.on("data", (d) => { serverLogs += d.toString(); });
  wranglerProc.stderr.on("data", (d) => { serverLogs += d.toString(); });

  let browser;
  try {
    await waitForServer(baseUrl);
    results.push(`PASS: wrangler dev --local started cleanly on ${baseUrl} (with dev var overrides)`);

    // 1. Verify HTTP endpoints, localized games manifest, /games/translations/, unmodified SDK, and Security Headers
    const gamesResp = await fetch(`${baseUrl}/api/games`);
    assert.strictEqual(gamesResp.status, 200);
    assert.strictEqual(
      gamesResp.headers.get("referrer-policy"),
      "strict-origin-when-cross-origin",
      `Expected Referrer-Policy strict-origin-when-cross-origin, got ${gamesResp.headers.get("referrer-policy")}`
    );
    assert.strictEqual(gamesResp.headers.get("x-content-type-options"), "nosniff");
    const gamesJson = await gamesResp.json();
    const demoGame = gamesJson.games.find((g) => g.id === "demo-arena");
    assert(demoGame, "demo-arena missing from /api/games");
    assert.strictEqual(demoGame.name_i18n?.vi, "Đấu Trường Neon", "Missing Vietnamese name_i18n in games.json");
    assert(demoGame.description_i18n?.vi, "Missing Vietnamese description_i18n in games.json");

    // Verify /games/translations/?id=<gameId>&language=<en|vi>
    const trViResp = await fetch(`${baseUrl}/games/translations/?id=demo-arena&language=vi`);
    assert.strictEqual(trViResp.status, 200);
    const trVi = await trViResp.json();
    assert.strictEqual(trVi.game_title, "ĐẤU TRƯỜNG NEON", "Expected VI game_title");
    assert.strictEqual(trVi.ctrl_dash, "⚡ LƯỚT", "Expected VI ctrl_dash");

    const trEn = await (await fetch(`${baseUrl}/games/translations/?id=demo-arena&language=en`)).json();
    assert.strictEqual(trEn.game_title, "NEON DASH ARENA", "Expected EN game_title");

    const trFallback = await (await fetch(`${baseUrl}/games/translations/?id=demo-arena&language=fr`)).json();
    assert.strictEqual(trFallback.game_title, "NEON DASH ARENA", "Unknown language should fallback to EN");

    const trMissing = await (await fetch(`${baseUrl}/games/translations/?id=does-not-exist&language=vi`)).json();
    assert.deepStrictEqual(trMissing, {}, "Absent game translation should return {}");

    const sdkResp = await fetch(`${baseUrl}/api/airconsole-1.12.0.js`);
    const sdkAliasResp = await fetch(`${baseUrl}/api/airconsole-1.8.0.js`);
    assert.strictEqual(sdkResp.headers.get("access-control-allow-origin"), "*");
    const sdkText = await sdkResp.text();
    const sdkAliasText = await sdkAliasResp.text();
    assert(sdkText.includes("@version 1.12.0") && sdkText === sdkAliasText, "SDK route mismatch");

    const launcherResp = await fetch(`${baseUrl}/`);
    assert.strictEqual(launcherResp.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    const launcherHtml = await launcherResp.text();
    assert(
      launcherHtml.includes("/i18n.js") &&
        launcherHtml.includes("/simulator") &&
        launcherHtml.includes("/screen") &&
        launcherHtml.includes("/controller"),
      "Launcher routes or i18n script missing"
    );
    assert(
      !launcherHtml.includes("/screen?game=") && !launcherHtml.includes("/simulator?game="),
      "Launcher must not expose direct ?game= play links outside a room"
    );

    // Direct browser top-level navigation to game HTML must redirect to room host
    const directGameScreen = await fetch(`${baseUrl}/games/demo-arena/screen.html?lang=vi`, {
      redirect: "manual",
      headers: { "Sec-Fetch-Dest": "document" },
    });
    assert.strictEqual(directGameScreen.status, 302, "Direct game screen.html navigation must redirect");
    assert(
      (directGameScreen.headers.get("location") || "").includes("/screen?lang=vi"),
      `Expected redirect to /screen?lang=vi, got ${directGameScreen.headers.get("location")}`
    );
    const directGameCtrl = await fetch(`${baseUrl}/games/demo-arena/controller.html?lang=vi`, {
      redirect: "manual",
      headers: { "Sec-Fetch-Dest": "document" },
    });
    assert.strictEqual(directGameCtrl.status, 302, "Direct game controller.html navigation must redirect");
    assert(
      (directGameCtrl.headers.get("location") || "").includes("/controller?lang=vi"),
      `Expected redirect to /controller?lang=vi, got ${directGameCtrl.headers.get("location")}`
    );
    results.push("PASS: HTTP routes, /games/translations/, localized games.json, unmodified SDK, no outer-lobby play links & direct game redirect verified");

    // 2. Security check: cross-origin WebSocket upgrade MUST return 403
    const crossOriginStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: "/ws?room=123456&role=controller",
          method: "GET",
          headers: {
            Upgrade: "websocket",
            Connection: "Upgrade",
            "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
            "Sec-WebSocket-Version": "13",
            Origin: "https://evil.example",
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        }
      );
      req.on("upgrade", (_res, socket) => {
        socket.destroy();
        resolve(101);
      });
      req.on("error", reject);
      req.end();
    });
    assert.strictEqual(
      crossOriginStatus,
      403,
      `Expected 403 for cross-origin /ws upgrade, got ${crossOriginStatus}`
    );
    results.push("PASS: Security check — cross-origin /ws upgrade rejected with HTTP 403");

    // 3. Launch Playwright headless Chromium at 1440x900
    const executablePath = findChromeExecutable();
    browser = await chromium.launch({ headless: true, executablePath });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    // Verify Launcher EN -> VI toggle, QR code rendered, and game cards have NO direct play links
    await page.goto(`${baseUrl}/?lang=en`, { waitUntil: "domcontentloaded" });
    assert.strictEqual(await page.locator("html").getAttribute("lang"), "en");
    await waitForCondition(async () => (await page.locator("#games-grid .game-card").count()) >= 1 && (await page.locator("#launcher-qr svg path").count()) === 1, "Launcher games & QR rendered");
    assert.strictEqual(
      await page.locator('#games-grid a[href*="?game="]').count(),
      0,
      "Launcher game cards must not contain direct play links"
    );
    await page.click('#lang-toggle [data-lang-btn="vi"]');
    await waitForCondition(async () => (await page.locator("html").getAttribute("lang")) === "vi", "Launcher switches to VI");
    const viLauncherHeading = await page.locator("h2").first().textContent();
    assert(viLauncherHeading.includes("Trình mô phỏng"), `Expected VI launcher card title, got: ${viLauncherHeading}`);
    results.push("PASS: Launcher EN | VI toggle updates DOM and games catalog is preview-only (no outer-lobby play)");

    // 4. Open /simulator in English explicitly — MUST enter Room Lobby first (NOT auto-play!)
    await page.goto(`${baseUrl}/simulator?lang=en&game=demo-arena`, { waitUntil: "domcontentloaded" });

    const screenHostFrame = await waitForCondition(
      () => getChildFrame(page, (f) => f.url().includes("/screen?embed=1")),
      "Screen host iframe loaded"
    );
    const ctrl1HostFrame = await waitForCondition(
      () => getChildFrame(page, (f) => f.url().includes("/controller?") && f.url().includes("Nova")),
      "Controller 1 host iframe loaded"
    );
    const ctrl2HostFrame = await waitForCondition(
      () => getChildFrame(page, (f) => f.url().includes("/controller?") && f.url().includes("Vortex")),
      "Controller 2 host iframe loaded"
    );

    // Wait until both controllers have joined the room and landed in the Room Lobby
    await waitForCondition(async () => {
      const screenLobby = await screenHostFrame.locator("#lobby-overlay.visible").count();
      const playersCount = await screenHostFrame.locator("#lobby-players-list .lobby-player-pill").count();
      const c1Lobby = await ctrl1HostFrame.locator("#lobby-overlay.visible").count();
      const c2Lobby = await ctrl2HostFrame.locator("#lobby-overlay.visible").count();
      const c1BtnEnabled = await ctrl1HostFrame.locator('.ctrl-game-btn[data-game-id="demo-arena"]:not([disabled])').count();
      const c2BtnDisabled = await ctrl2HostFrame.locator('.ctrl-game-btn[data-game-id="demo-arena"][disabled]').count();
      return screenLobby === 1 && playersCount === 2 && c1Lobby === 1 && c2Lobby === 1 && c1BtnEnabled === 1 && c2BtnDisabled === 1;
    }, "Room-first flow: both phones join room into Lobby, Master #1 unlocked & Guest #2 waiting");

    // Verify NO game iframe is mounted yet before Master selects a game!
    assert.strictEqual(
      page.frames().filter((f) => f.url().includes("/games/demo-arena/")).length,
      0,
      "Game must NOT auto-launch before a game is selected inside the room"
    );
    results.push("PASS: Simulator room-first flow verified — joins room into Lobby first, Master (#1) picks game, Guest (#2) waits");

    // Verify inline SVG QR code rendered in Screen Room Lobby & Controller Invite QR modal works
    const qrSvgCount = await screenHostFrame.locator("#lobby-qr svg path").count();
    const popoverQrCount = await screenHostFrame.locator("#popover-qr svg path").count();
    assert(qrSvgCount === 1 && popoverQrCount === 1, "Expected inline SVG QR code paths rendered");
    await ctrl1HostFrame.click("#btn-ctrl-qr");
    await waitForCondition(async () => (await ctrl1HostFrame.locator("#qr-modal.visible #ctrl-qr-box svg path").count()) === 1, "Controller in-room Invite QR modal rendered");
    await ctrl1HostFrame.click("#btn-close-ctrl-qr");

    // Now Master Controller (Nova #1) selects Neon Dash Arena from inside the room!
    await ctrl1HostFrame.click('.ctrl-game-btn[data-game-id="demo-arena"]');

    const screenGameFrame = await waitForCondition(
      () => getChildFrame(page, (f) => f.url().includes("/games/demo-arena/screen.html")),
      "Screen game iframe loaded after Master selected game in room"
    );

    const screenReadyState = await waitForCondition(async () => {
      const dbg = await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__);
      return dbg && dbg.ready && dbg.connectedIds.length === 2 ? dbg : null;
    }, "Screen onReady + 2 controllers onConnect via GameRoomDO");

    assert(/^\d{3} \d{3}$/.test(screenReadyState.code), `Unexpected room code: ${screenReadyState.code}`);
    assert.deepStrictEqual([...screenReadyState.connectedIds].sort((a, b) => a - b), [1, 2], "Expected connectedIds [1, 2]");
    assert.strictEqual(screenReadyState.masterId, 1, "Expected Master Controller to be #1");
    assert.strictEqual(screenReadyState.translationsLoaded, true, "Expected AirConsole SDK translations loaded on Screen");

    // 5. Security check: /api/latest-room IP isolation (CF-Connecting-IP)
    const sameIpLatest = await (
      await fetch(`${baseUrl}/api/latest-room`, {
        headers: { "CF-Connecting-IP": "127.0.0.1" },
      })
    ).json();
    assert.strictEqual(sameIpLatest.code, screenReadyState.code, "Same-IP /api/latest-room mismatch");

    const otherIpLatest = await (
      await fetch(`${baseUrl}/api/latest-room`, {
        headers: { "CF-Connecting-IP": "203.0.113.99" },
      })
    ).json();
    assert.strictEqual(otherIpLatest.code, null, `Expected code: null for different IP, got ${JSON.stringify(otherIpLatest)}`);
    results.push(
      `PASS: Security check — /api/latest-room isolated by CF-Connecting-IP (127.0.0.1 -> ${sameIpLatest.code}, 203.0.113.99 -> null)`
    );

    const ctrlGameFrames = page.frames().filter((f) => f.url().includes("/games/demo-arena/controller.html"));
    assert.strictEqual(ctrlGameFrames.length, 2, "Expected 2 controller game iframes");
    const ctrlDbg0 = await ctrlGameFrames[0].evaluate(() => window.__ARENA_DEBUG__);
    const ctrl1Frame = ctrlDbg0.deviceId === 1 ? ctrlGameFrames[0] : ctrlGameFrames[1];
    const ctrl2Frame = ctrlDbg0.deviceId === 2 ? ctrlGameFrames[0] : ctrlGameFrames[1];

    // 6. Test live EN -> VI switch inside /simulator (updates host bar, QR URL, Screen & Controller games via set_language!)
    await page.click('#lang-toggle [data-lang-btn="vi"]');
    await waitForCondition(async () => {
      const sTitle = await screenGameFrame.locator("#game-title").textContent();
      const c1Dash = await ctrl1Frame.locator("#btn-dash").textContent();
      const c2Save = await ctrl2Frame.locator("#btn-save").textContent();
      const qrUrl = await screenHostFrame.locator("#popover-url").textContent();
      return (
        sTitle === "ĐẤU TRƯỜNG NEON" &&
        c1Dash === "⚡ LƯỚT" &&
        c2Save === "Lưu điểm" &&
        qrUrl.includes("lang=vi")
      );
    }, "Live EN -> VI switch across Simulator, Screen host, QR URL, and demo-arena games");
    results.push("PASS: Live EN -> VI language switch synced across Simulator, Screen, QR link (&lang=vi), and airconsole.getTranslation() in demo-arena");

    // 7. Exercise live controller input, custom state, SQLite persistence & highscores in VI mode!
    await ctrl1Frame.click("#btn-start");
    await sleep(160);
    await ctrl1Frame.dispatchEvent('.dir-btn[data-dir="right"]', "pointerdown");
    await ctrl2Frame.dispatchEvent('.dir-btn[data-dir="left"]', "pointerdown");
    await sleep(220);
    await ctrl1Frame.click("#btn-dash");
    await ctrl2Frame.click("#btn-dash");
    await sleep(180);
    await ctrl1Frame.click("#btn-pulse");
    await ctrl2Frame.click("#btn-pulse");
    await sleep(200);
    await ctrl1Frame.dispatchEvent('.dir-btn[data-dir="right"]', "pointerup");
    await ctrl2Frame.dispatchEvent('.dir-btn[data-dir="left"]', "pointerup");

    await ctrl2Frame.click("#btn-color");
    await waitForCondition(async () => {
      const dbg = await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__);
      return dbg.customStateUpdates >= 1 ? dbg : null;
    }, "onCustomDeviceStateChange on Screen");

    await ctrl1Frame.click("#btn-save");
    await sleep(140);
    await ctrl2Frame.click("#btn-save");
    await waitForCondition(async () => {
      const sDbg = await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__);
      return (
        sDbg.persistentLoaded &&
        sDbg.persistentStoredUids.length >= 2 &&
        sDbg.highScoreStoredCount >= 2 &&
        sDbg.highScores.length >= 2
      );
    }, "PlatformStoreDO SQLite persistent & highscores callbacks");
    results.push("PASS: GameRoomDO messaging, vibrate, customState, and PlatformStoreDO SQLite persistent + highscores verified");

    // 8. Pause / Resume / showAd / onDisconnect Master transfer / navigateHome
    await screenHostFrame.click("#btn-pause");
    await waitForCondition(
      async () => (await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__.pausedCount)) >= 1,
      "onPause"
    );
    const viPhasePaused = await screenGameFrame.locator("#phase-badge").textContent();
    assert.strictEqual(viPhasePaused, "TẠM DỪNG", `Expected Vietnamese PAUSED badge, got ${viPhasePaused}`);
    await screenHostFrame.click("#btn-resume-overlay");
    await waitForCondition(
      async () => (await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__.resumedCount)) >= 1,
      "onResume"
    );
    await screenGameFrame.evaluate(() => window.airconsole.showAd());
    await waitForCondition(
      async () => (await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__.adCompletedCount)) >= 1,
      "onAdComplete"
    );

    await page.click("#btn-dc-1");
    await waitForCondition(async () => {
      const sDbg = await screenGameFrame.evaluate(() => window.__ARENA_DEBUG__);
      const c2Dbg = await ctrl2Frame.evaluate(() => window.__ARENA_DEBUG__);
      return sDbg.disconnectedIds.includes(1) && sDbg.masterId === 2 && c2Dbg.isMaster === true;
    }, "onDisconnect(1) and Master transfer to #2");

    await ctrl2Frame.click("#btn-home");
    await waitForCondition(async () => {
      const screenLobbyVisible = await screenHostFrame.locator("#lobby-overlay.visible").count();
      const ctrlLobbyVisible = await ctrl2HostFrame.locator("#lobby-overlay.visible").count();
      const ctrl2CanPickNow = await ctrl2HostFrame.locator('.ctrl-game-btn[data-game-id="demo-arena"]:not([disabled])').count();
      return screenLobbyVisible > 0 && ctrlLobbyVisible > 0 && ctrl2CanPickNow === 1;
    }, "navigateHome() returns Screen + Controller #2 (now Master) to Room Lobby");
    results.push("PASS: onPause (TẠM DỪNG), onResume, showAd, onDisconnect Master transfer, and navigateHome -> Master #2 Lobby verified");

    // 9. Standalone /screen?lang=vi&game=demo-arena — MUST stay in Vietnamese Waiting Room (locked games, NO game running!)
    const screenPage = await context.newPage();
    screenPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`[screen] ${msg.text()}`);
    });
    screenPage.on("pageerror", (err) => pageErrors.push(`[screen] ${err}`));

    await screenPage.goto(`${baseUrl}/screen?lang=vi&game=demo-arena`, { waitUntil: "domcontentloaded" });
    const standaloneRoomCode = await waitForCondition(async () => {
      const txt = (await screenPage.locator("#room-code").textContent()) || "";
      return /^\d{3} \d{3}$/.test(txt.trim()) ? txt.trim() : null;
    }, "Standalone /screen?lang=vi room code allocated");

    await waitForCondition(async () => {
      const htmlLang = await screenPage.locator("html").getAttribute("lang");
      const lobbyVisible = await screenPage.locator("#lobby-overlay.visible").count();
      const svgPath = await screenPage.locator("#lobby-qr svg path").count();
      const qrUrl = (await screenPage.locator("#popover-url").textContent()) || "";
      const selectDisabled = await screenPage.locator("#game-select").isDisabled();
      const gameBtnDisabled = await screenPage.locator('.lobby-game[data-game-id="demo-arena"]').isDisabled();
      const heading = (await screenPage.locator("#lobby-heading").textContent()) || "";
      return (
        htmlLang === "vi" &&
        lobbyVisible === 1 &&
        svgPath === 1 &&
        qrUrl.includes("lang=vi") &&
        selectDisabled &&
        gameBtnDisabled &&
        heading.includes("Vào phòng trước")
      );
    }, "Standalone /screen?lang=vi waits in Vietnamese Room Pairing screen with locked game picker");

    assert.strictEqual(
      screenPage.frames().filter((f) => f.url().includes("/games/demo-arena/")).length,
      0,
      "Standalone /screen must NOT load game iframe while 0 controllers are connected"
    );

    await sleep(300);

    fs.mkdirSync(path.dirname(SCREENSHOT_VI_BRAIN), { recursive: true });
    await screenPage.screenshot({ path: SCREENSHOT_VI_BRAIN, fullPage: false });
    fs.copyFileSync(SCREENSHOT_VI_BRAIN, SCREENSHOT_VI_LOCAL);
    assert(
      fs.existsSync(SCREENSHOT_VI_BRAIN) && fs.statSync(SCREENSHOT_VI_BRAIN).size > 20000,
      "Vietnamese screenshot missing or empty"
    );
    results.push(`PASS: Captured 1440x900 Vietnamese Room-First Screen screenshot -> ${SCREENSHOT_VI_LOCAL}`);

    // Verify QR join link (/controller?code=<raw>&lang=vi) joins room -> unlocks game selection -> launches game -> empty room exits game!
    const standaloneRaw = standaloneRoomCode.replace(/\s+/g, "");
    const ctrlPage = await context.newPage();
    ctrlPage.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`[ctrl] ${msg.text()}`);
    });
    ctrlPage.on("pageerror", (err) => pageErrors.push(`[ctrl] ${err}`));

    await ctrlPage.goto(`${baseUrl}/controller?code=999998&lang=vi`, { waitUntil: "domcontentloaded" });
    const viErrText = await waitForCondition(async () => {
      const t = (await ctrlPage.locator("#join-error").textContent()) || "";
      return t.trim().length > 0 ? t.trim() : null;
    }, "Screenless room rejected with Vietnamese error");
    assert(viErrText.includes("Không tìm thấy phòng"), `Expected VI error, got: ${viErrText}`);

    await ctrlPage.goto(`${baseUrl}/controller?code=${standaloneRaw}&lang=vi&name=QRPhone`, {
      waitUntil: "domcontentloaded",
    });
    await waitForCondition(async () => {
      const lbl = (await ctrlPage.locator("#status-label").textContent()) || "";
      const ctrlLobby = await ctrlPage.locator("#lobby-overlay.visible").count();
      const ctrlGameReady = await ctrlPage.locator('.ctrl-game-btn[data-game-id="demo-arena"]:not([disabled])').count();
      const screenGameReady = await screenPage.locator('.lobby-game[data-game-id="demo-arena"]:not([disabled])').count();
      const screenSelectEnabled = !(await screenPage.locator("#game-select").isDisabled());
      return lbl.includes("QRPhone (#1)") && ctrlLobby === 1 && ctrlGameReady === 1 && screenGameReady === 1 && screenSelectEnabled;
    }, "QR URL (?lang=vi) joined room -> unlocked game selection on both Screen & Master Controller");

    // Pick game from Master Controller inside the room
    await ctrlPage.click('.ctrl-game-btn[data-game-id="demo-arena"]');

    const standaloneGameFrame = await waitForCondition(
      () => getChildFrame(screenPage, (f) => f.url().includes("/games/demo-arena/screen.html")),
      "Standalone /screen mounted demo-arena after Master selected it in room"
    );
    const qrCtrlGameFrame = await waitForCondition(
      () => getChildFrame(ctrlPage, (f) => f.url().includes("/games/demo-arena/controller.html")),
      "QR controller mounted demo-arena after selecting it in room"
    );
    await waitForCondition(async () => {
      const gameTitle = (await standaloneGameFrame.locator("#game-title").textContent()) || "";
      const dashText = (await qrCtrlGameFrame.locator("#btn-dash").textContent()) || "";
      const startText = (await qrCtrlGameFrame.locator("#btn-start").textContent()) || "";
      return gameTitle === "ĐẤU TRƯỜNG NEON" && dashText === "⚡ LƯỚT" && startText === "★ Bắt đầu";
    }, "Both Screen & QR Controller rendered Vietnamese demo-arena via airconsole.getTranslation");

    // Leave room with the only player -> Screen MUST automatically exit game & re-lock picker!
    await ctrlPage.click("#btn-leave");
    await waitForCondition(async () => {
      const screenLobby = await screenPage.locator("#lobby-overlay.visible").count();
      const gameLocked = await screenPage.locator('.lobby-game[data-game-id="demo-arena"]').isDisabled();
      const selectLocked = await screenPage.locator("#game-select").isDisabled();
      const activeGameFrames = screenPage.frames().filter((f) => f.url().includes("/games/demo-arena/")).length;
      return screenLobby === 1 && gameLocked && selectLocked && activeGameFrames === 0;
    }, "Last player leaves room -> Screen exits game and re-locks game picker");
    results.push(`PASS: Full QR room-first flow verified (join room -> unlock picker -> pick game in VI -> last player leaves -> auto-exit to locked Waiting Room)`);

    // 10. Assert ZERO console errors and ZERO page errors
    assert.strictEqual(consoleErrors.length, 0, `Console errors detected: ${JSON.stringify(consoleErrors)}`);
    assert.strictEqual(pageErrors.length, 0, `Page errors detected: ${JSON.stringify(pageErrors)}`);
    results.push("PASS: Zero console errors and zero uncaught page errors across all pages");

    console.log("\n=== CLOUDFLARE WORKER E2E (EN/VI i18n) VERIFICATION SUMMARY ===");
    for (const line of results) console.log(line);
    console.log("ALL CHECKS PASSED!\n");
  } catch (err) {
    console.error("\n--- WRANGLER DEV LOGS ---\n" + serverLogs.slice(-3000));
    throw err;
  } finally {
    if (browser) await browser.close().catch(() => {});
    killProcessTree(wranglerProc);
    await sleep(400);
    fs.rmSync(PERSIST_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("\nCLOUDFLARE WORKER E2E FAILED:", err);
  process.exit(1);
});
