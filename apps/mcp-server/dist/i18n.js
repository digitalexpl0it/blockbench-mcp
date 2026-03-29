"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.serverLocaleMode = serverLocaleMode;
exports.pick = pick;
function serverLocaleMode() {
    const raw = (process.env.BLOCKBENCH_MCP_LOCALE || "both").toLowerCase();
    if (raw === "en" || raw === "ko" || raw === "both")
        return raw;
    return "both";
}
function pick(mode, en, ko) {
    if (mode === "en")
        return en;
    if (mode === "ko")
        return ko;
    return `${en} / ${ko}`;
}
