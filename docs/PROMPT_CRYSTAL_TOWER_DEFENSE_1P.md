# Prompt tạo game Crystal Tower Defense 1 người

Copy toàn bộ prompt bên dưới vào ChatGPT/Codex:

```text
Tạo game thủ thành một người cho GameHub.

Thông tin:
- Tên: Crystal Tower Defense
- ID: crystal-tower-defense
- Người chơi: 1
- Chơi trực tiếp trên trình duyệt, không cần điện thoại.

Dùng template:
D:\WorkSpace\Master\webgamebase\templates\games\1p

Chỉ được tạo hoặc sửa:
D:\WorkSpace\Master\Games\crystal-tower-defense\

Không sửa webgamebase, Worker, host screen, host controller hoặc game-client.js.

## Gameplay

- Người chơi bảo vệ một tinh thể phép thuật.
- Quái vật đi từ bên phải sang bên trái để phá tinh thể.
- Tháp tự động bắn quái gần nhất.
- Quái chạm tinh thể thì tinh thể mất máu.
- Mỗi đợt có nhiều quái hơn và mạnh hơn.
- Sau mỗi đợt, người chơi nhận vàng.
- Dùng vàng để nâng cấp sát thương, tốc độ bắn và máu tinh thể.
- Mỗi 5 đợt xuất hiện một quái mạnh hơn.
- Khi tinh thể hết máu, hiện màn hình thua và nút Chơi lại.

## File bắt buộc

- game.json
- player.html

Không tạo screen.html hoặc controller.html.

## Giao diện

- Màn hình ngang, responsive cho desktop và mobile.
- Có khu vực chiến đấu rõ ràng.
- Hiện máu tinh thể, vàng và số đợt.
- Có nút bắt đầu đợt tiếp theo.
- Có bảng nâng cấp.
- Có màn hình thắng/thua và nút chơi lại.
- Dùng Canvas hoặc HTML/CSS đơn giản.
- Tạo hình ảnh bằng CSS/Canvas, không lấy asset có bản quyền.

## Lưu dữ liệu

- Dùng localStorage để lưu vàng, nâng cấp và đợt hiện tại.
- Khi người chơi quay lại, có thể nhận phần thưởng idle đơn giản.
- Không gọi API bên ngoài.
- Có nút reset dữ liệu với xác nhận.

## Hiệu năng

- Dùng requestAnimationFrame.
- Không tạo quá nhiều DOM element cho quái.
- Dừng vòng lặp khi game thắng, thua hoặc tab bị ẩn.
- Không để lỗi trong Console.

## Test local

Chạy từ webgamebase:

```powershell
npm run dev:local
```

Test đủ:

- Game tải được.
- Bắt đầu đợt quái.
- Tháp tự bắn.
- Quái gây sát thương lên tinh thể.
- Nâng cấp hoạt động.
- Đợt sau khó hơn.
- Quái mạnh xuất hiện ở đợt 5.
- Thua có nút Chơi lại.
- Reload vẫn giữ dữ liệu localStorage.
- Reset dữ liệu hoạt động.

Sau khi hoàn tất, báo các file đã tạo và kết quả test. Không sửa webgamebase và không upload Admin trong lúc phát triển.
```
