#!/usr/bin/env node
/**
 * Scans public/games/<id>/ for folders containing screen.html + controller.html
 * (+ optional game.json with name_i18n/description_i18n & translation.json)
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

function buildGamesManifest() {
  const games = [];

  if (fs.existsSync(GAMES_DIR)) {
    const entries = fs.readdirSync(GAMES_DIR, { withFileTypes: true });
    for (const entry of entries) {
      const id = entry.name;
      const dir = path.join(GAMES_DIR, id);
      const isDirectory = entry.isDirectory() || (includeLocalLinks && entry.isSymbolicLink() && fs.statSync(dir).isDirectory());
      if (!isDirectory) continue;
      const screenHtml = path.join(dir, "screen.html");
      const ctrlHtml = path.join(dir, "controller.html");
      if (!fs.existsSync(screenHtml) || !fs.existsSync(ctrlHtml)) continue;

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

      games.push({
        id,
        name: defaultName,
        name_i18n,
        description: defaultDesc,
        description_i18n,
        author: meta.author || "Self-Hosted Developer",
        minPlayers: Number(meta.minPlayers) || 1,
        maxPlayers: Number(meta.maxPlayers) || 8,
        orientation: meta.orientation || "landscape",
        accent: meta.accent || "#22d3ee",
        iconUrl,
        backgroundUrl,
        tags: Array.isArray(meta.tags) ? meta.tags : ["Cloudflare"],
        hasTranslation,
        screenUrl: `/games/${encodeURIComponent(id)}/screen.html`,
        controllerUrl: `/games/${encodeURIComponent(id)}/controller.html`,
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
