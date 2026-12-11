#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicGames = path.join(root, "public", "games");
const sourceGames = path.resolve(process.env.GAME_SOURCE_DIR || path.join(root, "..", "Games"));
const clean = process.argv.includes("--clean");

fs.mkdirSync(publicGames, { recursive: true });

if (clean) {
  for (const entry of fs.readdirSync(publicGames, { withFileTypes: true })) {
    const target = path.join(publicGames, entry.name);
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(target);
      console.log(`[local-games] Removed link: ${entry.name}`);
    }
  }
  process.exit(0);
}

if (!fs.existsSync(sourceGames)) {
  console.log(`[local-games] Source folder not found: ${sourceGames}`);
  console.log("[local-games] Set GAME_SOURCE_DIR to your shared Games folder if needed.");
  process.exit(0);
}

for (const entry of fs.readdirSync(sourceGames, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const source = path.join(sourceGames, entry.name);
  const target = path.join(publicGames, entry.name);
  if (fs.existsSync(target) || fs.lstatSync(target, { throwIfNoEntry: false })) {
    console.log(`[local-games] Skip existing public game: ${entry.name}`);
    continue;
  }
  try {
    fs.symlinkSync(source, target, "junction");
  } catch (error) {
    if (process.platform !== "win32") throw error;
    const result = spawnSync("cmd.exe", ["/c", "mklink", "/J", target, source], { stdio: "inherit" });
    if (result.status !== 0) throw error;
  }
  console.log(`[local-games] Linked ${entry.name}`);
}
