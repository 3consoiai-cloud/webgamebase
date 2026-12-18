#!/usr/bin/env node
/**
 * Scans public/games/<id>/ for folders containing screen.html + controller.html
 * and/or player.html (+ optional game.json with name_i18n/description_i18n & translation.json)
 * and writes public/api/games.json for Workers Static Assets.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const GAMES_DIR = path.join(ROOT_DIR, "public", "games");
const OUTPUT_FILE = path.join(ROOT_DIR, "public", "api", "games.json");
const includeLocalLinks = process.argv.includes("--include-local");

function resolveGameAssetUrl(dir, id, explicitPath, fallbacks) {
  const candidates = [];
  if (typeof explicitPath === "string" && explicitPath.trim()) {
    candidates.push(explicitPath.trim());
  }
  for (const fb of fallbacks) candidates.push(fb);
  for (const rel of candidates) {
    if (/^https?:\/\//i.test(rel) || rel.startsWith("/")) return rel;
    const normalized = rel.replace(/^\.?\//, "").replace(/\\/g, "/");
    if (normalized.includes("..")) continue;
    const full = path.join(dir, normalized);
    if (fs.existsSync(full)) {
      const encoded = normalized.split("/").map(encodeURIComponent).join("/");
      return `/games/${encodeURIComponent(id)}/${encoded}`;
    }
  }
  return null;
}

function resolvePlayCapabilities(meta, files = null) {
  const hasRoomBundle = files
    ? Boolean(files.hasRoomBundle)
    : Boolean(meta?.screenUrl && meta?.controllerUrl);
  const hasPlayerHtml = files
    ? Boolean(files.hasPlayerHtml)
    : Boolean(meta?.playerUrl);
  const hasScreenHtml = files
    ? Boolean(files.hasScreenHtml)
    : Boolean(meta?.screenUrl);

  let allowControllerPlay =
    typeof meta?.allowControllerPlay === "boolean"
      ? (meta.allowControllerPlay && hasRoomBundle)
      : hasRoomBundle;
  let allowDirectPlay =
    typeof meta?.allowDirectPlay === "boolean"
      ? (meta.allowDirectPlay && (hasPlayerHtml || hasScreenHtml))
      : hasPlayerHtml;

  if (!allowDirectPlay && !allowControllerPlay) {
    if (meta?.allowControllerPlay === false && meta?.allowDirectPlay === undefined && (hasPlayerHtml || hasScreenHtml)) {
      allowDirectPlay = true;
      allowControllerPlay = false;
    } else if (hasRoomBundle) {
      allowControllerPlay = true;
      allowDirectPlay = hasPlayerHtml;
    } else {
      allowDirectPlay = true;
      allowControllerPlay = false;
    }
  }

  return { allowDirectPlay, allowControllerPlay };
}

function buildGamesManifest() {
  const games = [];

  if (fs.existsSync(GAMES_DIR)) {
    const entries = fs.readdirSync(GAMES_DIR, { withFileTypes: true });
    for (const entry of entries) {
      const id = entry.name;
      const dir = path.join(GAMES_DIR, id);
      const isDirectory = entry.isDirectory() || (includeLocalLinks && entry.isSymbolicLink() && fs.statSync(dir).isDirectory());
      if (!isDirectory) continue;
      const hasScreenHtml = fs.existsSync(path.join(dir, "screen.html"));
      const hasControllerHtml = fs.existsSync(path.join(dir, "controller.html"));
      const hasRoomBundle = hasScreenHtml && hasControllerHtml;
      const hasPlayerHtml = fs.existsSync(path.join(dir, "player.html"));
      if (!hasRoomBundle && !hasPlayerHtml) continue;

      let meta = {};
      const metaPath = path.join(dir, "game.json");
      if (fs.existsSync(metaPath)) {
        try {
          meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
        } catch (err) {
          console.warn(`[build-games] Warning: invalid game.json in ${id}:`, err.message);
          meta = {};
        }
      }

      const defaultName =
        meta.name ||
        id.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const defaultDesc = meta.description || "HTML5 Browser Game";

      const name_i18n =
        meta.name_i18n && typeof meta.name_i18n === "object"
          ? { en: meta.name_i18n.en || defaultName, ...meta.name_i18n }
          : { en: defaultName };
      const description_i18n =
        meta.description_i18n && typeof meta.description_i18n === "object"
          ? { en: meta.description_i18n.en || defaultDesc, ...meta.description_i18n }
          : { en: defaultDesc };

      const hasTranslation = fs.existsSync(path.join(dir, "translation.json"));
      const iconUrl = resolveGameAssetUrl(dir, id, meta.icon, ["icon.svg", "icon.png", "icon.webp", "icon.jpg"]);
      const backgroundUrl = resolveGameAssetUrl(dir, id, meta.background || meta.cover, [
        "cover.svg",
        "cover.jpg",
        "cover.png",
        "cover.webp",
        "background.jpg",
        "background.png",
        "background.svg",
      ]);

      const { allowDirectPlay, allowControllerPlay } = resolvePlayCapabilities(meta, {
        hasRoomBundle,
        hasPlayerHtml,
        hasScreenHtml,
      });
      const encodedId = encodeURIComponent(id);
      const screenUrl = allowControllerPlay ? `/games/${encodedId}/screen.html` : null;
      const controllerUrl = allowControllerPlay ? `/games/${encodedId}/controller.html` : null;
      const playerUrl = allowDirectPlay
        ? (hasPlayerHtml
            ? `/games/${encodedId}/player.html`
            : (hasScreenHtml ? `/games/${encodedId}/screen.html` : null))
        : null;
      const requiresRoom = allowControllerPlay && !allowDirectPlay;

      games.push({
        id,
        name: defaultName,
        name_i18n,
        description: defaultDesc,
        description_i18n,
        author: meta.author || "Self-Hosted Developer",
        minPlayers: Number(meta.minPlayers) || 1,
        maxPlayers: Number(meta.maxPlayers) || (allowControllerPlay ? 8 : 1),
        orientation: meta.orientation || "landscape",
        accent: meta.accent || "#22d3ee",
        iconUrl,
        backgroundUrl,
        tags: Array.isArray(meta.tags) ? meta.tags : ["Cloudflare"],
        hasTranslation,
        allowDirectPlay,
        allowControllerPlay,
        requiresRoom,
        playerUrl,
        screenUrl,
        controllerUrl,
      });
    }
  }

  games.sort((a, b) => a.name.localeCompare(b.name));

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  const payload = {
    generatedAt: new Date().toISOString(),
    games,
  };
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(
    `[build-games] Generated public/api/games.json with ${games.length} game(s): ${
      games.map((g) => g.id).join(", ") || "(none)"
    }`
  );
}

buildGamesManifest();
