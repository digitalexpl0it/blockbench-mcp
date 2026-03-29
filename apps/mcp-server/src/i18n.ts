export type LocaleMode = "en" | "ko" | "both";

export function serverLocaleMode(): LocaleMode {
  const raw = (process.env.BLOCKBENCH_MCP_LOCALE || "both").toLowerCase();
  if (raw === "en" || raw === "ko" || raw === "both") return raw;
  return "both";
}

export function pick(mode: LocaleMode, en: string, ko: string): string {
  if (mode === "en") return en;
  if (mode === "ko") return ko;
  return `${en} / ${ko}`;
}
