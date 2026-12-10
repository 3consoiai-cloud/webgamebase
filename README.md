# AirConsole-Compatible Host on Cloudflare Workers + Durable Objects

Host self-contained HTML5 / Unity WebGL games built against the **unmodified `airconsole-1.12.0.js` SDK** globally on **Cloudflare Workers + SQLite-backed Durable Objects** — works on **both Cloudflare Workers Free and Paid plans** with zero external D1/KV/Redis setup, with full **English (`en`) & Vietnamese (`vi`)** multilingual support.

---

## Architecture / Kiến trúc

- **Workers Static Assets (`public/`)**: Serves host shells (`/`, `/screen`, `/controller`, `/simulator`), shared `public/i18n.js` (`EN | VI`), the unmodified `/api/airconsole-1.12.0.js` SDK, `public/api/games.json`, and all games under `public/games/<id>/` (with `.wasm`, `.gz`, `.br` headers for Unity WebGL).
- **`GameRoomDO` (SQLite Durable Object, 1 instance per 6-digit room)**: Uses the **WebSocket Hibernation API** (`acceptWebSocket`, `setWebSocketAutoResponse("ping", "pong")`) and DO storage to bridge Screen + Controllers with full `airconsole-1.12.0.js` IPC parity (including native `translation: true` / `getTranslation` and live `set_language` switching), per-socket rate limiting, and 256 KiB payload limits.
- **`PlatformStoreDO` (Singleton SQLite Durable Object)**: Persists `persistent_data`, `highscores`, and `ip_rooms` (isolated strictly per `CF-Connecting-IP` with 2-hour expiration so different households never see each other's room codes).
- **Zero-Dependency Inline SVG QR Code**: `/screen` renders a scannable SVG QR Code pointing to `https://<your-domain>/controller?code=<rawCode>&lang=<en|vi>` so phones auto-fill, match the Screen language, and join immediately.
- **Room-First Flow / Luồng vào phòng rồi mới chọn game**:
  1. Opening `/` (Launcher) displays installed games as a read-only catalog — games cannot be launched outside a room, and direct top-level navigation to `/games/<id>/screen.html` or `controller.html` redirects to `/screen` or `/controller`.
  2. Creating a room on `/screen` always starts in the **Waiting Room (`currentGame = null`)** with Room Code + QR Code; game selection is locked on both UI and `GameRoomDO` (`NO_PLAYERS_IN_ROOM`) until at least 1 controller joins.
  3. Once players join the room, game selection unlocks on the Screen and on the **Master Controller (`#1`)** (non-master controllers see the room roster and wait for the Master to pick a game).
  4. Returning via `navigateHome()` / **Room Lobby** returns everyone in the room to the in-room game picker; if the last controller leaves, `GameRoomDO` automatically exits the game back to the locked Waiting Room.

---

## Multilingual Support (`EN` / `VI`) / Hỗ trợ Đa ngôn ngữ

### Language Resolution / Thứ tự xác định ngôn ngữ
1. URL query parameter `?lang=vi` or `?lang=en` (persisted automatically to `localStorage['ac_lang']`).
2. Saved preference in `localStorage['ac_lang']`.
3. Browser `navigator.language` (`vi*` → `vi`, otherwise `en`).

Every host page (`/`, `/screen`, `/controller`, `/simulator`) includes an **`EN | VI`** toggle pill in the top bar. Switching language on `/screen` or `/controller`:
- Translates all host UI elements and `<html lang="en|vi">` immediately.
- Updates the pairing QR link (`?code=<raw>&lang=<en|vi>`).
- Sends `{ type: "set_language", language }` over `/ws` to `GameRoomDO`, which updates `devices[id].language`, loads `public/games/<gameId>/translation.json`, and sends `{ type: "language_changed", language, translations }` so the active game iframe refreshes cleanly.

### Game Translation API / API Dịch cho Game
- `GET /games/translations/?id=<gameId>&language=<en|vi>` serves the flattened key-value translation map for `<gameId>` from `public/games/<gameId>/translation.json` (falls back to `en` for unknown languages; returns `{}` if absent).
- Games using `new AirConsole({ translation: true })` automatically receive `translations` in `ready` so unmodified `airconsole.getTranslation(key, values)` and `[data-translation]` elements work out of the box.

---

## Quick Start (Local Development) / Chạy thử Local

```bash
# Run these commands from the project root
npm install
npm run dev
```

`wrangler.jsonc` ships with **production-safe defaults** (`ENABLE_SIMULATOR: "false"`, `AUTO_ROLE_REDIRECT: "true"`, `workers_dev: true`). To enable `/simulator` and the Launcher locally during development:

```bash
npx wrangler dev --var ENABLE_SIMULATOR:true --var AUTO_ROLE_REDIRECT:false
```

- **Launcher (EN / VI)**: `http://localhost:8787/?lang=vi`
- **Simulator (1 Screen + 2 Phones)**: `http://localhost:8787/simulator?lang=vi`
- **Standalone TV/PC Screen (with QR Code)**: `http://localhost:8787/screen?lang=vi`
- **Phone Controller**: `http://localhost:8787/controller?lang=vi`

---

## Deploy to Cloudflare Workers / Triển khai lên Cloudflare

### 1. Authenticate Wrangler / Đăng nhập Cloudflare

```bash
npx wrangler login
```

### 2. Dry-Run & Deploy / Kiểm tra & Triển khai

```bash
npm run build:games && npx wrangler deploy --dry-run
npm run deploy
```

`predeploy` rebuilds `public/api/games.json` and uploads both the Worker + SQLite Durable Objects migrations (`v1`) + static assets automatically.

### 3. Attach a Custom Domain / Gắn tên miền riêng (e.g. `game.yourdomain.com`)

**Option A — Cloudflare Dashboard (Khuyên dùng):**
1. Open **Cloudflare Dashboard → Workers & Pages → `airconsole-host` → Settings → Domains & Routes**.
2. Click **Add → Custom Domain**, enter `game.yourdomain.com`, and save.

**Option B — Directly in `wrangler.jsonc`:**
Uncomment the `routes` block in `wrangler.jsonc`:
```jsonc
"routes": [
  { "pattern": "game.yourdomain.com", "custom_domain": true }
]
```
Then run `npm run deploy`.

---

## Environment Flags / Biến môi trường (`wrangler.jsonc`)

| Variable | Current (`wrangler.jsonc`) | Dev Override | Purpose / Tác dụng |
|---|---|---|---|
| `ENABLE_SIMULATOR` | `"false"` | `"true"` | Disables `/simulator` (`404`) in public production. |
| `AUTO_ROLE_REDIRECT` | `"true"` | `"false"` | Visiting `/` automatically redirects phones → `/controller` and desktop/TV → `/screen` (preserving `?lang=`). |
| `ALLOWED_ORIGINS` | `""` | `""` | WebSocket `/ws` `Origin` allowlist (always allows same-origin; rejects cross-site origins with `403`). |
| `MAX_CONTROLLERS` | `"16"` | `"16"` | Maximum simultaneous controllers per room. |
| `MSG_RATE_LIMIT_PER_SEC` | `"30"` | `"30"` | Per-socket sliding-window rate limit for `sdk_message`. |

> **Important Security Note (`Referrer-Policy`)**: The Worker serves `Referrer-Policy: strict-origin-when-cross-origin` (never `no-referrer`) because unmodified `airconsole-1.12.0.js` inspects `document.referrer`.

---

## Adding New Multilingual Games / Thêm game hỗ trợ đa ngôn ngữ

1. Create `public/games/<game-id>/` with:
   - `screen.html` & `controller.html` initializing `new AirConsole({ translation: true })` and using `airconsole.getTranslation("key", { param: "value" })` or `<span data-translation="key">`.
   - `translation.json`:
     ```json
     {
       "en": {
         "start_btn": "Start Game",
         "welcome": "Hello %name%!"
       },
       "vi": {
         "start_btn": "Bắt đầu chơi",
         "welcome": "Xin chào %name%!"
       }
     }
     ```
   - `game.json` with optional `name_i18n` and `description_i18n`:
     ```json
     {
       "name": "My Party Game",
       "name_i18n": { "en": "My Party Game", "vi": "Trò Chơi Nhóm" },
       "description": "Fun local multiplayer.",
       "description_i18n": { "en": "Fun local multiplayer.", "vi": "Chơi nhiều người vui nhộn." }
     }
     ```
2. Run `npm run build:games` (or `npm run deploy`, which runs it automatically).

---

## Admin Uploads / Upload game bằng trang Admin

Admin-uploaded games are stored in a private R2 bucket and catalog metadata is stored in the existing SQLite `PlatformStoreDO`. The admin page is available at `/admin`. It accepts a built game folder (not the source project) containing `game.json`, `screen.html`, and `controller.html` at its root. Limits: 25 MB total and 300 files per game.

### One-time Cloudflare setup

1. Create the R2 bucket before the next GitHub build:

   ```powershell
   npx.cmd wrangler login
   npx.cmd wrangler r2 bucket create airconsole-game-uploads
   ```

   The bucket name must match `wrangler.jsonc`.

2. Deploy the current project from GitHub (or run `npm.cmd run deploy` locally).
3. Set a long, unique admin password as a Worker secret. The current deployed Worker is named `webgamebase`:

   ```powershell
   npx.cmd wrangler secret put ADMIN_PASSWORD --name webgamebase
   ```

   If the Worker was renamed, use its current name. Do not put the password in GitHub or `wrangler.jsonc`.

### Upload the sample Snake game

1. Open `https://<your-worker>.workers.dev/admin` and sign in with the secret set above.
2. Select the `game-projects/snake-solo/` folder.
3. Choose **Giải đố & Casual**, **Offline / chơi đơn**, and 1–1 players, then select **Upload và lưu game**.
4. Open `/screen?lang=vi`, connect one phone, and select **Rắn Săn Mồi**.

The offline label means the game itself has no online matchmaking; the host website and room connection still require Internet. Uploaded HTML/JavaScript is executable on the site, so only upload game builds from sources you trust. R2 includes a monthly free allowance; monitor usage if you add large games or receive substantial traffic: [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/).

---

## End-to-End Automated Verification / Kiểm thử tự động

```bash
npm run test:e2e
```

Starts `wrangler dev --local` with dev overrides (`ENABLE_SIMULATOR:true`, `AUTO_ROLE_REDIRECT:false`) and verifies:
- Production `wrangler.jsonc` settings (`workers_dev: true`, `ENABLE_SIMULATOR: "false"`, `AUTO_ROLE_REDIRECT: "true"`, `observability.traces.enabled: true`)
- Full unmodified `airconsole-1.12.0.js` lifecycle + SQLite persistence in `PlatformStoreDO`
- EN/VI host switching, `/games/translations/?id=demo-arena&language=vi`, and native `airconsole.getTranslation(...)` rendering Vietnamese inside `demo-arena`
- Security checks: cross-origin `/ws` (`403`), `CF-Connecting-IP` room isolation, and `Referrer-Policy: strict-origin-when-cross-origin`
- Captures `1440x900` Vietnamese UI screenshot (`preview-worker-vi.png`) with 0 console/page errors
