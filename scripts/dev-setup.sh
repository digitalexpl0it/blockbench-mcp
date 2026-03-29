#!/usr/bin/env bash
# Build shared + MCP server + Blockbench plugin; optionally install plugin and run the server.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_SRC="${ROOT}/apps/mcp-plugin/dist/mcp_socketio_plugin.js"
SERVER_ENTRY="${ROOT}/apps/mcp-server/dist/index.js"

INSTALL_PLUGIN=false
PLUGIN_MODE="copy"
PLUGIN_DIR="${BLOCKBENCH_PLUGINS_DIR:-}"
LOCALE=""
INTERACTIVE=false
RUN_SERVER=false
SKIP_PNPM_INSTALL=false
CONFIGURE_CLAUDE=false
CLAUDE_CONFIG_PATH="${CLAUDE_DESKTOP_CONFIG:-}"

usage() {
  cat <<'EOF'
Usage: scripts/dev-setup.sh [options]

  (default)             Run pnpm install, then pnpm run build:all
  --skip-pnpm-install   Skip pnpm install (faster when deps are already installed)
  --install-plugin      Copy or symlink mcp_socketio_plugin.js into Blockbench plugins dir
  --plugin-dir DIR      Plugins directory (or set BLOCKBENCH_PLUGINS_DIR)
  --copy                Copy plugin file (default with --install-plugin)
  --symlink             Symlink plugin file (handy for dev)
  --locale en|ko|both   With --run-server: sets BLOCKBENCH_MCP_LOCALE for server log language
  --run-server          After build, run node apps/mcp-server/dist/index.js (do not use while Claude
                        Desktop also starts the same MCP server — port 9999 conflict)
  --interactive         Prompt for locale and whether to install the plugin
  --configure-claude-desktop
                        Merge mcpServers.blockbench into Claude Desktop config (backup first)
  --claude-config PATH  Full path to claude_desktop_config.json (or set CLAUDE_DESKTOP_CONFIG)
  -h, --help            Show this help

Plugin UI language: Blockbench → File → Preferences → Settings → MCP Plugin.

Claude config paths (when not using --claude-config): Linux ~/.config/Claude/,
macOS ~/Library/Application Support/Claude/, Windows %APPDATA%/Claude/.
Restart Claude Desktop after changing the config.
EOF
}

die() {
  echo "error: $*" >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || return 1
}

check_prereqs() {
  if ! require_cmd node; then
    die "Node.js is not installed. Install Node.js 18+ (e.g. from https://nodejs.org/ or your package manager)."
  fi
  local major
  major="$(node -p "Number(process.versions.node.split('.')[0])" 2>/dev/null || echo 0)"
  if (( major < 18 )); then
    die "Node.js 18+ required (found $(node -v 2>/dev/null || echo unknown))."
  fi
  if ! require_cmd pnpm; then
    cat >&2 <<'EOF'
error: pnpm is not installed.

  Enable via corepack (matches packageManager in package.json):
    corepack enable
    corepack prepare pnpm@10.11.0 --activate

  Or: npm install -g pnpm
EOF
    exit 1
  fi
}

discover_plugin_dir() {
  local candidates=(
    "${BLOCKBENCH_PLUGINS_DIR:-}"
    "${XDG_CONFIG_HOME:-$HOME/.config}/Blockbench/plugins"
    "$HOME/.config/Blockbench/plugins"
    "$HOME/.config/blockbench/plugins"
  )
  local d
  for d in "${candidates[@]}"; do
    if [[ -n "$d" && -d "$d" ]]; then
      echo "$d"
      return 0
    fi
  done
  return 1
}

claude_desktop_config_default() {
  case "$(uname -s 2>/dev/null)" in
    Darwin)
      echo "$HOME/Library/Application Support/Claude/claude_desktop_config.json"
      ;;
    MINGW*|MSYS*|CYGWIN*)
      local ad="${APPDATA:-$HOME/AppData/Roaming}"
      echo "$ad/Claude/claude_desktop_config.json"
      ;;
    *)
      echo "${XDG_CONFIG_HOME:-$HOME/.config}/Claude/claude_desktop_config.json"
      ;;
  esac
}

resolve_claude_config_path() {
  if [[ -n "$CLAUDE_CONFIG_PATH" ]]; then
    echo "$CLAUDE_CONFIG_PATH"
    return 0
  fi
  claude_desktop_config_default
}

configure_claude_desktop() {
  local cfg
  cfg="$(resolve_claude_config_path)"
  [[ -n "$cfg" ]] || die "Could not resolve Claude Desktop config path"
  if [[ -f "$cfg" ]]; then
    local bak="${cfg}.bak.$(date +%Y%m%d%H%M%S)"
    cp "$cfg" "$bak"
    echo "Backed up Claude config -> $bak"
  else
    echo "No existing Claude config at $cfg (will create)"
    mkdir -p "$(dirname "$cfg")"
  fi
  node "$ROOT/scripts/merge-claude-mcp.js" "$cfg" "$SERVER_ENTRY" "${LOCALE:-}"
  echo "Restart Claude Desktop to pick up MCP changes."
}

install_plugin_file() {
  local dest_dir="$1"
  [[ -f "$PLUGIN_SRC" ]] || die "Plugin bundle missing. Build first: $PLUGIN_SRC"
  mkdir -p "$dest_dir"
  local dest="${dest_dir}/mcp_socketio_plugin.js"
  if [[ "$PLUGIN_MODE" == "symlink" ]]; then
    rm -f "$dest"
    ln -s "$PLUGIN_SRC" "$dest"
    echo "Symlinked plugin -> $dest"
  else
    cp -f "$PLUGIN_SRC" "$dest"
    echo "Copied plugin -> $dest"
  fi
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --install-plugin) INSTALL_PLUGIN=true ;;
    --plugin-dir)
      PLUGIN_DIR="${2:-}"
      [[ -n "$PLUGIN_DIR" ]] || die "--plugin-dir requires a directory"
      shift
      ;;
    --copy) PLUGIN_MODE="copy" ;;
    --symlink) PLUGIN_MODE="symlink" ;;
    --locale)
      LOCALE="${2:-}"
      [[ "$LOCALE" =~ ^(en|ko|both)$ ]] || die "--locale must be en, ko, or both"
      shift
      ;;
    --interactive) INTERACTIVE=true ;;
    --run-server) RUN_SERVER=true ;;
    --skip-pnpm-install) SKIP_PNPM_INSTALL=true ;;
    --configure-claude-desktop) CONFIGURE_CLAUDE=true ;;
    --claude-config)
      CLAUDE_CONFIG_PATH="${2:-}"
      [[ -n "$CLAUDE_CONFIG_PATH" ]] || die "--claude-config requires a file path"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "unknown option: $1 (use --help)"
      ;;
  esac
  shift
done

check_prereqs
cd "$ROOT"

if [[ "$INTERACTIVE" == true ]]; then
  if [[ -z "$LOCALE" ]]; then
    read -r -p "Server log language [en/ko/both] (default: both): " input_locale || true
    input_locale="${input_locale:-both}"
    [[ "$input_locale" =~ ^(en|ko|both)$ ]] || die "invalid locale: $input_locale"
    LOCALE="$input_locale"
  fi
  read -r -p "Install plugin into Blockbench plugins folder? [y/N]: " input_install || true
  if [[ "${input_install,,}" == "y" || "${input_install,,}" == "yes" ]]; then
    INSTALL_PLUGIN=true
    read -r -p "Use symlink instead of copy? [y/N]: " input_sym || true
    if [[ "${input_sym,,}" == "y" || "${input_sym,,}" == "yes" ]]; then
      PLUGIN_MODE="symlink"
    fi
  fi
  read -r -p "Add blockbench MCP entry to Claude Desktop claude_desktop_config.json? [y/N]: " input_claude || true
  if [[ "${input_claude,,}" == "y" || "${input_claude,,}" == "yes" ]]; then
    CONFIGURE_CLAUDE=true
  fi
fi

if [[ "$SKIP_PNPM_INSTALL" != true ]]; then
  echo "Running pnpm install..."
  pnpm install
fi

echo "Running pnpm run build:all..."
pnpm run build:all

[[ -f "$SERVER_ENTRY" ]] || die "Server build missing: $SERVER_ENTRY"
[[ -f "$PLUGIN_SRC" ]] || die "Plugin build missing: $PLUGIN_SRC"

if [[ "$INSTALL_PLUGIN" == true ]]; then
  target_dir=""
  if [[ -n "$PLUGIN_DIR" ]]; then
    target_dir="$PLUGIN_DIR"
  elif discovered="$(discover_plugin_dir)"; then
    target_dir="$discovered"
  else
    die "Could not find Blockbench plugins directory. Create it or set BLOCKBENCH_PLUGINS_DIR or use --plugin-dir DIR. Common paths: ~/.config/Blockbench/plugins"
  fi
  install_plugin_file "$target_dir"
fi

if [[ "$CONFIGURE_CLAUDE" == true ]]; then
  configure_claude_desktop
fi

if [[ "$RUN_SERVER" == true ]]; then
  export BLOCKBENCH_MCP_LOCALE="${LOCALE:-both}"
  export BLOCKBENCH_MCP_SOCKET_ONLY=1
  echo "Starting socket server (BLOCKBENCH_MCP_LOCALE=$BLOCKBENCH_MCP_LOCALE, BLOCKBENCH_MCP_SOCKET_ONLY=1)..."
  exec node "$SERVER_ENTRY"
fi

echo "Done. Plugin: $PLUGIN_SRC  Server: $SERVER_ENTRY"
