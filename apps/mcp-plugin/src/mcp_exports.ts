/**
 * Compile Bedrock animation files and format-specific model JSON from Blockbench.
 */

declare const AnimationCodec: {
  codecs: {
    bedrock: {
      compileFile(animations: _Animation[]): Record<string, unknown>;
    };
  };
};

export type McpToolResult = {
  ok: boolean;
  message?: string;
  error?: string;
  data?: string;
};

function requireOpenProject(): ModelProject {
  const p = Project;
  if (typeof p === "number" || !p) {
    throw new Error("No open Blockbench project.");
  }
  return p;
}

/** Full Bedrock `.animation.json` document (format_version + animations). */
export function mcpExportBedrockAnimations(
  names?: string[]
): McpToolResult {
  try {
    requireOpenProject();
    const codec = AnimationCodec?.codecs?.bedrock;
    if (!codec || typeof codec.compileFile !== "function") {
      return {
        ok: false,
        error:
          "Bedrock animation codec unavailable. Use a Bedrock entity / animated format in Blockbench.",
      };
    }
    const list = names?.length
      ? Project.animations.filter((a) => names.includes(a.name))
      : Project.animations.slice();
    if (!list.length) {
      return {
        ok: false,
        error: "No animations in this project. Create one with model_operations create_animation.",
      };
    }
    const file = codec.compileFile(list);
    return {
      ok: true,
      message:
        "Bedrock animation file JSON. Use as .animation.json under resource_pack/animations/ (namespaced keys as in Blockbench).",
      data: JSON.stringify(file, null, 2),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/** Current format model export (e.g. Java block/item JSON when Format is java_block). */
export function mcpExportModelJson(): McpToolResult {
  try {
    requireOpenProject();
    const codec = Format.codec;
    if (!codec || typeof codec.compile !== "function") {
      return {
        ok: false,
        error:
          "No compile() on current format codec. Pick a format with export (e.g. java_block).",
      };
    }
    const out = codec.compile();
    const text =
      typeof out === "string" ? out : JSON.stringify(out, null, 2);
    return {
      ok: true,
      message: `Exported model JSON for format "${Format.id}".`,
      data: text,
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
