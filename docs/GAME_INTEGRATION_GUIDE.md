# Quy trình làm và gắn game vào GameHub

Tài liệu này dành cho thành viên làm game mới. Mục tiêu là game chạy được trên website mà không cần AirConsole hoặc API realtime bên ngoài. Template có sẵn trong `templates/games/1p` và `templates/games/2p`; hãy copy template tương ứng sang `Games/<game-id>` trước khi bắt đầu. Prompt copy-paste nằm trong [`docs/GAME_PROMPTS.md`](GAME_PROMPTS.md).

## Có cần cài toàn bộ webgamebase không?

Không cần cho việc lập trình gameplay. Thành viên có thể làm game bằng một thư mục template gồm `game.json`, `screen.html`, `controller.html` hoặc `player.html`.

Tuy nhiên cần một trong hai cách sau để test tích hợp:

1. Chạy bản `webgamebase` local.
2. Dùng một môi trường GameHub dev do team cung cấp.

Chỉ khi test room, controller, mất kết nối, vào lại và chơi lại thì mới cần GameHub. Khi upload Admin, chỉ upload thư mục game hoặc file ZIP, không upload toàn bộ source `webgamebase`.

## Ranh giới trách nhiệm

### Người làm game được sửa

```text
Games/<game-id>/**
```

Bao gồm gameplay, giao diện, asset, `game.json`, `screen.html`, `controller.html` hoặc `player.html`.

### Người làm game không được sửa

```text
webgamebase/src/**
webgamebase/public/host-screen.html
webgamebase/public/host-controller.html
webgamebase/public/game-client.js
webgamebase/wrangler.jsonc
```

Đây là phần nền tảng dùng chung: room, WebSocket, heartbeat, mất kết nối, screen, controller và Admin. Chỉ core team được thay đổi phần này.

### Quy trình làm việc hằng ngày

1. Core team cung cấp bản `webgamebase` đã ổn định.
2. Người làm game tạo hoặc sửa `Games/<game-id>`.
3. Chạy `npm run dev:local` để test qua nền tảng dùng chung.
4. Nếu lỗi gameplay, sửa game riêng.
5. Nếu lỗi room/kết nối chung, báo core team; không tự sửa Worker.
6. Khi hoàn tất, chỉ gửi thư mục game hoặc file ZIP cho Admin upload.

Quy trình đơn giản nhất cho team là:

```text
Làm game bằng template
        ↓
Test gameplay độc lập
        ↓
Test tích hợp trên GameHub local/dev
        ↓
Đóng gói thư mục game
        ↓
Upload tại /admin
```

## 1. Chọn loại game

### Game một người

Game chạy trực tiếp trong trình duyệt:

```text
my-game/
├─ game.json
├─ player.html
├─ icon.svg
└─ cover.svg
```

### Game từ hai người trở lên

Trình duyệt chính là màn hình, điện thoại là controller:

```text
my-game/
├─ game.json
├─ screen.html
├─ controller.html
├─ icon.svg
├─ cover.svg
└─ assets/
```

Game multiplayer bắt buộc có `screen.html` và `controller.html`.

## 2. Tạo `game.json`

```json
{
  "id": "my-game-2p",
  "name": "My Game",
  "name_i18n": {
    "en": "My Game",
    "vi": "Game của tôi"
  },
  "description": "A simple browser game.",
  "description_i18n": {
    "en": "A simple browser game.",
    "vi": "Một game trình duyệt đơn giản."
  },
  "author": "Team Name",
  "minPlayers": 2,
  "maxPlayers": 2,
  "orientation": "landscape",
  "accent": "#22d3ee",
  "icon": "icon.svg",
  "background": "cover.svg",
  "tags": ["party", "multiplayer"]
}
```

Quy tắc:

- `id` viết thường, không dấu, không khoảng trắng.
- `minPlayers` và `maxPlayers` phải đúng với luật game.
- Asset dùng đường dẫn tương đối trong thư mục game.
- Không đưa mật khẩu, API key hoặc thông tin bí mật vào game.

## 3. Kết nối multiplayer

Không tự tạo WebSocket và không dùng AirConsole. Luôn dùng cầu nối có sẵn:

```html
<script src="/game-client.js"></script>
```

Trong `screen.html`:

```js
const client = new GameClient({ role: "screen" });
client.ready({ location: "screen" });

client.on("message", ({ from, data }) => {
  if (data?.type === "input") {
    // Cập nhật trạng thái người chơi tương ứng
  }
});

client.on("update", (data) => {
  if (data.device_data == null) {
    // Người chơi mất kết nối hoặc rời phòng
    pauseGame();
    showWaitingForPlayer();
  }
});

client.on("connection_lost", () => {
  pauseGame();
  showWaitingForPlayer();
});
```

Trong `controller.html`:

```js
const client = new GameClient({ role: "controller" });
client.ready({ location: "controller" });

function sendInput(value) {
  client.send(null, { type: "input", value });
}

client.on("connection_lost", () => {
  disableControls();
  showDisconnected();
});
```

Nguyên tắc kiến trúc:

- Screen giữ trạng thái game chính.
- Controller chỉ gửi input.
- Tỉ số, va chạm và điều kiện thắng xử lý ở screen.
- Khi chưa đủ `minPlayers`, game không được bắt đầu.
- Khi thiếu người, game phải dừng và hiển thị trạng thái chờ.
- Khi đủ người lại, reset ván và chạy lại từ đầu.
- Khi nhận `connection_lost`, không để game tiếp tục chạy ngầm.

## 4. Chuẩn trạng thái game

Nên dùng các trạng thái rõ ràng:

```text
waiting → countdown → playing → finished
              ↑          ↓
              └── restart
```

Game phải xử lý được:

- Controller vào phòng.
- Controller rời bằng nút Leave.
- Controller rời bằng nút Back hoặc đóng tab.
- Mất mạng hoặc heartbeat timeout.
- Controller mới vào thay thế.
- Screen đóng.
- Chơi lại sau khi kết thúc.

## 5. Chuẩn giao diện

- Screen responsive cho TV, laptop và màn hình ngang.
- Controller ưu tiên màn hình dọc điện thoại.
- Không phụ thuộc chuột nếu controller là điện thoại.
- Có trạng thái chờ, đếm ngược, đang chơi, thắng/thua và mất kết nối.
- Nút `Chơi lại` chỉ hiển thị sau khi ván kết thúc.
- Không để console error trong Chrome DevTools.

## 6. Test local

Trong project GameHub:

```powershell
npm install
npm run dev:local
```

`dev:local` tự nối các game trong thư mục `Games` ở cùng cấp với project, dựng manifest dev và chạy Worker local. Khi sửa file trong `Games/<game-id>`, chỉ cần refresh trình duyệt; không cần upload lại Admin. Lệnh deploy bình thường không đưa các junction/local games này lên production.

Mở:

```text
http://127.0.0.1:8787/screen
```

Sau đó mở đường dẫn controller theo mã room trên screen. Với game multiplayer, test bằng hai tab hoặc hai điện thoại.

Checklist bắt buộc:

- 0 người: screen ở sảnh.
- 1 người: chưa bắt đầu game.
- Đủ người: game bắt đầu đúng số người.
- Một người Leave: game dừng.
- Một người Back: game dừng.
- Người mới vào lại: game reset và bắt đầu lại.
- Tất cả người chơi thoát: screen về sảnh.
- Kết thúc game: hiện đúng tỉ số và nút chơi lại.
- Reload controller: không tạo người chơi ảo.

## 7. Đóng gói và upload

Chỉ upload thư mục build của game, không upload source project hoặc `node_modules`.

Giới hạn hiện tại:

- Tối đa 25 MB.
- Tối đa 300 file.
- `game.json` phải nằm ở thư mục gốc của gói.

Vào `/admin`, chọn thư mục game hoặc file ZIP, chọn đúng loại kết nối và số người chơi, sau đó upload.

## 8. Không được làm

- Không dùng AirConsole.
- Không tự mở WebSocket riêng.
- Không gọi server realtime bên ngoài.
- Không lưu trạng thái trận đấu quan trọng trên controller.
- Không để game tiếp tục chạy khi thiếu người.
- Không dùng asset hoặc thư viện không có quyền sử dụng.
