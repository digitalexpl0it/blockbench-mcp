#!/usr/bin/env node
/**
 * Merge mcpServers.blockbench into Claude Desktop config without dropping other keys.
 * Usage: node merge-claude-mcp.js <claude_desktop_config.json> <absolute-path-to-mcp-server-index.js> [locale]
 * locale: optional en|ko|both → sets env BLOCKBENCH_MCP_LOCALE on the server process
 */
"use strict";

const fs = require("fs");
const path = require("path");

const configPath = process.argv[2];
const serverJs = process.argv[3];
const localeArg = (process.argv[4] || "").trim();

if (!configPath || !serverJs) {
  console.error(
    "usage: merge-claude-mcp.js <claude_desktop_config.json> <absolute-path-to-index.js> [en|ko|both]"
  );
  process.exit(1);
}

if (!fs.existsSync(serverJs)) {
  console.error("error: server file not found:", serverJs);
  process.exit(1);
}

const absServer = path.resolve(serverJs);

let data = {};
if (fs.existsSync(configPath)) {
  const raw = fs.readFileSync(configPath, "utf8").trim();
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch (e) {
      console.error("error: invalid JSON in existing config:", e.message);
      process.exit(1);
    }
  }
}

if (typeof data !== "object" || data === null || Array.isArray(data)) {
  data = {};
}
if (
  !data.mcpServers ||
  typeof data.mcpServers !== "object" ||
  Array.isArray(data.mcpServers)
) {
  data.mcpServers = {};
}

const entry = { command: "node", args: [absServer] };
if (localeArg && ["en", "ko", "both"].includes(localeArg)) {
  entry.env = { BLOCKBENCH_MCP_LOCALE: localeArg };
}

data.mcpServers.blockbench = entry;

fs.mkdirSync(path.dirname(configPath), { recursive: true });
fs.writeFileSync(configPath, JSON.stringify(data, null, 2) + "\n", "utf8");
console.log("Updated mcpServers.blockbench in", configPath);
