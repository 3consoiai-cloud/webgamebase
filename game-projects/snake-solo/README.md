# Snake Solo

A small, standalone single-player snake game. It opens directly in the browser and does not need a room or phone controller.

This folder is already in the format accepted by the host Admin uploader:

- `game.json`: game metadata and artwork names.
- `player.html`: the standalone game entry point. It supports keyboard, mouse/touch gestures, and on-screen controls.
- `player.html`: the browser entry point used by the admin uploader.
- `icon.svg` and `cover.svg`: catalog artwork.

There is no compile step. In the Admin page, select this exact `snake-solo` folder. Set maximum players to `1`; the uploader expects `player.html` for a solo game. After upload it appears in the catalog with a **Chơi ngay** button and opens at `/play/snake-solo`.
