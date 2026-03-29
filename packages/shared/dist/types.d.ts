export type ToolType = "hello_world" | "create_simple_sword" | "get_project_info" | "get_outliner" | "get_textures" | "get_command_history" | "list_plugins" | "list_formats" | "model_operations" | "export_bedrock_animations" | "export_model_json";
export type ToolCommand = {
    tool: ToolType;
    input: Record<string, any>;
    /** When set, the plugin must emit `tool_result` with the same id */
    requestId?: string;
};
export type ToolResultPayload = {
    requestId: string;
    ok: boolean;
    message?: string;
    error?: string;
    /** JSON string: structured payloads for queries (project, outliner, textures, history). */
    data?: string;
};
//# sourceMappingURL=types.d.ts.map