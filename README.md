# BlockbenchMCP - Blockbench Model Context Protocol Integration

BlockbenchMCP connects Blockbench to Claude AI through the Model Context Protocol (MCP), allowing Claude to directly interact with and control Blockbench. This integration enables AI-assisted 3D modeling, texture creation, and block model manipulation.

## Origin and attribution

This codebase is based on **[blockbench-mcp](https://github.com/enfp-dev-studio/blockbench-mcp)** by **[enfp-dev-studio](https://github.com/enfp-dev-studio)**. The upstream Blockbench plugin metadata credits **enfpdev** as the author. Thank you to the original maintainers for publishing it under the **[MIT License](LICENSE)**.

This repository is a **modified fork**: it keeps the upstream design and adds community changes (for example deterministic `build:all`, `scripts/dev-setup.sh`, English/Korean UI and server log options, TypeScript build fixes for the server and plugin, and Linux-focused setup notes). If you want the unmodified upstream project, clone or fork **[enfp-dev-studio/blockbench-mcp](https://github.com/enfp-dev-studio/blockbench-mcp)**.

If you **republish** your own fork, you may do so under the terms of the MIT License: keep the copyright and permission notices from the [`LICENSE`](LICENSE) file (including upstream attribution), and add your own copyright line for material changes if you wish.

## 🚀 Features

- **Two-way communication**: Claude ↔ MCP (stdio) ↔ Node on **port 9999** ↔ Blockbench plugin (Socket.IO client)
- **Real-time command tracking**: Plugin panel logs socket events and MCP tool traffic
- **Project & outliner queries**: MCP tools return JSON for project metadata, outliner tree, and texture list
- **Model manipulation**: `blockbench_model_operations` — up to **100** ops: geometry, **UV** (`set_cube_face_uv`, `cube_map_autouv`), **textures** (`create_texture`, `apply_texture`, `texture_fill_rect`, `texture_linear_gradient`), **modes** (`switch_mode` edit/paint/animate), **animations** (`create_animation`, `add_keyframe`, `set_animation_length`) on bone groups
- **Exports**: `blockbench_export_model_json` (active format, e.g. Java item JSON), `blockbench_export_bedrock_animations` (`.animation.json` document)
- **Preset geometry**: `blockbench_create_simple_sword` for a quick Java block–style sword
- **Live feedback**: Each tool returns text; payloads often include a second JSON block

**Still not exposed via MCP** (use Blockbench UI or extend the plugin): mesh vertex/face editing, IK, particle/sound timeline keyframes, every dialog-driven action, and formats Blockbench does not expose through `compile()` / `AnimationCodec`.

## 🏗️ Components

The system consists of two main components:

1. **Blockbench Plugin** (`apps/mcp-plugin`): Connects **to** the Node server on **localhost:9999** as a Socket.IO **client**, executes tool commands inside Blockbench
2. **MCP Server** (`apps/mcp-server`): Node process that listens on **9999** for the plugin and speaks **MCP over stdio** to Claude Desktop

## 📦 Project Structure

```
blockbench-mcp/
├── apps/
│   ├── mcp-server/      # MCP server implementation
│   └── mcp-plugin/      # Blockbench plugin
└── packages/
    └── shared/          # Shared TypeScript types
```

## Installation

### Prerequisites

- **Blockbench** 4.0 or newer
- **Node.js** 18.0 or newer
- **pnpm** package manager

Install pnpm if you haven't already:
```bash
npm install -g pnpm
```

### 1. Clone and Setup

**Upstream (original):** [https://github.com/enfp-dev-studio/blockbench-mcp](https://github.com/enfp-dev-studio/blockbench-mcp)

```bash
git clone https://github.com/enfp-dev-studio/blockbench-mcp.git
cd blockbench-mcp
pnpm install
```

If you are using a **different fork** (for example your own GitHub copy), clone that repository URL instead and use its default branch.

### 2. Build the Project

Recommended (fixed order: `@shared` → `mcp-server` → `mcp-plugin`):

```bash
pnpm run build:all
```

All packages that define a `build` script:

```bash
pnpm build
```

#### Optional: `scripts/dev-setup.sh`

From the repo root, after [Prerequisites](#prerequisites) (Node 18+, pnpm — the script does **not** install them for you). Use `./scripts/dev-setup.sh --help` for every flag.

**Yes — the script can run the Socket.IO side in a terminal.** Pass **`--run-server`**: after a successful build it starts `node apps/mcp-server/dist/index.js` with **`BLOCKBENCH_MCP_SOCKET_ONLY=1`** (Socket.IO on port **9999** only — **no** MCP stdio on that process). **Claude Desktop** can still spawn a second `node` for MCP; it will **bridge** to this listener instead of failing with **`EADDRINUSE`**. Combine with **`--locale en`** (or `ko` / `both`) so server log messages match that language.

**Build only** (dependencies + compile, no plugin deploy, no server):

```bash
./scripts/dev-setup.sh
# or, if node_modules is already up to date:
./scripts/dev-setup.sh --skip-pnpm-install
```

**Build and install the plugin** (copy `mcp_socketio_plugin.js` into Blockbench’s plugins folder — adjust the path if yours differs):

```bash
./scripts/dev-setup.sh --install-plugin --plugin-dir ~/.config/Blockbench/plugins
```

If that directory already exists, you can omit `--plugin-dir` and rely on auto-discovery, or set `BLOCKBENCH_PLUGINS_DIR`. For development, add **`--symlink`** so rebuilds update the same file Blockbench loads.

**Build, install the plugin, run the MCP server with English logs** (one terminal; server runs in the foreground after install):

```bash
./scripts/dev-setup.sh --install-plugin --plugin-dir ~/.config/Blockbench/plugins --run-server --locale en
```

Omit `--install-plugin` / `--plugin-dir` if you only want **build + English server** (no copy into Blockbench):

```bash
./scripts/dev-setup.sh --run-server --locale en
```

**Interactive prompts** (asks for server log language and whether to install the plugin; add **`--run-server`** if you also want the script to start the MCP server after building):

```bash
./scripts/dev-setup.sh --interactive --run-server
```

**Plugin install directory:** `--install-plugin` only copies or symlinks the `.js` file into a folder. Blockbench still needs you to **register** the plugin once with **Load plugin from file** (see [Install the Blockbench Plugin](#3-install-the-blockbench-plugin)). Set `BLOCKBENCH_PLUGINS_DIR` or pass `--plugin-dir`; the script tries common Linux paths under `$XDG_CONFIG_HOME` / `~/.config` (e.g. `Blockbench/plugins`).

**Server log language** (terminal output from `apps/mcp-server`): `--locale` is applied when **`--run-server`** is used (sets `BLOCKBENCH_MCP_LOCALE`). To run **Socket.IO only** yourself: `BLOCKBENCH_MCP_SOCKET_ONLY=1 BLOCKBENCH_MCP_LOCALE=en node apps/mcp-server/dist/index.js`. To run **MCP + Socket.IO in one process** (typical when only Claude starts the server): `BLOCKBENCH_MCP_LOCALE=en node apps/mcp-server/dist/index.js` without `BLOCKBENCH_MCP_SOCKET_ONLY`. The Blockbench plugin UI language is separate: **File → Preferences → Settings → MCP Plugin**.

**Claude Desktop `claude_desktop_config.json` (optional):** after a successful build, add or update the `mcpServers.blockbench` entry automatically (existing file is backed up with a `.bak.TIMESTAMP` suffix; other keys such as `preferences` and other MCP servers are preserved):

```bash
./scripts/dev-setup.sh --configure-claude-desktop
./scripts/dev-setup.sh --configure-claude-desktop --locale en   # also set BLOCKBENCH_MCP_LOCALE for the server process
./scripts/dev-setup.sh --configure-claude-desktop --claude-config /path/to/claude_desktop_config.json
```

Override the config path anytime with **`--claude-config`** or the environment variable **`CLAUDE_DESKTOP_CONFIG`**. **Restart Claude Desktop** after the script runs. Interactive mode (**`--interactive`**) can ask whether to update the Claude config.

The merge logic lives in [`scripts/merge-claude-mcp.js`](scripts/merge-claude-mcp.js).

### 3. Install the Blockbench Plugin

Blockbench lists this plugin as **Local** after you load it from disk. Putting `mcp_socketio_plugin.js` in a plugins folder (for example via `./scripts/dev-setup.sh --install-plugin`) **does not replace** this step: you still need to load the file through Blockbench at least once so it appears under **Installed**.

1. **Build** the plugin bundle: `pnpm run build:all`, or `./scripts/dev-setup.sh` / `./scripts/dev-setup.sh --install-plugin --plugin-dir …` (see **Optional: scripts/dev-setup.sh** above). The file you need is:
   - `apps/mcp-plugin/dist/mcp_socketio_plugin.js`
2. Open **Blockbench**.
3. Go to **File → Plugins**. The Plugins window opens (Installed / Available tabs).
4. Click **Load plugin from file**: the control is the **document-with-plus (+)** icon in the toolbar next to the search field (not the cloud icon).

   ![Blockbench Plugins window — About tab for MCP Plugin](docs/images/blockbench-plugins-about.png)

5. In the file picker, choose **`mcp_socketio_plugin.js`** (from your repo’s `apps/mcp-plugin/dist/`, or from the folder where `--install-plugin` placed it).
6. The plugin should appear in the **Installed** list as **MCP Plugin** (tags: Local, mcp, ai, agent). Ensure it is **enabled** (green check / not disabled with the moon icon). Use **Reload** after rebuilding the `.js` file if you use a symlink or overwrite the same path.

   ![MCP Plugin details — identifier and source links](docs/images/blockbench-plugins-details.png)

7. **Optional UI language:** **File → Preferences → Settings → Program → MCP Plugin: display language** (English, Korean, or both).

**Repository / website** shown in the plugin details point to the [upstream project](https://github.com/enfp-dev-studio/blockbench-mcp); see [Origin and attribution](#origin-and-attribution) if you use a fork.

### 4. Claude Desktop Integration

**Automated (recommended after `pnpm run build:all`):** from the repo root, run:

```bash
./scripts/dev-setup.sh --skip-pnpm-install --configure-claude-desktop
```

Use **`--locale en`** (or `ko` / `both`) on the same command if you want `BLOCKBENCH_MCP_LOCALE` written into the MCP server entry’s `env`. Then **restart Claude Desktop**.

**Config file location:**
- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux**: `~/.config/Claude/claude_desktop_config.json`

**Manual configuration:** merge this into your existing JSON (keep other `mcpServers` and `preferences`). Replace the path with the **absolute** path to `apps/mcp-server/dist/index.js` in your clone:

```json
{
  "mcpServers": {
    "blockbench": {
      "command": "node",
      "args": [
        "/path/to/blockbench-mcp/apps/mcp-server/dist/index.js"
      ],
      "env": {
        "BLOCKBENCH_MCP_LOCALE": "en"
      }
    }
  }
}
```

Omit the `"env"` block if you are fine with the server default (`both`).

**Processes:** The usual setup is **one** `node …/dist/index.js` started by **Claude Desktop** — it speaks **MCP over stdio** and listens on **port 9999** for the Blockbench plugin. If you also run **`./scripts/dev-setup.sh --run-server`**, that terminal process is **Socket.IO only** (`BLOCKBENCH_MCP_SOCKET_ONLY=1`). When Claude starts the MCP server afterward, it detects port **9999** in use and runs in **bridge mode** (forwards tool calls to the terminal listener). **Do not** run two full servers (two processes **without** `BLOCKBENCH_MCP_SOCKET_ONLY` on the first): the second still hits **`EADDRINUSE`**. **Do not** run two **`--run-server`** terminals: the second exits because **9999** is already bound.

## Usage

### How the pieces connect

| Side | How it connects |
|------|------------------|
| **Claude Desktop** | Spawns `node …/dist/index.js` and talks **MCP on stdin/stdout** (binds **9999** if free, otherwise **bridges** to an existing listener on **9999**) |
| **Blockbench** | Plugin opens a **Socket.IO client** to **http://localhost:9999** |

You normally start MCP via **Claude** alone. A **terminal** `--run-server` is optional (debugging or always-on Socket.IO while Claude provides MCP).

### Typical workflow

1. **Restart Claude Desktop** after changing MCP config.
2. Open **Blockbench**, load and enable the **MCP Plugin** (it connects to port **9999** when the plugin loads).
3. In Claude, open the **Blockbench** MCP tools. Implemented tools:

   | Tool | Purpose |
   |------|---------|
   | **`blockbench_connection_status`** | Plugin reachable on port 9999 |
   | **`blockbench_get_project_info`** | Name, format, paths, counts (JSON) |
   | **`blockbench_get_outliner`** | Groups/cubes tree with geometry (JSON) |
   | **`blockbench_get_textures`** | Texture list (JSON) |
   | **`blockbench_get_command_history`** | Recent panel log events (JSON) |
   | **`blockbench_list_plugins`** | Registry plugins: id, title, version, installed/disabled, `contributesFormats`, install meta (JSON) |
   | **`blockbench_list_formats`** | All model format ids (for `new_project`), flags like `animation_mode`, `has_codec` (JSON) |
   | **`blockbench_model_operations`** | Batch (max 100): geometry, textures, UV, paint rects/gradients, mode switch, Bedrock-style keyframes |
   | **`blockbench_export_model_json`** | Compiled model JSON for current format (e.g. Java) |
   | **`blockbench_export_bedrock_animations`** | Bedrock `format_version` + `animations` JSON (`.animation.json`) |
   | **`blockbench_create_simple_sword`** | Preset 4-part sword (Java bounds) |
   | **`blockbench_hello`** | Smoke test status message |

### Optional: keep Socket.IO in a terminal (debugging or alongside Claude)

```bash
./scripts/dev-setup.sh --run-server --locale en
```

This holds **port 9999** for the plugin. **Claude** can still run the `blockbench` MCP entry: it will use **bridge mode** to that listener. If you **do not** use a terminal server, Claude’s process binds **9999** itself (single-process mode).

### Example prompts (Claude)

- “Use blockbench_connection_status, then blockbench_get_project_info.”
- “Use blockbench_get_outliner and describe the cubes.”
- “Use blockbench_model_operations to start a java_block project and add a cube from [0,0,0] to [8,8,8].”
- “Apply the texture named `stone` to all faces of the cube named `cube`.”
- “Create a 64×64 texture named `dragon`, then apply it to every face of the body cube.”
- “Use blockbench_get_command_history with limit 20.”
- “Call **blockbench_list_formats**, then **blockbench_model_operations** with `new_project` using an exact `format` id from the list.”
- “Use **blockbench_list_plugins** to confirm GeckoLib is installed and read **contributesFormats**.”

For **`blockbench_model_operations`**, see the tool description in Claude (max **100** ops; `new_project` only first, once). Unknown **`format`** ids **fail the batch** (no silent fallback to Generic Model)—use **`blockbench_list_formats`** first.

### Textures with Claude

#### Game-ready atlases (GeckoLib / entities — avoid “16×16 mush”)

Many formats default to **16×16** project texture size. If you only `create_texture` without raising resolution, Blockbench **downscales** your atlas and UVs stay tiny — the model looks like **flat-colored blocks**.

**Do this before** `texture_fill_rect` / gradients / detailed painting:

1. **`set_project_resolution`** — e.g. `{ "op": "set_project_resolution", "width": 128, "height": 128 }`  
   Optional `"modify_uv": true` (default): rescale existing UVs when changing size (needed after cubes exist).

2. **Or** `create_texture` with explicit **`width`** / **`height`** (e.g. `128`) in the **same** op — the plugin now **syncs project resolution** to that size first (and accepts numeric **strings** from JSON).  
   Optional `"modify_uv": false` if you must avoid UV rescaling (advanced).

3. **`apply_texture_all_cubes`** — `{ "op": "apply_texture_all_cubes", "texture": "dragon_skin", "faces": true }` applies the atlas to **every** cube in one op (no per-UUID loop).

4. Verify with **`blockbench_get_project_info`**: `textureWidth` / `textureHeight` should match your target (e.g. 128).

**Best-looking skins:** generate a **PNG** elsewhere, then `create_texture` with `"dataUrl": "data:image/png;base64,..."` — PNG dimensions are read from the file header when `width`/`height` are omitted. For maximum control, pass explicit `width`/`height` too.

#### Ops reference

1. **Create a texture** using  
   `{ "op": "create_texture", "name": "sword" }`  
   Optional: `"width"`, `"height"` (pixels, 1–4096; number or string; default = current **project** size), `"color"` (CSS flat fill), `"transparent": true`, or `"dataUrl"` for a full image import.

2. **Assign to one cube** —  
   `{ "op": "apply_texture", "texture": "sword", "targetName": "Blade", "faces": true }`  
   Either **`targetName`** or **`targetUuid`** works (name must be unique among cubes).

3. **Paint on the atlas**: `texture_fill_rect` and `texture_linear_gradient` (rects / gradients on the 2D texture).

4. Refine in Blockbench’s **Paint** tab for brush detail; or import PNG via `create_texture` + `dataUrl`.

### Java items vs Bedrock mobs (dragons, ogres)

- **`java_block`** matches **Java Edition block/item models** (the sword preset). Export with **`blockbench_export_model_json`** into your resource pack `assets/.../models/`. Those JSON files do **not** carry Bedrock-style skeletal animation.

- **Bedrock entities** (and many animated mobs): start a **Bedrock entity / animated** format in Blockbench (`new_project` with the correct `format` id). Use **`blockbench_list_formats`** to read the exact **`id`** string (and whether **`animation_mode`** is true). Build **bones** as **groups** and parent cubes under them. Use **`switch_mode` → `animate`**, **`create_animation`**, **`add_keyframe`** (`bone` = group name, `channel` = `rotation` | `position` | `scale`, `time`, `x`/`y`/`z`). Then **`blockbench_export_bedrock_animations`** to get a **`.animation.json`**-shaped document (`format_version` + `animations`).

- **GeckoLib / other plugins**: **`blockbench_list_plugins`** shows **`contributesFormats`** for plugins that register formats. Cross-check those ids with **`blockbench_list_formats`**, then call **`new_project`** with that **`format`** id. Model export uses **`blockbench_export_model_json`** when the active format’s codec supports **`compile()`**; GeckoLib-specific animation files may still require Blockbench’s own export UI if the codec differs from Bedrock.

- **Limits**: MCP does not cover **mesh** sculpting, **IK**, **particle/sound** keyframes, or every Blockbench dialog. Complex creatures may still need manual polish in Blockbench after Claude builds the first pass.

## 🔧 Development

### Development Mode

```bash
# Start both server and plugin in development mode
pnpm dev

# Or start individually
cd apps/mcp-server && pnpm dev
cd apps/mcp-plugin && pnpm dev
```

### Version Management

This project uses [Changesets](https://github.com/changesets/changesets) for version management:

```bash
# Record changes
pnpm changeset

# Update versions
pnpm version

# Build all packages (deterministic: use pnpm run build:all)
pnpm run build:all
```

## 🐛 Troubleshooting

- **`EADDRINUSE` / port 9999**: Only **one** process may **listen** on **9999**. **OK:** `--run-server` (socket-only) **+** Claude MCP (bridge). **Not OK:** two **full** servers (e.g. two Claudes, or `node dist/index.js` twice without `BLOCKBENCH_MCP_SOCKET_ONLY` on the holder), or two `--run-server` terminals. Stop the extra process or use **bridge** as documented above.
- **Connection issues**: Ensure the Blockbench plugin is loaded and Claude has restarted after config changes. Bridge mode requires the process on **9999** to be **this** repo’s server build (it must handle `mcp_bridge_*` events).
- **Port conflicts**: Something else on your machine (not this project) binding **9999** will block the server; free the port or change the port in source if you maintain a fork.
- **Plugin not loading**: Verify that the plugin file is properly built and Blockbench version is compatible
- **Command timeouts**: Try simplifying your requests or breaking them into smaller steps

## 🔧 Technical Details

### Communication Protocol

The system uses Socket.IO for real-time communication between components:

- **WebSocket connection** on port 9999
- **JSON-based commands** with type and payload structure
- **Event-driven architecture** for responsive interactions

### Architecture

- **Default:** Claude Desktop spawns **one** Node process: **MCP over stdio** and **Socket.IO server on :9999**. Blockbench’s plugin connects to **localhost:9999**.
- **Bridge:** A **`--run-server`** (or `BLOCKBENCH_MCP_SOCKET_ONLY=1`) process holds **:9999**. Claude’s Node cannot bind the port, so it runs **MCP stdio** and attaches as a **Socket.IO bridge client** to that listener; tool calls are forwarded to the Blockbench plugin on the same port.

## ⚠️ Limitations & Security Considerations

- The plugin allows executing code within Blockbench, which can be powerful but potentially risky
- Always save your work before using experimental features
- Complex operations might need to be broken down into smaller steps
- Network communication happens over localhost only for security

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details. Upstream copyright is attributed there; redistribution is allowed provided you include the license and notices.

## Acknowledgments

- **Original project:** [enfp-dev-studio/blockbench-mcp](https://github.com/enfp-dev-studio/blockbench-mcp) — [enfp-dev-studio](https://github.com/enfp-dev-studio) / **enfpdev** (plugin author in upstream metadata).
- Inspired by [BlenderMCP](https://github.com/ahujasid/blender-mcp).
- Built with the [Model Context Protocol](https://modelcontextprotocol.io/).
- Thanks to the Blockbench community for the 3D modeling tool.

---

**Disclaimer:** This is a third-party integration and not officially affiliated with Blockbench.
