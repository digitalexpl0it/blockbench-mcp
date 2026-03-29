// Register the plugin and define what it adds

import { io } from "socket.io-client";
import { ToolType } from "@shared/types";
import {
  mcpExportBedrockAnimations,
  mcpExportModelJson,
} from "./mcp_exports";
import {
  mcpGetCommandHistory,
  mcpGetOutliner,
  mcpGetProjectInfo,
  mcpGetTextures,
  mcpListFormats,
  mcpListPlugins,
  mcpRunModelOperations,
} from "./mcp_model_ops";
import {
  commandCount,
  connectedLog,
  emptyCommands,
  normalizeLocaleMode,
  panelTitle,
  togglePanelAction,
  type LocaleMode,
} from "./i18n";

const LOCALE_SETTING_ID = "mcp_socketio_plugin.locale";

// Panel and command history state
let mcpPanel: Panel;
let commandListElement: HTMLElement;
let mcpLocaleSetting: Setting | undefined;
const commandHistory: Array<{ timestamp: Date; type: 'sent' | 'received'; command: string; data?: any }> = [];

const options: PluginOptions = {
  title: "MCP Plugin",
  author: "enfp-dev-studio · enfpdev",
  description:
    "Connect Blockbench to a local MCP Socket.IO bridge: command history panel, toolbar actions, and optional English/Korean UI (Settings). Requires the Node server on localhost:9999.",
  about: `Connects to the blockbench-mcp Node server over Socket.IO (default http://localhost:9999). Use it with AI assistants that speak the Model Context Protocol once the full MCP bridge is configured.

**Setup:** Build the monorepo, start \`apps/mcp-server\` (see repository README), then in Blockbench use **File → Plugins** and **Load plugin from file** to select \`mcp_socketio_plugin.js\` from the built \`dist\` folder. Enable the plugin in the list. Copying the file into a plugins folder alone may not register it—you still load it once through this dialog.

**Original project:** github.com/enfp-dev-studio/blockbench-mcp`,
  version: "0.0.1",
  icon: "icon.png",
  tags: ["mcp", "ai", "agent"],
  variant: "desktop",
  min_version: "4.0",
  await_loading: true,
  new_repository_format: true,
  website: "https://github.com/enfp-dev-studio/blockbench-mcp",
  repository: "https://github.com/enfp-dev-studio/blockbench-mcp",
  onload: () => {
    const localeHooks: { refresh: () => void } = { refresh: () => {} };

    mcpLocaleSetting = new Setting(LOCALE_SETTING_ID, {
      name: "MCP Plugin: display language",
      description:
        "Language for MCP Socket.IO panels, toolbar labels, and console messages from the plugin.",
      category: "program",
      type: "select",
      value: "both",
      options: {
        en: "English",
        ko: "한국어 (Korean)",
        both: "English and Korean",
      },
      onChange() {
        localeHooks.refresh();
      },
    });

    const currentMode = (): LocaleMode =>
      normalizeLocaleMode(settings[LOCALE_SETTING_ID]?.value);

    const socket = io("http://localhost:9999");

    const syncChromeLabels = (mode: LocaleMode) => {
      const h3 = document.querySelector(
        "#panel_mcp_command_history .mcp-header h3"
      );
      if (h3) h3.textContent = panelTitle(mode);
      const toggle = BarItems.mcp_toggle_panel;
      if (toggle && toggle instanceof Action) {
        toggle.setName(togglePanelAction(mode));
      }
      if (Panels.mcp_command_history) {
        (Panels.mcp_command_history as { name?: string }).name =
          panelTitle(mode);
        Panels.mcp_command_history.update();
      }
    };

    // Refresh command history HTML
    const updateCommandDisplay = () => {
      if (!commandListElement) return;

      const mode = currentMode();
      syncChromeLabels(mode);

      if (commandHistory.length === 0) {
        commandListElement.innerHTML = `<div class="mcp-empty">${emptyCommands(
          mode
        )}</div>`;
        return;
      }

      const commandsHtml = commandHistory.map(entry => {
        const timeStr = entry.timestamp.toLocaleTimeString();
        const typeIcon = entry.type === 'sent' ? '↗️' : '↙️';
        const typeClass = entry.type === 'sent' ? 'mcp-sent' : 'mcp-received';
        const dataHtml = entry.data ? 
          `<div class="mcp-data">${JSON.stringify(entry.data, null, 2)}</div>` : '';
        
        return `
          <div class="mcp-command-item ${typeClass}">
            <div class="mcp-time">${timeStr}</div>
            <div class="mcp-command">
              <span class="mcp-icon">${typeIcon}</span>
              <span class="mcp-name">${entry.command}</span>
            </div>
            ${dataHtml}
          </div>
        `;
      }).join('');

      commandListElement.innerHTML = commandsHtml;
      
      // Keep scroll at bottom
      commandListElement.scrollTop = commandListElement.scrollHeight;
    };

    // MCP command history panel
    mcpPanel = new Panel({
      id: 'mcp_command_history',
      name: panelTitle(currentMode()),
      icon: 'history',
      growable: true,
      resizable: true,
      expand_button: true,
      default_side: 'right',
      default_position: {
        slot: 'right_bar',
        float_position: [100, 100],
        float_size: [400, 500],
        height: 400,
        folded: false
      },
      component: {
        name: 'mcp-command-history',
        template: `
          <div class="mcp-command-history">
            <div class="mcp-header">
              <h3>${panelTitle(currentMode())}</h3>
              <div class="mcp-stats">${commandCount(
                currentMode(),
                commandHistory.length
              )}</div>
            </div>
            <div class="mcp-content" ref="commandList">
              <div class="mcp-empty">${emptyCommands(currentMode())}</div>
            </div>
          </div>
        `,
        mounted() {
          const refs = (this as any).$refs;
          if (refs && refs.commandList) {
            commandListElement = refs.commandList;
            updateCommandDisplay();
          }
        }
      }
    });

    // Panel styles
    const style = document.createElement('style');
    style.textContent = `
      .mcp-command-history {
        height: 100%;
        display: flex;
        flex-direction: column;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
      }
      .mcp-header {
        padding: 10px;
        border-bottom: 1px solid var(--color-border);
        background: var(--color-ui);
      }
      .mcp-header h3 {
        margin: 0 0 5px 0;
        font-size: 14px;
        font-weight: 600;
      }
      .mcp-stats {
        font-size: 11px;
        color: var(--color-subtle_text);
      }
      .mcp-content {
        flex: 1;
        overflow-y: auto;
        padding: 10px;
      }
      .mcp-empty {
        text-align: center;
        color: var(--color-subtle_text);
        font-style: italic;
        padding: 20px;
      }
      .mcp-command-item {
        margin-bottom: 12px;
        padding: 8px;
        border-radius: 4px;
        border-left: 3px solid transparent;
        background: var(--color-ui);
      }
      .mcp-command-item.mcp-sent {
        border-left-color: #4CAF50;
        background: rgba(76, 175, 80, 0.1);
      }
      .mcp-command-item.mcp-received {
        border-left-color: #2196F3;
        background: rgba(33, 150, 243, 0.1);
      }
      .mcp-time {
        font-size: 10px;
        color: var(--color-subtle_text);
        margin-bottom: 4px;
      }
      .mcp-command {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .mcp-icon {
        font-size: 12px;
      }
      .mcp-name {
        font-weight: 600;
        font-size: 12px;
      }
      .mcp-data {
        margin-top: 4px;
        font-family: 'Monaco', 'Menlo', monospace;
        font-size: 10px;
        background: rgba(0, 0, 0, 0.1);
        padding: 4px 6px;
        border-radius: 2px;
        white-space: pre-wrap;
        max-height: 100px;
        overflow-y: auto;
      }
    `;
    document.head.appendChild(style);

    // Toolbar: toggle command history panel
    new Action('mcp_toggle_panel', {
      name: togglePanelAction(currentMode()),
      icon: 'history',
      click: () => {
        // Toggle panel visibility
        const panelElement = document.getElementById('panel_mcp_command_history');
        if (panelElement) {
          const isVisible = panelElement.style.display !== 'none';
          panelElement.style.display = isVisible ? 'none' : 'block';
        }
      }
    });

    const updateCommandHistory = () => {
      updateCommandDisplay();
      const statsElement = document.querySelector(
        "#panel_mcp_command_history .mcp-stats"
      );
      if (statsElement) {
        statsElement.textContent = commandCount(
          currentMode(),
          commandHistory.length
        );
      }
    };

    const emitToolResult = (payload: {
      requestId: string;
      ok: boolean;
      message?: string;
      error?: string;
      data?: string;
    }) => {
      socket.emit("tool_result", payload);
    };

    const replyTool = (
      requestId: string | undefined,
      r: ReturnType<typeof mcpGetProjectInfo>
    ) => {
      if (!requestId) return;
      emitToolResult({
        requestId,
        ok: r.ok,
        message: r.message,
        error: r.error,
        data: r.data,
      });
    };

    /** Java Block/Item cube coords must stay within [-16, 32] per axis. */
    const runCreateSimpleSword = (
      requestId: string | undefined,
      input: { newProject?: boolean }
    ) => {
      const fail = (error: string) => {
        if (requestId) {
          emitToolResult({ requestId, ok: false, error });
        }
      };

      try {
        const np = typeof newProject === "function" ? newProject : null;
        const fmt = Formats.java_block;

        if (input.newProject !== false) {
          if (!np || !fmt) {
            fail("Blockbench newProject/Formats.java_block is not available.");
            return;
          }
          np(fmt);
        } else {
          const p = Project;
          if (typeof p === "number" || !p) {
            fail(
              "No open Blockbench project. Omit newProject or set newProject: true."
            );
            return;
          }
        }

        Undo.initEdit({ outliner: true } as Parameters<typeof Undo.initEdit>[0]);
        const group = new Group({ name: "Sword" }).init().addTo();

        // Proportions: blade ~20u tall, handle ~6u, guard wider than blade; pommel small.
        new Cube({
          name: "Blade",
          from: [7, 10, 7],
          to: [9, 30, 9],
          origin: [8, 18, 8],
        })
          .init()
          .addTo(group);
        new Cube({
          name: "Crossguard",
          from: [2, 8, 6],
          to: [14, 10, 10],
          origin: [8, 9, 8],
        })
          .init()
          .addTo(group);
        new Cube({
          name: "Handle",
          from: [7, 2, 7],
          to: [9, 8, 9],
          origin: [8, 5, 8],
        })
          .init()
          .addTo(group);
        new Cube({
          name: "Pommel",
          from: [6, 0, 6],
          to: [10, 2, 10],
        })
          .init()
          .addTo(group);

        Undo.finishEdit("MCP: create simple sword");
        Canvas.updateView({});
        Blockbench.showStatusMessage(
          "[MCP] Simple sword created (Blade, Crossguard, Handle, Pommel).",
          5000
        );

        if (requestId) {
          emitToolResult({
            requestId,
            ok: true,
            message:
              "Created group Sword with 4 cubes in Java Block/Item bounds (blade ~3.3× handle height). Assign textures in Blockbench as needed.",
          });
        }
      } catch (e) {
        try {
          Undo.cancelEdit();
        } catch {
          /* ignore */
        }
        fail(e instanceof Error ? e.message : String(e));
      }
    };

    localeHooks.refresh = () => {
      updateCommandHistory();
    };

    socket.on("connect", () => {
      console.log(connectedLog(currentMode()));
      commandHistory.push({
        timestamp: new Date(),
        type: 'sent',
        command: 'client_ready'
      });
      socket.emit("client_ready");
      updateCommandHistory();
    });

    socket.on(
      "tool_command",
      (cmd: {
        tool: ToolType;
        input: any;
        requestId?: string;
      }) => {
      commandHistory.push({
        timestamp: new Date(),
        type: 'received',
        command: 'tool_command',
        data: cmd
      });

      if (cmd.tool === "hello_world") {
        Blockbench.showStatusMessage(
          `[MCP] Hello, ${cmd.input?.name || "World"}!`,
          5000
        );
        if (cmd.requestId) {
          socket.emit("tool_result", {
            requestId: cmd.requestId,
            ok: true,
            message: `Shown status for ${cmd.input?.name || "World"}`,
          });
        }
      } else if (cmd.tool === "create_simple_sword") {
        runCreateSimpleSword(cmd.requestId, cmd.input ?? {});
      } else if (cmd.tool === "get_project_info") {
        replyTool(cmd.requestId, mcpGetProjectInfo());
      } else if (cmd.tool === "get_outliner") {
        replyTool(cmd.requestId, mcpGetOutliner());
      } else if (cmd.tool === "get_textures") {
        replyTool(cmd.requestId, mcpGetTextures());
      } else if (cmd.tool === "get_command_history") {
        const lim =
          typeof cmd.input?.limit === "number" ? cmd.input.limit : 30;
        replyTool(
          cmd.requestId,
          mcpGetCommandHistory(commandHistory, lim)
        );
      } else if (cmd.tool === "list_plugins") {
        replyTool(cmd.requestId, mcpListPlugins());
      } else if (cmd.tool === "list_formats") {
        replyTool(cmd.requestId, mcpListFormats());
      } else if (cmd.tool === "model_operations") {
        replyTool(cmd.requestId, mcpRunModelOperations(cmd.input));
      } else if (cmd.tool === "export_bedrock_animations") {
        const names = Array.isArray(cmd.input?.names)
          ? (cmd.input.names as unknown[]).filter(
              (x): x is string => typeof x === "string"
            )
          : undefined;
        replyTool(
          cmd.requestId,
          mcpExportBedrockAnimations(names?.length ? names : undefined)
        );
      } else if (cmd.tool === "export_model_json") {
        replyTool(cmd.requestId, mcpExportModelJson());
      } else if (cmd.requestId) {
        socket.emit("tool_result", {
          requestId: cmd.requestId,
          ok: false,
          error: `Unknown tool: ${String(cmd.tool)}`,
        });
      }
      updateCommandHistory();
    });

    // Wrap emit to log outbound socket events
    const originalEmit = socket.emit;
    socket.emit = function(event: string, ...args: any[]) {
      commandHistory.push({
        timestamp: new Date(),
        type: 'sent',
        command: event,
        data: args.length > 0 ? args : undefined
      });
      updateCommandHistory();
      return originalEmit.call(this, event, ...args);
    };

    // Periodic panel refresh (every 10s)
    setInterval(() => {
      if (commandHistory.length > 0) {
        updateCommandHistory();
      }
    }, 10000);
  },
  onunload: () => {
    mcpLocaleSetting?.delete();
    mcpLocaleSetting = undefined;
    if (BarItems.mcp_toggle_panel) {
      BarItems.mcp_toggle_panel.delete();
    }
    if (mcpPanel) {
      mcpPanel.delete();
    }
  },
  /**
   * Runs when the user manually installs the plugin
   */
  oninstall: () => {},
  /**
   * Runs when the user manually uninstalls the plugin
   */
  onuninstall: () => {},
};

(function () {
  BBPlugin.register("mcp_socketio_plugin", options);
})();
