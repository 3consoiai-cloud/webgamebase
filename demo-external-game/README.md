# Neon Orb Arena — External GameHub Demo

A self-contained 1–2 player HTML5 Canvas game built to test and demonstrate **GameHub's Cross-Origin Link Games**, **Universal Bridge (`universal-bridge.js`)**, and **Auto-Generated Phone Controller (`universal-controller.html`)**.

## Controls

| Action | Player 1 (Emerald) | Player 2 (Electric Blue) |
| --- | --- | --- |
| Move | `W` `A` `S` `D` | `↑` `←` `↓` `→` |
| Dash / Bump Steal | `Space` | `Enter` |
| Magnet Pulse | `Left Shift` | `Right Shift` |
| Rematch / Reset | `R` | `R` |

The bottom HUD displays every `keydown` / `keyup` event in real time so you can immediately verify that touches on phone controllers trigger genuine keyboard events inside a cross-origin iframe.

## Quick Local Cross-Origin Test

### 1. Start GameHub (default port `8787`)

```powershell
cd e:\AI\Game\webgamebase
npm run dev:local
```

### 2. Serve this Demo Game on a Different Port (`9000`)

In a second terminal:

```powershell
cd e:\AI\Game\webgamebase\demo-external-game
npx --yes http-server . -p 9000 --cors -c-1
```

*(Or `python -m http.server 9000`.)*

### 3. Add the Game in GameHub Admin (`/admin`)

1. Open `http://127.0.0.1:8787/admin` and sign in.
2. Under **Thêm bằng Link (URL)**, enter `http://127.0.0.1:9000/` and click **Kiểm tra & Lấy thông tin** (Probe).
3. GameHub automatically reads `game.json`, fills in metadata & `generated_controller` (`dpad` preset, P1 `WASD + Space`, P2 `Arrows + Enter`), and checks iframe embeddability.
4. Click **Save**.

### 4. Play with Auto-Generated Phone Controllers

- Open `http://127.0.0.1:8787/simulator` (or `/screen` + `/controller`), join a room with 1 or 2 phones, and select **Neon Orb Arena**.
- Touch the auto-generated D-Pad / `DASH` / `PULSE` buttons on each phone and watch the live keycap HUD light up on the TV screen!

## How the 1-Line Bridge Works

In any external web game, add one `<script>` tag pointing to your GameHub host:

```html
<script src="https://<your-gamehub-domain>/bridges/universal-bridge.js"></script>
```

`demo-external-game/index.html` loads `universal-bridge.js` dynamically from the `?hubOrigin=` query parameter injected by GameHub's Screen host (falling back to `http://127.0.0.1:8787/bridges/universal-bridge.js`), so the same file works standalone in a browser tab or cross-origin inside any GameHub host.
