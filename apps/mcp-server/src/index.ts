import { createServer } from "http";
import { randomUUID } from "crypto";
import { Server } from "socket.io";
import type { Socket } from "socket.io";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import type { ToolCommand, ToolResultPayload, ToolType } from "@shared/types";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { pick, serverLocaleMode } from "./i18n";

const PORT = 9999;
const locale = serverLocaleMode();

/** Logs must go to stderr: stdout is reserved for MCP JSON-RPC when using stdio. */
function log(...args: unknown[]) {
  console.error(...args);
}

function isBridgeSocket(socket: Socket): boolean {
  return (socket.data as { bridge?: boolean }).bridge === true;
}

const readySocketIds = new Set<string>();

type PendingEntry = {
  resolve: (v: ToolResultPayload) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const pendingResults = new Map<string, PendingEntry>();

function settleToolResult(payload: ToolResultPayload) {
  const entry = pendingResults.get(payload.requestId);
  if (!entry) return;
  clearTimeout(entry.timer);
  pendingResults.delete(payload.requestId);
  entry.resolve(payload);
}

function waitForToolResult(
  requestId: string,
  timeoutMs: number
): Promise<ToolResultPayload> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingResults.delete(requestId);
      reject(
        new Error(
          `Timed out after ${timeoutMs}ms waiting for Blockbench plugin (tool_result)`
        )
      );
    }, timeoutMs);
    pendingResults.set(requestId, { resolve, reject, timer });
  });
}

let masterIo: Server | null = null;
let bridgeClient: ClientSocket | null = null;

function pickBlockbenchSocket(): Socket | undefined {
  if (!masterIo) return undefined;
  for (const id of readySocketIds) {
    const s = masterIo.sockets.sockets.get(id);
    if (s?.connected && !isBridgeSocket(s)) return s;
  }
  return undefined;
}

function attachSocketHandlers(io: Server) {
  io.on("connection", (socket) => {
    log(
      `${pick(locale, "[MCP] Client connected", "[MCP] 클라이언트 연결됨")}:`,
      socket.id
    );

    socket.on("mcp_bridge_register", (_payload, cb) => {
      if (typeof cb !== "function") return;
      (socket.data as { bridge?: boolean }).bridge = true;
      log(
        pick(
          locale,
          "[MCP] MCP bridge client registered (Claude secondary process)",
          "[MCP] MCP 브리지 클라이언트 등록"
        ),
        socket.id
      );
      cb({ ok: true });
    });

    socket.on("mcp_bridge_status", (cb) => {
      if (typeof cb !== "function") return;
      if (!isBridgeSocket(socket)) {
        cb({ ok: false, error: "not a bridge client" });
        return;
      }
      cb({
        ok: true,
        connected: pickBlockbenchSocket() !== undefined,
      });
    });

    socket.on(
      "mcp_bridge_invoke",
      (payload: { command: ToolCommand }, cb) => {
        if (typeof cb !== "function") return;
        if (!isBridgeSocket(socket)) {
          cb({ ok: false, error: "not a bridge client" });
          return;
        }
        void (async () => {
          try {
            const target = pickBlockbenchSocket();
            if (!target) {
              cb({ ok: false, error: "No Blockbench plugin connected." });
              return;
            }
            const requestId =
              payload.command.requestId ?? randomUUID();
            const cmd: ToolCommand = {
              ...payload.command,
              requestId,
            };
            const pr = waitForToolResult(requestId, 120_000);
            target.emit("tool_command", cmd);
            const r = await pr;
            cb({ ok: true, result: r });
          } catch (e) {
            cb({
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        })();
      }
    );

    socket.on("tool_result", (payload: ToolResultPayload) => {
      if (payload?.requestId) settleToolResult(payload);
    });

    socket.on("client_ready", () => {
      if (isBridgeSocket(socket)) return;
      readySocketIds.add(socket.id);
      log(
        pick(
          locale,
          "[MCP] Blockbench plugin ready (client_ready)",
          "[MCP] Blockbench 플러그인 준비됨 (client_ready)"
        )
      );
    });

    socket.on("disconnect", () => {
      readySocketIds.delete(socket.id);
    });
  });
}

function tryBindMaster(): Promise<Server | null> {
  const srv = createServer();
  return new Promise((resolve, reject) => {
    const onErr = (err: NodeJS.ErrnoException) => {
      srv.off("error", onErr);
      if (err.code === "EADDRINUSE") {
        srv.close(() => resolve(null));
      } else {
        reject(err);
      }
    };
    srv.on("error", onErr);
    srv.listen(PORT, () => {
      srv.off("error", onErr);
      const io = new Server(srv, { cors: { origin: "*" } });
      masterIo = io;
      attachSocketHandlers(io);
      const msg = pick(locale, "[MCP] Server started", "[MCP] 서버 시작");
      log(`${msg}: http://localhost:${PORT} (Socket.IO for Blockbench)`);
      resolve(io);
    });
  });
}

async function connectBridgeClient(): Promise<ClientSocket> {
  const url = `http://127.0.0.1:${PORT}`;
  const s = ioClient(url, {
    transports: ["websocket", "polling"],
    reconnectionAttempts: 5,
    reconnectionDelay: 300,
  });

  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => {
      reject(new Error(`Bridge connect timeout (${url})`));
    }, 10_000);
    s.once("connect", () => {
      clearTimeout(t);
      resolve();
    });
    s.once("connect_error", (e) => {
      clearTimeout(t);
      reject(e);
    });
  });

  await new Promise<void>((resolve, reject) => {
    s.timeout(8000).emit("mcp_bridge_register", {}, (err: Error, res: { ok?: boolean }) => {
      if (err) {
        reject(err);
        return;
      }
      if (!res?.ok) {
        reject(new Error("mcp_bridge_register rejected (update the process holding port 9999 to this version)"));
        return;
      }
      resolve();
    });
  });

  log(
    pick(
      locale,
      "[MCP] Connected to existing Socket.IO server (bridge mode for Claude)",
      "[MCP] 기존 Socket.IO 서버에 브리지 연결"
    )
  );
  return s;
}

async function queryPluginConnected(): Promise<boolean> {
  if (bridgeClient?.connected) {
    return new Promise((resolve, reject) => {
      bridgeClient!.timeout(8000).emit(
        "mcp_bridge_status",
        (err: Error, res: { ok?: boolean; connected?: boolean }) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(!!res?.connected);
        }
      );
    });
  }
  return pickBlockbenchSocket() !== undefined;
}

async function invokePluginTool(
  tool: ToolType,
  input: Record<string, unknown>,
  opts?: { timeoutMs?: number; fallbackMessage?: string }
): Promise<CallToolResultShape> {
  const timeoutMs = opts?.timeoutMs ?? 25_000;
  const fallbackMessage = opts?.fallbackMessage ?? "Tool finished.";
  const requestId = randomUUID();
  const command: ToolCommand = {
    tool,
    input,
    requestId,
  };

  if (bridgeClient?.connected) {
    return new Promise((resolve, reject) => {
      bridgeClient!.timeout(timeoutMs + 5000).emit(
        "mcp_bridge_invoke",
        { command },
        (err: Error, res: BridgeInvokeResponse) => {
          if (err) {
            reject(err);
            return;
          }
          if (!res?.ok) {
            resolve({
              isError: true,
              content: [
                {
                  type: "text",
                  text: res?.error || "Bridge invoke failed",
                },
              ],
            });
            return;
          }
          const r = res.result!;
          resolve(toolPayloadToContent(r, fallbackMessage));
        }
      );
    });
  }

  const socket = pickBlockbenchSocket();
  if (!socket) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: "No Blockbench plugin connected on port 9999. Connect Blockbench first, then retry.",
        },
      ],
    };
  }

  const resultPromise = waitForToolResult(requestId, timeoutMs);
  socket.emit("tool_command", command);

  try {
    const result = await resultPromise;
    return toolPayloadToContent(result, fallbackMessage);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      isError: true,
      content: [{ type: "text", text: msg }],
    };
  }
}

async function invokeHelloWorld(name?: string): Promise<CallToolResultShape> {
  return invokePluginTool("hello_world", { ...(name != null ? { name } : {}) }, {
    fallbackMessage: "Hello shown in Blockbench.",
  });
}

type BridgeInvokeResponse = {
  ok: boolean;
  error?: string;
  result?: ToolResultPayload;
};

type CallToolResultShape = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

function toolPayloadToContent(
  r: ToolResultPayload,
  fallbackMessage: string
): CallToolResultShape {
  if (!r.ok) {
    return {
      isError: true,
      content: [
        { type: "text", text: r.error || "Blockbench reported failure" },
      ],
    };
  }
  const parts: { type: "text"; text: string }[] = [
    { type: "text", text: r.message || fallbackMessage },
  ];
  if (r.data) {
    parts.push({ type: "text", text: r.data });
  }
  return { content: parts };
}

async function startMcp(): Promise<void> {
  const bridgeHint =
    bridgeClient !== null
      ? " (this Claude process is in bridge mode to another node holding port 9999)"
      : "";

  const mcp = new McpServer(
    { name: "blockbench-mcp", version: "0.0.1" },
    {
      instructions:
        "Blockbench MCP: blockbench_connection_status first. Discovery: blockbench_list_formats (format ids for new_project), blockbench_list_plugins (installed plugins + contributesFormats). Inspect: get_project_info (textureWidth/Height), get_outliner, get_textures. Edit: blockbench_model_operations — for game-ready skins use set_project_resolution or create_texture with explicit width/height so atlases are not stuck at 16×16; apply_texture_all_cubes applies atlas to all cubes. Export: blockbench_export_model_json, blockbench_export_bedrock_animations. new_project rejects unknown format ids. Bridge: dev-setup --run-server if used." +
        bridgeHint,
    }
  );

  mcp.registerTool(
    "blockbench_connection_status",
    {
      description:
        "Check whether the Blockbench MCP plugin is connected (Socket.IO on localhost:9999).",
    },
    async () => {
      try {
        const ok = await queryPluginConnected();
        return {
          content: [
            {
              type: "text",
              text: ok
                ? "Blockbench plugin is connected."
                : "No Blockbench plugin connected. Open Blockbench, load mcp_socketio_plugin.js, enable it, and ensure something is listening on port 9999.",
            },
          ],
        };
      } catch (e) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text:
                e instanceof Error
                  ? e.message
                  : "Could not query bridge / connection status.",
            },
          ],
        };
      }
    }
  );

  mcp.registerTool(
    "blockbench_hello",
    {
      description:
        "Show a hello status message inside Blockbench. Requires the MCP plugin connected.",
      inputSchema: {
        name: z
          .string()
          .optional()
          .describe("Optional name to show in the Blockbench status message"),
      },
    },
    async (args) => {
      return invokeHelloWorld(args.name);
    }
  );

  mcp.registerTool(
    "blockbench_create_simple_sword",
    {
      description:
        "Create a simple Minecraft-style sword in Blockbench: new Java Block/Item project (unless newProject is false), then a Sword group with Blade, Crossguard, Handle, and Pommel cubes using proportions within Java model bounds [-16,32]. Requires the MCP plugin.",
      inputSchema: {
        newProject: z
          .boolean()
          .optional()
          .describe(
            "If true (default), start a fresh java_block project. If false, insert into the current project."
          ),
      },
    },
    async (args) => {
      const input: Record<string, unknown> = {};
      if (args.newProject !== undefined) {
        input.newProject = args.newProject;
      }
      return invokePluginTool("create_simple_sword", input, {
        timeoutMs: 30_000,
        fallbackMessage: "Sword geometry created in Blockbench.",
      });
    }
  );

  mcp.registerTool(
    "blockbench_get_project_info",
    {
      description:
        "Read current Blockbench project: name, format, paths, texture size, counts of cubes/groups/textures/animations. Returns JSON in the second text block.",
    },
    async () => invokePluginTool("get_project_info", {}, { timeoutMs: 15_000 })
  );

  mcp.registerTool(
    "blockbench_get_outliner",
    {
      description:
        "Export the outliner tree from Blockbench (groups and cubes with uuid, name, from/to, origin, rotation). JSON in the second text block.",
    },
    async () => invokePluginTool("get_outliner", {}, { timeoutMs: 20_000 })
  );

  mcp.registerTool(
    "blockbench_get_textures",
    {
      description:
        "List textures in the current project (uuid, name, id, path, size, render_mode). JSON in the second text block.",
    },
    async () => invokePluginTool("get_textures", {}, { timeoutMs: 15_000 })
  );

  mcp.registerTool(
    "blockbench_get_command_history",
    {
      description:
        "Return recent MCP/Socket.IO events shown in the plugin command history panel (timestamps, event names, payloads). JSON in the second text block.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Max events to return (default 30, max 100)"),
      },
    },
    async (args) => {
      const input: Record<string, unknown> = {};
      if (args.limit !== undefined) input.limit = args.limit;
      return invokePluginTool("get_command_history", input, {
        timeoutMs: 15_000,
        fallbackMessage: "Command history returned.",
      });
    }
  );

  mcp.registerTool(
    "blockbench_list_plugins",
    {
      description:
        "List Blockbench plugins from the registry (id, title, author, version, installed, disabled, contributesFormats, install source/path). JSON in the second text block. Use contributesFormats with blockbench_list_formats to pick new_project format ids (e.g. GeckoLib).",
    },
    async () =>
      invokePluginTool("list_plugins", {}, { timeoutMs: 15_000 })
  );

  mcp.registerTool(
    "blockbench_list_formats",
    {
      description:
        "List all registered model formats (id, name, category, targets, animation_mode, has_codec, etc.). JSON in the second text block. Use the exact \"id\" string as new_project \"format\" in blockbench_model_operations — unknown ids error (no silent fallback to Generic Model).",
    },
    async () =>
      invokePluginTool("list_formats", {}, { timeoutMs: 15_000 })
  );

  const modelOpEntry = z.record(z.string(), z.any());

  mcp.registerTool(
    "blockbench_model_operations",
    {
      description: `Apply modeling steps in Blockbench (max 100 per call). Order matters. new_project only as first op, once. new_project format must be an exact id from blockbench_list_formats (invalid id fails the batch).
Geometry: new_project, create_group, create_cube, delete_element, update_cube.
Textures / game-ready atlas: set_project_resolution (width, height, modify_uv default true) BEFORE painting so the project is not stuck at 16×16. create_texture: width/height accept numbers OR strings; they raise project resolution automatically; optional modify_uv (default true) rescales UVs when resizing. PNG dataUrl imports parse IHDR to set resolution when width/height omitted. apply_texture (targetName OR targetUuid per cube), apply_texture_all_cubes (same faces arg as apply_texture). texture_fill_rect, texture_linear_gradient (texture= name|uuid; rect x,y,width,height; colors CSS).
UV: set_cube_face_uv (face north|south|east|west|up|down, uv [u0,v0,u1,v1]), cube_map_autouv (targetName or targetUuid; optional autouv 0|1|2).
Animation (bone-rig formats e.g. Bedrock entity): switch_mode ("edit"|"paint"|"animate"), create_animation (name, length?, loop once|hold|loop), add_keyframe (animation, bone=group name, channel rotation|position|scale, time, x,y,z, interpolation?), set_animation_length.
Then blockbench_export_bedrock_animations for .animation.json.`,
      inputSchema: {
        operations: z
          .array(modelOpEntry)
          .min(1)
          .max(100)
          .describe("Ordered list of operation objects, each with an op field"),
      },
    },
    async (args) =>
      invokePluginTool(
        "model_operations",
        { operations: args.operations } as Record<string, unknown>,
        {
          timeoutMs: 120_000,
          fallbackMessage: "Model operations applied.",
        }
      )
  );

  mcp.registerTool(
    "blockbench_export_model_json",
    {
      description:
        "Compile the current Blockbench project to the active format’s model JSON (e.g. Java block/item when Format is java_block). Returns JSON text in the second content block. Save into assets/.../models/ in a resource pack.",
    },
    async () =>
      invokePluginTool("export_model_json", {}, { timeoutMs: 45_000 })
  );

  mcp.registerTool(
    "blockbench_export_bedrock_animations",
    {
      description:
        "Compile animations to a Bedrock animation file: { format_version, animations: { ... } }. Use with Bedrock/animated formats. Optional names[] filters which animations to include; omit to export all. Save as .animation.json.",
      inputSchema: {
        names: z
          .array(z.string())
          .optional()
          .describe("Animation names to include; default all project animations"),
      },
    },
    async (args) => {
      const input: Record<string, unknown> = {};
      if (args.names !== undefined) input.names = args.names;
      return invokePluginTool("export_bedrock_animations", input, {
        timeoutMs: 45_000,
      });
    }
  );

  const transport = new StdioServerTransport();
  await mcp.connect(transport);
  log("[MCP] Stdio transport connected (Claude Desktop / MCP clients)");
}

async function hangForever(): Promise<never> {
  return new Promise(() => {});
}

async function main() {
  const socketOnly =
    process.env.BLOCKBENCH_MCP_SOCKET_ONLY === "1" ||
    process.env.BLOCKBENCH_MCP_SOCKET_ONLY === "true";

  if (socketOnly) {
    const io = await tryBindMaster();
    if (!io) {
      log(
        `[blockbench-mcp] Port ${PORT} is already in use. Stop the other node process, or do not run Claude MCP and --run-server at the same time on the same port without bridge support.`
      );
      process.exit(1);
    }
    log(
      "[blockbench-mcp] Socket-only mode (BLOCKBENCH_MCP_SOCKET_ONLY): Blockbench can use port",
      PORT,
      "— no stdin MCP on this process. Use Claude Desktop to spawn a separate MCP process, or stop this when testing Claude."
    );
    await hangForever();
    return;
  }

  const io = await tryBindMaster();
  if (io) {
    log(
      "[MCP] Master mode: MCP stdio + Socket.IO on this process (preferred for Claude-only use)."
    );
  } else {
    log(
      `[blockbench-mcp] Port ${PORT} in use — starting Claude MCP in bridge mode (forwarding tool calls to the existing server).`
    );
    try {
      bridgeClient = await connectBridgeClient();
    } catch (e) {
      log(
        "[blockbench-mcp] Bridge failed:",
        e instanceof Error ? e.message : e
      );
      log(
        "[blockbench-mcp] Stop whatever holds port",
        PORT,
        "(e.g. Ctrl+C in `./scripts/dev-setup.sh --run-server`) or start only the Claude MCP server."
      );
      process.exit(1);
    }
  }

  await startMcp();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
