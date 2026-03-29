export type LocaleMode = "en" | "ko" | "both";

export function normalizeLocaleMode(value: unknown): LocaleMode {
  if (value === "en" || value === "ko" || value === "both") return value;
  return "both";
}

export function pick(mode: LocaleMode, en: string, ko: string): string {
  if (mode === "en") return en;
  if (mode === "ko") return ko;
  return `${en} / ${ko}`;
}

export function panelTitle(mode: LocaleMode): string {
  return pick(mode, "MCP command history", "MCP 커맨드 기록");
}

export function emptyCommands(mode: LocaleMode): string {
  return pick(mode, "No commands yet.", "아직 커맨드 기록이 없습니다.");
}

export function commandCount(mode: LocaleMode, n: number): string {
  const en = `${n} ${n === 1 ? "command" : "commands"}`;
  const ko = `${n}개 커맨드`;
  return pick(mode, en, ko);
}

export function togglePanelAction(mode: LocaleMode): string {
  return pick(mode, "Toggle MCP command panel", "MCP 커맨드 패널 토글");
}

export function connectedLog(mode: LocaleMode): string {
  return pick(mode, "[MCP Plugin] Connected", "[MCP Plugin] 연결됨");
}
