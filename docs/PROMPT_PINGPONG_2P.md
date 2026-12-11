# Prompt tạo game Ping Pong 2 người

Copy toàn bộ prompt bên dưới vào ChatGPT/Codex:

```text
Tạo game Ping Pong 2 người cho GameHub.

Thông tin:
- Tên: Ping Pong 2P
- ID: pingpong-2p
- Người chơi: 2
- Screen: trình duyệt/màn hình chính
- Controller: hai điện thoại

Dùng template:
D:\WorkSpace\Master\webgamebase\templates\games\2p

Chỉ được tạo hoặc sửa:
D:\WorkSpace\Master\Games\pingpong-2p\

Không sửa webgamebase, Worker, host screen, host controller hoặc game-client.js.

## Gameplay

- Màn hình ngang hiển thị bàn Ping Pong.
- Mỗi controller điều khiển một vợt bằng thao tác kéo lên/xuống.
- Bóng tự động di chuyển và bật lại khi chạm vợt hoặc biên trên/dưới.
- Khi bóng đi qua vợt, đối thủ được 1 điểm.
- Ai đạt 10 điểm trước sẽ thắng.
- Sau mỗi điểm, bóng về giữa và đếm ngược 3–2–1 trước khi đánh tiếp.
- Khi kết thúc, giữ nguyên tỉ số và chỉ hiện nút Chơi lại.

## Kết nối

- screen.html dùng GameClient với role screen.
- controller.html dùng GameClient với role controller.
- Controller gửi message dạng:
  { "type": "input", "y": 0.5 }
- Screen giữ trạng thái bóng, vợt, tỉ số và điều kiện thắng.
- Không tự tạo WebSocket.
- Không dùng AirConsole.
- Không dùng API realtime bên ngoài.

## Trạng thái bắt buộc

waiting → countdown → playing → finished

- Chưa đủ 2 controller: hiện số người đã kết nối, không chơi.
- Đủ 2 controller: tự đếm ngược rồi bắt đầu.
- Một controller rời bằng Leave, Back hoặc mất kết nối: dừng ván và chờ.
- Controller mới vào đủ 2 người: reset bóng, reset tỉ số và bắt đầu ván mới.
- Nhận connection_lost phải dừng game đúng cách.
- Cả hai controller rời: screen để host đưa về sảnh.

## Giao diện

- Screen phong cách neon xanh/tím.
- Hiện tỉ số lớn ở đầu màn hình.
- Hiện trạng thái chờ, đếm ngược, đang thi đấu, thắng/thua.
- Controller có vòng tròn kéo lên/xuống.
- Nút Chơi lại ẩn khi đang chơi.
- Hoạt động tốt bằng cảm ứng và chuột.

## Test local

Chạy từ webgamebase:

```powershell
npm run dev:local
```

Test đủ:

- 0 người.
- 1 người.
- Đủ 2 người.
- Đếm ngược khi bắt đầu.
- Ghi điểm và đếm ngược giữa các điểm.
- Thắng ở 10 điểm.
- Chơi lại.
- Leave.
- Back trình duyệt.
- Mất kết nối.
- Người chơi vào lại.
- Cả hai người thoát.

Sau khi hoàn tất, báo các file đã sửa và kết quả test. Không upload Admin trong lúc phát triển.
```
