#!/usr/bin/env node
/** Minimal smoke test for the self-hosted browser-game platform. */

const baseUrl = String(process.env.GAMEHUB_BASE_URL || "http://127.0.0.1:8787").replace(/\/$/, "");

async function check(path, expectedStatus = 200) {
  const response = await fetch(`${baseUrl}${path}`);
  if (response.status !== expectedStatus) {
    throw new Error(`${path}: expected ${expectedStatus}, got ${response.status}`);
  }
  return response;
}

async function main() {
  const manifest = await (await check("/api/games")).json();
  if (!Array.isArray(manifest.games)) throw new Error("/api/games must return a games array");

  const client = await (await check("/game-client.js")).text();
  if (!client.includes("class GameClient")) throw new Error("game-client.js is missing GameClient");

  console.log(`PASS: self-hosted catalog and game bridge are available (${manifest.games.length} static games)`);
}

main().catch((error) => {
  console.error(`SMOKE TEST FAILED: ${error.message}`);
  process.exitCode = 1;
});
