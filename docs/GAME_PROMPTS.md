# Prompt mẫu tạo game mới

Các prompt dưới đây có thể copy trực tiếp vào ChatGPT/Codex khi tạo game mới.

Ví dụ hoàn chỉnh:

- [Prompt Ping Pong 2P](PROMPT_PINGPONG_2P.md)
- [Prompt Crystal Tower Defense 1P](PROMPT_CRYSTAL_TOWER_DEFENSE_1P.md)

## Prompt tạo game 1 người

```text
Tạo một game một người mới cho GameHub.

Thông tin game:
- Tên game: [Tên game]
- ID game: [id-game]
- Luật chơi: [Mô tả ngắn]
- Cách chơi: [Mô tả thao tác]
- Phong cách giao diện: [Mô tả màu sắc/phong cách]

Dùng template:
D:\WorkSpace\Master\webgamebase\templates\games\1p

Chỉ được tạo hoặc sửa file trong:
D:\WorkSpace\Master\Games\[id-game]\

Không sửa bất kỳ file nào trong webgamebase.

Yêu cầu:
- Tạo game.json và player.html.
- Game chạy trực tiếp trên trình duyệt, không cần điện thoại.
- Dùng HTML/CSS/JavaScript hoặc Canvas.
- Không dùng AirConsole.
- Không dùng API hoặc WebSocket bên ngoài.
- Lưu tiến trình cần thiết bằng localStorage.
- Có màn hình bắt đầu, đang chơi, thắng/thua và chơi lại.
- Giao diện responsive cho desktop và mobile.
- Không có lỗi trong Console.

Sau khi code xong:
1. Kiểm tra cú pháp.
2. Chạy npm run dev:local từ thư mục webgamebase.
3. Test game trên http://127.0.0.1:8787/screen.
4. Báo các file đã tạo và kết quả test.
```

## Prompt tạo game 2 người

```text
Tạo một game multiplayer 2 người mới cho GameHub.

Thông tin game:
- Tên game: [Tên game]
- ID game: [id-game]
- Luật chơi: [Mô tả ngắn]
- Cách điều khiển trên điện thoại: [Mô tả thao tác]
- Điều kiện thắng: [Mô tả]
- Phong cách giao diện: [Mô tả màu sắc/phong cách]

Dùng template:
D:\WorkSpace\Master\webgamebase\templates\games\2p

Chỉ được tạo hoặc sửa file trong:
D:\WorkSpace\Master\Games\[id-game]\

Không sửa bất kỳ file nào trong webgamebase.

Yêu cầu file:
- game.json
- screen.html: chạy trên màn hình chính.
- controller.html: chạy trên điện thoại.

Yêu cầu kết nối:
- Luôn nạp /game-client.js.
- Dùng new GameClient({ role: "screen" }) trong screen.
- Dùng new GameClient({ role: "controller" }) trong controller.
- Không tự tạo WebSocket.
- Không dùng AirConsole.
- Không gọi API realtime bên ngoài.
- Screen giữ trạng thái game chính.
- Controller chỉ gửi input bằng client.send(null, data).

Yêu cầu lifecycle:
- Chưa đủ 2 người: trạng thái waiting, không được chơi.
- Đủ 2 người: countdown rồi mới bắt đầu.
- Đang chơi: xử lý input và luật game ở screen.
- Một người Leave, bấm Back hoặc mất kết nối: dừng game và hiện trạng thái chờ.
- Người chơi vào lại: reset ván và bắt đầu lại.
- Kết thúc: giữ đúng tỉ số và hiện nút Chơi lại.
- Có xử lý client.on("connection_lost", handler).
- Khi cả hai controller rời, host sẽ đưa screen về sảnh.

Yêu cầu giao diện:
- Screen responsive cho màn hình ngang.
- Controller dễ thao tác bằng cảm ứng.
- Không hiện nút Chơi lại khi đang chơi.
- Không có lỗi trong Console.

Sau khi code xong:
1. Kiểm tra cú pháp.
2. Chạy npm run dev:local từ thư mục webgamebase.
3. Test bằng screen và hai controller.
4. Test 0 người, 1 người, đủ 2 người, Leave, Back, mất kết nối, vào lại, kết thúc và chơi lại.
5. Báo các file đã tạo và kết quả test.
```

## Quy tắc chung

- Chỉ upload thư mục `Games/<id-game>` sau khi test local đạt.
- Không upload toàn bộ `webgamebase` lên Admin.
- Không commit game vào `public/games`.
- Không thay đổi code nền tảng để sửa lỗi riêng của game.
