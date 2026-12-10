# Snake Solo

A small, standalone single-player snake game. It opens directly in the browser and does not need a room or AirConsole controller.

This folder is already in the format accepted by the host Admin uploader:

- `game.json`: game metadata and artwork names.
- `player.html`: the standalone game entry point. It supports keyboard, mouse/touch gestures, and on-screen controls.
- `screen.html` and `controller.html`: the older optional AirConsole sample pages; they are not used by this solo version.
- `icon.svg` and `cover.svg`: catalog artwork.

There is no compile step. In the Admin page, select this exact `snake-solo` folder. Set maximum players to `1`; the uploader expects `player.html` for a solo game. After upload it appears in the catalog with a **Chơi ngay** button and opens at `/play/snake-solo`.
