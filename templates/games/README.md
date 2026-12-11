# Game Template Contract

Đây là tài liệu duy nhất cần đọc khi tạo game mới từ template. Không cần đọc toàn bộ `webgamebase`.

## Chọn template

```text
1 người  → templates/games/1p
2+ người → templates/games/2p
```

Copy template sang:

```text
Games/<game-id>/
```

Chỉ sửa các file trong thư mục game mới.

## File bắt buộc

### Game 1 người

```text
game.json
player.html
```

### Game multiplayer

```text
game.json
screen.html
controller.html
```

## Kết nối multiplayer

Không tạo WebSocket riêng. Luôn nạp cầu nối:

```html
<script src="/game-client.js"></script>
```

Screen:

```js
const client = new GameClient({ role: "screen" });
client.ready({ location: "screen" });
```

Controller:

```js
const client = new GameClient({ role: "controller" });
client.ready({ location: "controller" });
```

## API cần dùng

Gửi input từ controller:

```js
client.send(null, {
  type: "input",
  value: 123
});
```

Nhận input ở screen:

```js
client.on("message", ({ from, data }) => {
  if (data?.type !== "input") return;
  // Xử lý data.value cho người chơi from
});
```

Nhận controller vào/sửa trạng thái:

```js
client.on("ready", (data) => {
  // data.device_id: ID của controller hiện tại
  // data.devices: danh sách controller trong room
});

client.on("update", (data) => {
  if (data.device_data == null) {
    // Controller rời phòng hoặc mất kết nối
  }
});
```

Nhận server kết luận mất kết nối:

```js
client.on("connection_lost", ({ device_id, reason }) => {
  // Dừng game, hiện trạng thái chờ hoặc mất kết nối
});
```

## Luật lifecycle

Game multiplayer phải có các trạng thái:

```text
waiting → countdown → playing → finished
              ↑          ↓
              └── restart
```

Quy tắc bắt buộc:

- Chưa đủ `minPlayers`: không bắt đầu.
- Đủ người: bắt đầu countdown rồi mới chơi.
- Một người rời/mất kết nối: dừng game.
- Người mới vào đủ số lượng: reset và bắt đầu ván mới.
- Kết thúc game: giữ tỉ số và hiện nút chơi lại.
- Tất cả controller rời: screen quay về sảnh do host xử lý.

## Không được làm

- Không sửa `webgamebase/src`.
- Không sửa `public/host-screen.html`.
- Không sửa `public/host-controller.html`.
- Không sửa `public/game-client.js`.
- Không dùng AirConsole.
- Không tự mở WebSocket.
- Không gọi API realtime bên ngoài.

## Test

Chạy từ thư mục `webgamebase`:

```powershell
npm run dev:local
```

Sau đó test 0 người, 1 người, đủ người, Leave, Back, mất kết nối, vào lại, kết thúc và chơi lại.
