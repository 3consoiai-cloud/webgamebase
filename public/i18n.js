/* Shared EN / VI i18n runtime for GameHub Cloudflare Workers Host */
(function (global) {
  "use strict";

  const STORAGE_KEY = "gamehub_lang";

  const DICT = {
    en: {
      // Common
      "common.home": "Home",
      "common.launcher": "Launcher",
      "common.copy": "Copy",
      "common.copied": "Copied!",
      "common.cancel": "Cancel",
      "common.save": "Save",
      "common.player": "Player",
      "common.players_range": "{min}-{max}P",

      // Categories & Catalog Search
      "cat.all": "All",
      "cat.multiplayer": "Multiplayer",
      "cat.action": "Action & Fight",
      "cat.racing": "Racing & Run",
      "cat.fps": "3D FPS",
      "cat.board": "Board & Card",
      "cat.casual": "Puzzle & Casual",
      "catalog.search_placeholder": "Search games or tags (FPS, Racing, 2P)…",
      "catalog.search_clear": "Clear search",
      "catalog.showing_count": "Showing {shown} / {total}",
      "catalog.no_matches": "No games match your filter.",
      "catalog.reset_filters": "Show All Games",
      "screen.shelf_featured_mp": "Featured Multiplayer & Favorites",
      "screen.shelf_catalog": "Full Games Catalog",
      "screen.scroll_left": "Scroll left",
      "screen.scroll_right": "Scroll right",
      "ctrl.search_placeholder": "Search name, ID or tag (FPS, Board, 2P)…",
      "ctrl.badge_split_brain": "Split-Brain",
      "ctrl.badge_fps": "3D FPS",
      "ctrl.badge_sensor": "Motion",

      // Launcher (index.html)
      "launcher.title": "GameHub Edge Host",
      "launcher.subtitle": "Cloudflare Workers + SQLite Durable Objects + self-hosted WebSocket rooms",
      "launcher.status_online": "Edge Runtime Online",
      "launcher.status_offline": "Offline / Error",
      "launcher.sim_badge": "Instant Dev Testing",
      "launcher.sim_title": "Single-Window Simulator",
      "launcher.sim_desc": "Creates a live room, pairs 2 virtual phone Controllers into the room, then lets you pick a game inside the room.",
      "launcher.sim_btn": "Launch Simulator",
      "launcher.screen_badge": "Host Display",
      "launcher.screen_title": "TV / PC Screen",
      "launcher.screen_desc": "Creates a 6-digit room code + inline SVG QR Code. Once players join the room, pick a game together to play.",
      "launcher.screen_btn": "Create Room on Screen",
      "launcher.ctrl_badge": "Mobile Gamepad",
      "launcher.ctrl_title": "Phone Controller",
      "launcher.ctrl_desc": "Scan the Screen QR code or enter the 6-digit room code to join a room first, then pick a game and play.",
      "launcher.ctrl_btn": "Join Room as Controller",
      "launcher.quick_url_title": "Controller Quick-Join URL",
      "launcher.qr_title": "Scan QR to Join",
      "launcher.qr_room_hint": "Room {code}",
      "launcher.qr_ctrl_hint": "Controller Page",
      "launcher.no_active_room": "No active room on your IP yet",
      "launcher.active_room": "Your Active Room: {code}",
      "launcher.games_heading": "Installed Games Catalog ({count})",
      "launcher.games_room_only_note": "Games can only be selected and played after joining a room",
      "launcher.games_hint_prefix": "Drop games into",
      "launcher.games_hint_mid": "and run",
      "launcher.no_games": "No games found in public/games/.",
      "launcher.game_room_badge": "Select inside room to play",
      "launcher.device_mobile": "Mobile Mode • Direct Play Ready",
      "launcher.device_desktop": "PC / TV Mode • Screen Host Ready",
      "launcher.catalog_mode_note": "Direct Play runs on mobile without a room · Controller Play uses PC/TV as screen + phones as controllers",
      "launcher.direct_section_title": "Direct Play",
      "launcher.direct_section_sub_mobile": "Play right in your phone browser — no room required.",
      "launcher.direct_section_sub_desktop": "Mobile-only — open on a smartphone to play directly without a room.",
      "launcher.direct_empty": "No Direct Play games match your current filter.",
      "launcher.direct_badge": "Direct Play",
      "launcher.direct_no_room_badge": "Play directly · No room",
      "launcher.direct_play_btn": "Play Now",
      "launcher.direct_open_tab_btn": "Open Tab ↗",
      "launcher.direct_mobile_only_badge": "Mobile only",
      "launcher.direct_mobile_only_btn": "Open on Phone",
      "launcher.controller_section_title": "Controller Play",
      "launcher.controller_section_sub_desktop": "Open a room on this PC/TV screen, then pair phones as controllers.",
      "launcher.controller_section_sub_mobile": "Displayed on PC/TV — join a room on this phone to play as a controller.",
      "launcher.controller_empty": "No Controller Play games match your current filter.",
      "launcher.controller_badge": "Controller Play",
      "launcher.controller_screen_badge": "PC / TV Screen Room",
      "launcher.controller_open_screen_btn": "Create Room",
      "launcher.controller_join_badge": "Join room as controller",
      "launcher.controller_join_btn": "Join Room",
      "launcher.mobile_only_title": "Mobile-Only Direct Play",
      "launcher.mobile_only_desc": "\"{name}\" in Direct Play mode can only be played when opened on a smartphone. Scan the QR code or copy the link on your phone.",
      "launcher.mobile_only_scan_hint": "Scan with your phone camera to launch directly",
      "launcher.mobile_only_switch_ctrl": "Play on PC/TV via Controller Room",
      "launcher.close": "Close",
      "launcher.ctrl_modal_title": "Join a Room as Controller",
      "launcher.ctrl_modal_desc": "\"{name}\" uses Controller Play mode: PC/TV hosts the game screen, and your phone joins the room to act as a controller.",
      "launcher.ctrl_modal_active_room": "Active room detected on your network: {code}",
      "launcher.ctrl_modal_join_active_btn": "Join Room {code} as Controller",
      "launcher.ctrl_modal_join_btn": "Go to Join Room (Controller)",
      "launcher.direct_overlay_back": "Back",
      "launcher.direct_overlay_fullscreen": "Fullscreen",
      "launcher.direct_overlay_new_tab": "Open Tab ↗",

      // Screen Host (host-screen.html)
      "screen.page_title": "GameHub Screen Host — Cloudflare Edge",
      "screen.code_label": "CODE",
      "screen.qr_btn": "QR Join",
      "screen.qr_title": "Show Phone QR Code",
      "screen.room_badge_title": "Click to show/hide QR code pairing overlay",
      "screen.waiting_controllers": "Waiting for players to join…",
      "screen.waiting_select_option": "Join room to pick game…",
      "screen.lobby_option": "Room Lobby (Pick Game)",
      "screen.back_to_lobby": "Room Lobby",
      "screen.switch_game_title": "Switch Game",
      "screen.pause": "Pause",
      "screen.resume": "Resume",
      "screen.fullscreen": "Fullscreen",
      "screen.qr_popover_title": "Scan to Join Room",
      "screen.room_code_label": "Room Code:",
      "screen.allocating_room": "Allocating room…",
      "screen.copy_join_link": "Copy Controller Join Link",
      "screen.edge_console": "Cloudflare Edge Room",
      "screen.step_join": "1. Join Room",
      "screen.step_select": "2. Select Game",
      "screen.step_play": "3. Play",
      "screen.lobby_waiting_heading": "Join Room Before Choosing a Game",
      "screen.lobby_waiting_sub_prefix": "Scan the QR code or open",
      "screen.lobby_waiting_sub_suffix": "on your phone and enter the room code below.",
      "screen.lobby_ready_heading": "In Room — Choose a Game to Play",
      "screen.lobby_ready_sub": "Pick a game below or launch one directly from the Master Controller.",
      "screen.join_code": "Room Code",
      "screen.autofills": "Auto-fills & joins room",
      "screen.players_in_room": "Players in Room ({count})",
      "screen.no_players_yet": "No players in this room yet — scan QR or enter the code on a phone to join.",
      "screen.add_more_players": "+ Scan QR to add more players",
      "screen.games_locked_title": "Game selection unlocks once players join the room",
      "screen.games_locked_desc": "Games cannot be played outside a room. Connect at least 1 phone controller first.",
      "screen.games_unlocked_title": "Select a Game to Launch",
      "screen.game_locked_badge": "Join room first",
      "screen.game_play_cta": "Play Game",
      "screen.game_need_players": "Needs {min}+ players",
      "screen.err_no_players": "At least 1 player must join the room before selecting a game.",
      "screen.err_master_only": "Only the Master Controller or Screen can select a game.",
      "screen.err_not_enough_players": "This game requires at least {required} players in the room.",
      "screen.paused_title": "Game Paused",
      "screen.paused_desc": "The Master phone can tap ▶ Resume or 🏠 Room Lobby — no mouse needed.",
      "screen.resume_game": "▶ Resume Game",
      "screen.paused_lobby": "🏠 Room Lobby",
      "screen.paused_by_phone": "Paused from a phone controller",
      "screen.error_code": "ERROR",
      "screen.chaos_on": "🎭 Chaos: ON",
      "screen.chaos_off": "🎭 Chaos: OFF",
      "screen.rotate_seats": "🔄 Rotate",
      "screen.btn_gauntlet": "🏆 Gauntlet",
      "screen.btn_vote": "🗳️ Vote",
      "screen.btn_wheel": "🎡 Wheel",
      "screen.btn_end_round": "🏁 End Round",
      "screen.preselected_game": "Selected game: {name}",

      // Controller Host (host-controller.html)
      "ctrl.page_title": "GameHub Controller — Cloudflare Edge",
      "ctrl.disconnected": "Disconnected",
      "ctrl.connecting": "Connecting…",
      "ctrl.error": "Error",
      "ctrl.screen_closed": "Screen Closed",
      "ctrl.left_room": "Left Room",
      "ctrl.btn_qr": "QR",
      "ctrl.qr_modal_title": "Invite via QR Code",
      "ctrl.qr_copy_link": "Copy Room Link",
      "ctrl.btn_name": "Name",
      "ctrl.btn_leave": "Leave",
      "ctrl.orient_landscape": "Rotate phone to landscape",
      "ctrl.orient_portrait": "Rotate phone to portrait",
      "ctrl.orient_lock_landscape": "⛶ Fullscreen & Rotate",
      "ctrl.orient_lock_portrait": "⛶ Lock Portrait",
      "ctrl.orient_dismiss": "Dismiss",
      "ctrl.fullscreen_title": "Fullscreen & Lock Landscape",
      "ctrl.more_menu": "More",
      "ctrl.join_title": "Join a Room",
      "ctrl.join_subtitle": "Enter the 6-digit room code shown on the Screen or scan the QR code to enter the room first.",
      "ctrl.field_code": "Room Code",
      "ctrl.field_nickname": "Nickname",
      "ctrl.btn_connect": "Join Room",
      "ctrl.err_invalid_code": "Please enter a valid 6-digit room code.",
      "ctrl.err_join_failed": "Failed to join room.",
      "ctrl.err_room_not_found": "Room \"{code}\" was not found. Make sure a Screen is open.",
      "ctrl.err_room_full": "Room is full.",
      "ctrl.err_screen_closed": "The Screen closed this session.",
      "ctrl.err_no_players": "At least 1 player must be in the room to start a game.",
      "ctrl.err_master_only": "Only the Master Controller can choose a game.",
      "ctrl.err_not_enough_players": "Needs at least {required} players in the room.",
      "ctrl.lobby_title": "In Room {code}",
      "ctrl.role_master": "★ Master",
      "ctrl.role_player": "Player #{id}",
      "ctrl.lobby_players_label": "Players in room ({count})",
      "ctrl.lobby_master_subtitle": "You are the Master — choose a game below to start:",
      "ctrl.lobby_guest_subtitle": "Waiting for Master ({name}) to choose a game…",
      "ctrl.launch_game": "Play {name}",
      "ctrl.play_cta": "Play",
      "ctrl.wait_master_badge": "Master picks",
      "ctrl.need_players_badge": "Needs {min}+ players",
      "ctrl.edit_nick_title": "Edit Profile & Avatar",
      "ctrl.pause_title": "Pause game / Menu",
      "ctrl.paused_title": "⏸ Game Paused",
      "ctrl.paused_master_hint": "You are the Master — resume the game or return everyone to the Room Lobby.",
      "ctrl.paused_guest_hint": "Waiting for the Master ({name}) to resume…",
      "ctrl.resume": "▶ Resume",
      "ctrl.back_to_lobby": "🏠 Room Lobby",
      "ctrl.close_menu": "✕ Close",
      "ctrl.ingame_menu_title": "Game Menu",
      "ctrl.ingame_menu_hint": "Pause the game on the TV, or return everyone to the Room Lobby.",
      "ctrl.pause_game": "⏸ Pause Game",

      // Simulator (simulator.html)
      "sim.page_title": "GameHub Cloudflare Simulator — 1 Screen + 2 Controllers",
      "sim.brand": "GameHub Workers Simulator",
      "sim.badge_do": "Durable Objects + SQLite",
      "sim.room_creating": "Room: creating…",
      "sim.room_label": "Room: {code}",
      "sim.standalone_screen": "Standalone Screen",
      "sim.extra_controller": "Extra Controller",
      "sim.screen_head": "TV / PC Screen (Device #0 • GameRoomDO)",
      "sim.initializing": "Initializing…",
      "sim.game_label": "Game: {name}",
      "sim.lobby_name": "Room Lobby",
      "sim.controllers_count_one": "{count} Controller",
      "sim.controllers_count_many": "{count} Controllers",
      "sim.master_tag": " • Master #{id}",
      "sim.phone1": "Phone 1 — Nova",
      "sim.phone2": "Phone 2 — Vortex",
      "sim.disconnect": "Disconnect",
      "sim.reconnect": "Reconnect",
    },

    vi: {
      // Common
      "common.home": "Trang chủ",
      "common.launcher": "Trình khởi chạy",
      "common.copy": "Sao chép",
      "common.copied": "Đã sao chép!",
      "common.cancel": "Hủy",
      "common.save": "Lưu",
      "common.player": "Người chơi",
      "common.players_range": "{min}-{max} người",

      // Categories & Catalog Search
      "cat.all": "Tất cả",
      "cat.multiplayer": "Nhiều người",
      "cat.action": "Hành động",
      "cat.racing": "Đua & Chạy",
      "cat.fps": "Bắn súng 3D",
      "cat.board": "Cờ & Bài",
      "cat.casual": "Giải đố",
      "catalog.search_placeholder": "Tìm tên game hoặc thẻ (FPS, Đua, 2P)…",
      "catalog.search_clear": "Xóa tìm kiếm",
      "catalog.showing_count": "Hiển thị {shown} / {total}",
      "catalog.no_matches": "Không tìm thấy trò chơi phù hợp.",
      "catalog.reset_filters": "Xem tất cả game",
      "screen.shelf_featured_mp": "Nhiều người nổi bật & Yêu thích",
      "screen.shelf_catalog": "Kho trò chơi",
      "screen.scroll_left": "Cuộn trái",
      "screen.scroll_right": "Cuộn phải",
      "ctrl.search_placeholder": "Tìm tên, mã hoặc thẻ (FPS, Cờ, 2P)…",
      "ctrl.badge_split_brain": "Chia não",
      "ctrl.badge_fps": "FPS 3D",
      "ctrl.badge_sensor": "Cảm biến",

      // Launcher (index.html)
      "launcher.title": "GameHub Edge Host",
      "launcher.subtitle": "Cloudflare Workers + SQLite Durable Objects + WebSocket room tự host",
      "launcher.status_online": "Hệ thống Edge đang hoạt động",
      "launcher.status_offline": "Ngoại tuyến / Lỗi",
      "launcher.sim_badge": "Kiểm thử nhanh",
      "launcher.sim_title": "Trình mô phỏng 1 cửa sổ",
      "launcher.sim_desc": "Tạo phòng, tự động đưa 2 Tay cầm ảo vào phòng rồi chọn trò chơi ngay trong phòng.",
      "launcher.sim_btn": "Mở Trình mô phỏng",
      "launcher.screen_badge": "Màn hình chính",
      "launcher.screen_title": "Màn hình TV / PC",
      "launcher.screen_desc": "Tạo phòng với mã 6 chữ số + mã QR SVG. Sau khi người chơi vào phòng, cả nhóm chọn game để bắt đầu.",
      "launcher.screen_btn": "Tạo phòng trên Màn hình",
      "launcher.ctrl_badge": "Tay cầm di động",
      "launcher.ctrl_title": "Tay cầm điện thoại",
      "launcher.ctrl_desc": "Quét mã QR trên Màn hình hoặc nhập mã 6 chữ số để vào phòng trước, sau đó chọn game và chơi.",
      "launcher.ctrl_btn": "Vào phòng bằng Tay cầm",
      "launcher.quick_url_title": "Đường dẫn kết nối nhanh cho Tay cầm",
      "launcher.qr_title": "Quét QR để vào phòng",
      "launcher.qr_room_hint": "Phòng {code}",
      "launcher.qr_ctrl_hint": "Trang Tay cầm",
      "launcher.no_active_room": "Chưa có phòng hoạt động trên IP của bạn",
      "launcher.active_room": "Phòng đang mở của bạn: {code}",
      "launcher.games_heading": "Danh mục trò chơi đã cài ({count})",
      "launcher.games_room_only_note": "Chỉ chọn và chơi game sau khi đã vào phòng",
      "launcher.games_hint_prefix": "Thêm game vào thư mục",
      "launcher.games_hint_mid": "và chạy",
      "launcher.no_games": "Chưa tìm thấy trò chơi nào trong public/games/.",
      "launcher.game_room_badge": "Vào phòng để chọn và chơi",
      "launcher.device_mobile": "Chế độ Điện thoại • Sẵn sàng chơi trực tiếp",
      "launcher.device_desktop": "Chế độ PC / TV • Màn hình tạo phòng",
      "launcher.catalog_mode_note": "Chơi trực tiếp chạy ngay trên điện thoại không cần phòng · Chơi tay cầm dùng PC/TV làm màn hình + điện thoại làm tay cầm",
      "launcher.direct_section_title": "Chơi trực tiếp",
      "launcher.direct_section_sub_mobile": "Chơi luôn trên trình duyệt điện thoại — không cần tạo hay vào phòng.",
      "launcher.direct_section_sub_desktop": "Chỉ hỗ trợ trên điện thoại — hãy mở bằng điện thoại để chơi luôn không cần vào phòng.",
      "launcher.direct_empty": "Không có trò chơi Chơi trực tiếp nào phù hợp với bộ lọc.",
      "launcher.direct_badge": "Chơi trực tiếp",
      "launcher.direct_no_room_badge": "Chơi luôn · Không cần phòng",
      "launcher.direct_play_btn": "Chơi ngay",
      "launcher.direct_open_tab_btn": "Mở tab mới ↗",
      "launcher.direct_mobile_only_badge": "Chỉ trên điện thoại",
      "launcher.direct_mobile_only_btn": "Mở trên điện thoại",
      "launcher.controller_section_title": "Chơi tay cầm",
      "launcher.controller_section_sub_desktop": "Tạo phòng hiển thị trên màn hình PC/TV này, sau đó ghép điện thoại làm tay cầm.",
      "launcher.controller_section_sub_mobile": "Hiển thị trên màn hình PC/TV — điện thoại cần vào phòng để làm tay cầm điều khiển.",
      "launcher.controller_empty": "Không có trò chơi Chơi tay cầm nào phù hợp với bộ lọc.",
      "launcher.controller_badge": "Chơi tay cầm",
      "launcher.controller_screen_badge": "Mở phòng trên PC / TV",
      "launcher.controller_open_screen_btn": "Tạo phòng",
      "launcher.controller_join_badge": "Vào phòng làm tay cầm",
      "launcher.controller_join_btn": "Vào phòng",
      "launcher.mobile_only_title": "Chơi trực tiếp chỉ hỗ trợ trên điện thoại",
      "launcher.mobile_only_desc": "\"{name}\" ở chế độ Chơi trực tiếp chỉ chơi được khi truy cập bằng điện thoại. Hãy quét mã QR hoặc sao chép liên kết để mở trên điện thoại của bạn.",
      "launcher.mobile_only_scan_hint": "Quét bằng camera điện thoại để chơi trực tiếp ngay",
      "launcher.mobile_only_switch_ctrl": "Chơi trên PC/TV bằng Tay cầm (Tạo phòng)",
      "launcher.close": "Đóng",
      "launcher.ctrl_modal_title": "Cần vào phòng để làm Tay cầm",
      "launcher.ctrl_modal_desc": "\"{name}\" thuộc chế độ Chơi tay cầm: màn hình PC/TV sẽ hiển thị trò chơi, còn điện thoại phải vào phòng để trở thành tay cầm điều khiển.",
      "launcher.ctrl_modal_active_room": "Phát hiện phòng đang mở trên mạng của bạn: {code}",
      "launcher.ctrl_modal_join_active_btn": "Vào phòng {code} làm tay cầm",
      "launcher.ctrl_modal_join_btn": "Đi tới trang Vào phòng (Tay cầm)",
      "launcher.direct_overlay_back": "Quay lại",
      "launcher.direct_overlay_fullscreen": "Toàn màn hình",
      "launcher.direct_overlay_new_tab": "Mở tab ↗",

      // Screen Host (host-screen.html)
      "screen.page_title": "Màn hình GameHub — Cloudflare Edge",
      "screen.code_label": "MÃ PHÒNG",
      "screen.qr_btn": "Mã QR",
      "screen.qr_title": "Hiện mã QR cho điện thoại",
      "screen.room_badge_title": "Bấm để bật/tắt bảng quét mã QR",
      "screen.waiting_controllers": "Đang chờ người chơi vào phòng…",
      "screen.waiting_select_option": "Vào phòng để chọn game…",
      "screen.lobby_option": "Phòng chờ (Chọn game)",
      "screen.back_to_lobby": "Về phòng",
      "screen.switch_game_title": "Chuyển trò chơi",
      "screen.pause": "Tạm dừng",
      "screen.resume": "Tiếp tục",
      "screen.fullscreen": "Toàn màn hình",
      "screen.qr_popover_title": "Quét mã QR để vào phòng",
      "screen.room_code_label": "Mã phòng:",
      "screen.allocating_room": "Đang tạo phòng…",
      "screen.copy_join_link": "Sao chép liên kết vào phòng",
      "screen.edge_console": "Phòng chơi Cloudflare Edge",
      "screen.step_join": "1. Vào phòng",
      "screen.step_select": "2. Chọn game",
      "screen.step_play": "3. Chơi ngay",
      "screen.lobby_waiting_heading": "Vào phòng trước khi chọn game",
      "screen.lobby_waiting_sub_prefix": "Quét mã QR hoặc mở",
      "screen.lobby_waiting_sub_suffix": "trên điện thoại và nhập mã phòng bên dưới.",
      "screen.lobby_ready_heading": "Đã vào phòng — Chọn trò chơi để bắt đầu",
      "screen.lobby_ready_sub": "Chọn trò chơi bên dưới hoặc chọn trực tiếp từ điện thoại Chủ phòng.",
      "screen.join_code": "Mã phòng",
      "screen.autofills": "Tự điền mã & vào phòng",
      "screen.players_in_room": "Người chơi trong phòng ({count})",
      "screen.no_players_yet": "Chưa có người chơi nào — hãy quét mã QR hoặc nhập mã phòng trên điện thoại để vào phòng.",
      "screen.add_more_players": "+ Quét QR để thêm người chơi",
      "screen.games_locked_title": "Chọn game sẽ mở khóa khi có người chơi vào phòng",
      "screen.games_locked_desc": "Không chơi game ngoài sảnh. Hãy kết nối ít nhất 1 điện thoại vào phòng trước.",
      "screen.games_unlocked_title": "Chọn trò chơi để bắt đầu",
      "screen.game_locked_badge": "Vào phòng trước",
      "screen.game_play_cta": "Chơi ngay",
      "screen.game_need_players": "Cần từ {min} người",
      "screen.err_no_players": "Cần ít nhất 1 người chơi vào phòng trước khi chọn trò chơi.",
      "screen.err_master_only": "Chỉ Chủ phòng hoặc Màn hình mới được chọn trò chơi.",
      "screen.err_not_enough_players": "Trò chơi này cần ít nhất {required} người chơi trong phòng.",
      "screen.paused_title": "Trò chơi đang tạm dừng",
      "screen.paused_desc": "Điện thoại Chủ phòng có thể bấm ▶ Tiếp tục hoặc 🏠 Về sảnh — không cần chuột.",
      "screen.resume_game": "▶ Tiếp tục",
      "screen.paused_lobby": "🏠 Về sảnh",
      "screen.paused_by_phone": "Được tạm dừng từ tay cầm điện thoại",
      "screen.error_code": "LỖI",
      "screen.chaos_on": "🎭 Phá đám: BẬT",
      "screen.chaos_off": "🎭 Phá đám: TẮT",
      "screen.rotate_seats": "🔄 Xoay ghế",
      "screen.btn_gauntlet": "🏆 Đại Hội",
      "screen.btn_vote": "🗳️ Bầu Chọn",
      "screen.btn_wheel": "🎡 Vòng Quay",
      "screen.btn_end_round": "🏁 Chốt Vòng",
      "screen.preselected_game": "Game đã chọn: {name}",

      // Controller Host (host-controller.html)
      "ctrl.page_title": "Tay cầm GameHub — Cloudflare Edge",
      "ctrl.disconnected": "Đã ngắt kết nối",
      "ctrl.connecting": "Đang kết nối…",
      "ctrl.error": "Lỗi",
      "ctrl.screen_closed": "Màn hình đã đóng",
      "ctrl.left_room": "Đã rời phòng",
      "ctrl.btn_qr": "Mã QR",
      "ctrl.qr_modal_title": "Mời vào phòng bằng mã QR",
      "ctrl.qr_copy_link": "Sao chép liên kết phòng",
      "ctrl.btn_name": "Đổi tên",
      "ctrl.btn_leave": "Rời phòng",
      "ctrl.orient_landscape": "Xoay ngang điện thoại",
      "ctrl.orient_portrait": "Xoay dọc điện thoại",
      "ctrl.orient_lock_landscape": "⛶ Toàn màn hình & Xoay",
      "ctrl.orient_lock_portrait": "⛶ Khóa dọc",
      "ctrl.orient_dismiss": "Bỏ qua",
      "ctrl.fullscreen_title": "Toàn màn hình & Khóa ngang",
      "ctrl.more_menu": "Thêm",
      "ctrl.join_title": "Vào phòng chơi",
      "ctrl.join_subtitle": "Nhập mã phòng 6 chữ số trên Màn hình hoặc quét mã QR để vào phòng trước.",
      "ctrl.field_code": "Mã phòng",
      "ctrl.field_nickname": "Tên người chơi",
      "ctrl.btn_connect": "Vào phòng",
      "ctrl.err_invalid_code": "Vui lòng nhập đúng mã phòng gồm 6 chữ số.",
      "ctrl.err_join_failed": "Không thể tham gia phòng.",
      "ctrl.err_room_not_found": "Không tìm thấy phòng \"{code}\". Hãy chắc chắn Màn hình đang mở.",
      "ctrl.err_room_full": "Phòng đã đầy.",
      "ctrl.err_screen_closed": "Màn hình đã đóng phiên chơi này.",
      "ctrl.err_no_players": "Cần ít nhất 1 người chơi trong phòng để bắt đầu trò chơi.",
      "ctrl.err_master_only": "Chỉ Chủ phòng mới có thể chọn trò chơi.",
      "ctrl.err_not_enough_players": "Cần ít nhất {required} người chơi trong phòng.",
      "ctrl.lobby_title": "Đã vào phòng {code}",
      "ctrl.role_master": "★ Chủ phòng",
      "ctrl.role_player": "Người chơi #{id}",
      "ctrl.lobby_players_label": "Người chơi trong phòng ({count})",
      "ctrl.lobby_master_subtitle": "Bạn là Chủ phòng — hãy chọn trò chơi bên dưới để bắt đầu:",
      "ctrl.lobby_guest_subtitle": "Đang chờ Chủ phòng ({name}) chọn trò chơi…",
      "ctrl.launch_game": "Chơi {name}",
      "ctrl.play_cta": "Chơi ngay",
      "ctrl.wait_master_badge": "Chủ phòng chọn",
      "ctrl.need_players_badge": "Cần từ {min} người",
      "ctrl.edit_nick_title": "Hồ sơ & Ảnh đại diện",
      "ctrl.pause_title": "Tạm dừng / Menu trò chơi",
      "ctrl.paused_title": "⏸ Tạm dừng",
      "ctrl.paused_master_hint": "Bạn là Chủ phòng — tiếp tục trò chơi hoặc đưa mọi người về sảnh.",
      "ctrl.paused_guest_hint": "Đang chờ Chủ phòng ({name}) tiếp tục…",
      "ctrl.resume": "▶ Tiếp tục",
      "ctrl.back_to_lobby": "🏠 Về sảnh",
      "ctrl.close_menu": "✕ Đóng",
      "ctrl.ingame_menu_title": "Menu trò chơi",
      "ctrl.ingame_menu_hint": "Tạm dừng trò chơi trên TV hoặc đưa mọi người về sảnh.",
      "ctrl.pause_game": "⏸ Tạm dừng",

      // Simulator (simulator.html)
      "sim.page_title": "Trình mô phỏng GameHub Cloudflare — 1 Màn hình + 2 Tay cầm",
      "sim.brand": "Mô phỏng GameHub Workers",
      "sim.badge_do": "Durable Objects + SQLite",
      "sim.room_creating": "Phòng: đang tạo…",
      "sim.room_label": "Phòng: {code}",
      "sim.standalone_screen": "Màn hình riêng",
      "sim.extra_controller": "Thêm Tay cầm",
      "sim.screen_head": "Màn hình TV / PC (Thiết bị #0 • GameRoomDO)",
      "sim.initializing": "Đang khởi tạo…",
      "sim.game_label": "Trò chơi: {name}",
      "sim.lobby_name": "Phòng chờ",
      "sim.controllers_count_one": "{count} Tay cầm",
      "sim.controllers_count_many": "{count} Tay cầm",
      "sim.master_tag": " • Chủ phòng #{id}",
      "sim.phone1": "Điện thoại 1 — Nova",
      "sim.phone2": "Điện thoại 2 — Vortex",
      "sim.disconnect": "Ngắt kết nối",
      "sim.reconnect": "Kết nối lại",
    },
  };

  function normalizeLang(input) {
    if (!input) return null;
    const s = String(input).trim().toLowerCase();
    if (s === "vi" || s.startsWith("vi-") || s.startsWith("vi_")) return "vi";
    if (s === "en" || s.startsWith("en-") || s.startsWith("en_")) return "en";
    return null;
  }

  function resolveInitialLang() {
    try {
      const params = new URLSearchParams(global.location.search);
      const queryLang = normalizeLang(params.get("lang"));
      if (queryLang) {
        try { global.localStorage.setItem(STORAGE_KEY, queryLang); } catch {}
        return queryLang;
      }
    } catch {}

    try {
      const saved = normalizeLang(global.localStorage.getItem(STORAGE_KEY));
      if (saved) return saved;
    } catch {}

    const nav = normalizeLang(global.navigator && global.navigator.language);
    return nav || "en";
  }

  let currentLang = resolveInitialLang();
  const listeners = new Set();

  function t(key, vars) {
    const table = DICT[currentLang] || DICT.en;
    let str = Object.prototype.hasOwnProperty.call(table, key)
      ? table[key]
      : Object.prototype.hasOwnProperty.call(DICT.en, key)
      ? DICT.en[key]
      : key;
    if (vars && typeof vars === "object") {
      str = str.replace(/\{(\w+)\}/g, (_, k) =>
        vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ""
      );
    }
    return str;
  }

  function localizeGame(game) {
    if (!game) return { name: "", description: "" };
    const name =
      (game.name_i18n && (game.name_i18n[currentLang] || game.name_i18n.en)) ||
      game.name ||
      game.id ||
      "";
    const description =
      (game.description_i18n &&
        (game.description_i18n[currentLang] || game.description_i18n.en)) ||
      game.description ||
      "";
    return { name, description };
  }

  function syncToggleButtons(root) {
    const scope = root || document;
    scope.querySelectorAll("[data-lang-btn]").forEach((btn) => {
      const isActive = btn.getAttribute("data-lang-btn") === currentLang;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  function applyDom(root) {
    const scope = root || document;
    if (document.documentElement) {
      document.documentElement.lang = currentLang;
    }
    scope.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    scope.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
    });
    scope.querySelectorAll("[data-i18n-title]").forEach((el) => {
      el.setAttribute("title", t(el.getAttribute("data-i18n-title")));
    });
    syncToggleButtons(scope);
  }

  function setLang(next, opts = {}) {
    const normalized = normalizeLang(next) || "en";
    const changed = normalized !== currentLang;
    currentLang = normalized;
    if (opts.persist !== false) {
      try { global.localStorage.setItem(STORAGE_KEY, currentLang); } catch {}
    }
    applyDom(document);
    if (opts.notify !== false && (changed || opts.forceNotify)) {
      for (const fn of listeners) {
        try { fn(currentLang); } catch {}
      }
    }
    return currentLang;
  }

  function mountToggle(containerEl, onUserSelect) {
    if (!containerEl) return;
    containerEl.classList.add("lang-toggle");
    containerEl.setAttribute("role", "group");
    containerEl.setAttribute("aria-label", "Language");
    containerEl.innerHTML =
      '<button type="button" class="lang-btn" data-lang-btn="en">EN</button>' +
      '<button type="button" class="lang-btn" data-lang-btn="vi">VI</button>';
    containerEl.querySelectorAll("[data-lang-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.getAttribute("data-lang-btn");
        if (next === currentLang) return;
        setLang(next);
        if (typeof onUserSelect === "function") onUserSelect(next);
      });
    });
    syncToggleButtons(containerEl);
  }

  function onChange(fn) {
    if (typeof fn === "function") listeners.add(fn);
    return () => listeners.delete(fn);
  }

  const CATEGORIES = [
    { id: "all", key: "cat.all" },
    { id: "multiplayer", key: "cat.multiplayer" },
    { id: "action", key: "cat.action" },
    { id: "racing", key: "cat.racing" },
    { id: "fps", key: "cat.fps" },
    { id: "board", key: "cat.board" },
    { id: "casual", key: "cat.casual" },
  ];

  function resolvePlayCapabilities(game) {
    if (!game || typeof game !== "object") {
      return { allowDirectPlay: false, allowControllerPlay: false };
    }
    const hasExplicitDirect = typeof game.allowDirectPlay === "boolean";
    const hasExplicitController = typeof game.allowControllerPlay === "boolean";
    if (hasExplicitDirect || hasExplicitController) {
      const allowDirectPlay = hasExplicitDirect ? game.allowDirectPlay : false;
      const allowControllerPlay = hasExplicitController ? game.allowControllerPlay : false;
      if (allowDirectPlay || allowControllerPlay) {
        return { allowDirectPlay, allowControllerPlay };
      }
    }
    const hasRoomPair = Boolean(game.screenUrl && game.controllerUrl);
    const isSoloOnly = game.mode === "solo_link" || (Boolean(game.playerUrl) && !hasRoomPair);
    if (isSoloOnly) {
      return { allowDirectPlay: true, allowControllerPlay: false };
    }
    if (hasRoomPair) {
      return { allowDirectPlay: Boolean(game.playerUrl), allowControllerPlay: true };
    }
    return { allowDirectPlay: true, allowControllerPlay: false };
  }

  function supportsDirectPlay(game) {
    if (!game || typeof game !== "object") return false;
    const caps = resolvePlayCapabilities(game);
    return Boolean(caps.allowDirectPlay && (game.playerUrl || game.screenUrl));
  }

  function supportsControllerPlay(game) {
    if (!game || typeof game !== "object") return false;
    const caps = resolvePlayCapabilities(game);
    return Boolean(caps.allowControllerPlay && game.screenUrl && game.controllerUrl);
  }

  function hasSplitBrain(game) {
    if (!game) return false;
    return game.splitBrain === true || Boolean(game.splitBrain && game.splitBrain.enabled);
  }

  function hasSensors(game) {
    if (!game) return false;
    if (game.hasSensor === true || game.hasSensors === true) return true;
    if (game.sensorConfig && typeof game.sensorConfig === "object") {
      if (game.sensorConfig.gyroSteer || game.sensorConfig.shakeAction || game.sensorConfig.voiceJump) {
        return true;
      }
    }
    return String(game.controllerTemplate || "").toLowerCase() === "racing";
  }

  function getTagSet(game) {
    const out = new Set();
    if (game && Array.isArray(game.tags)) {
      for (const raw of game.tags) {
        const s = String(raw || "").trim().toLowerCase();
        if (s) out.add(s);
      }
    }
    return out;
  }

  function matchesCategory(game, categoryId) {
    if (!game) return false;
    const cat = String(categoryId || "all").toLowerCase();
    if (cat === "all") return true;
    if (String(game.category || "").toLowerCase() === cat) return true;
    const tags = getTagSet(game);
    if (cat === "multiplayer") {
      return (Number(game.maxPlayers) || 1) >= 2 || hasSplitBrain(game);
    }
    if (cat === "action") {
      return tags.has("action") || tags.has("fighting") || tags.has("party") || tags.has("arcade");
    }
    if (cat === "racing") {
      return tags.has("racing") || tags.has("runner") || tags.has("sports") || tags.has("rhythm");
    }
    if (cat === "fps") {
      return tags.has("fps") || String(game.controllerTemplate || "").toLowerCase() === "fps";
    }
    if (cat === "board") {
      return tags.has("board") || tags.has("card");
    }
    if (cat === "casual") {
      return tags.has("puzzle") || tags.has("strategy") || tags.has("casual");
    }
    return true;
  }

  function foldSearchText(input) {
    return String(input || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
  }

  function matchesSearch(game, query) {
    if (!game) return false;
    const raw = String(query || "").trim().toLowerCase();
    if (!raw) return true;
    const foldedQ = foldSearchText(raw);
    const fields = [
      game.name,
      game.id,
      game.name_i18n && game.name_i18n.en,
      game.name_i18n && game.name_i18n.vi,
      game.controllerTemplate,
    ];
    if (Array.isArray(game.tags)) {
      for (const tag of game.tags) fields.push(tag);
    }
    for (const f of fields) {
      if (!f) continue;
      const lower = String(f).toLowerCase();
      if (lower.includes(raw)) return true;
      if (foldedQ && foldSearchText(lower).includes(foldedQ)) return true;
    }
    return false;
  }

  function getCategoryCounts(games) {
    const list = Array.isArray(games) ? games : [];
    const counts = {};
    for (const c of CATEGORIES) {
      counts[c.id] = c.id === "all" ? list.length : list.filter((g) => matchesCategory(g, c.id)).length;
    }
    return counts;
  }

  function getGameMonogram(name) {
    const words = String(name || "")
      .trim()
      .split(/[\s\-_:/]+/)
      .filter(Boolean);
    if (!words.length) return "G";
    if (words.length === 1) return Array.from(words[0]).slice(0, 2).join("").toUpperCase();
    return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
  }

  if (document.documentElement) {
    document.documentElement.lang = currentLang;
  }

  global.GAME_I18N = {
    getLang: () => currentLang,
    normalizeLang,
    setLang,
    t,
    localizeGame,
    applyDom,
    mountToggle,
    onChange,
    CATEGORIES,
    resolvePlayCapabilities,
    supportsDirectPlay,
    supportsControllerPlay,
    hasSplitBrain,
    hasSensors,
    matchesCategory,
    matchesSearch,
    getCategoryCounts,
    getGameMonogram,
  };
})(window);
