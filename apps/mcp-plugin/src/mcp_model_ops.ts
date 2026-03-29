/**
 * Blockbench-side handlers for MCP model tools (project info, outliner, textures, batched ops).
 * Relies on Blockbench globals: Project, Cube, Group, Texture, Undo, Canvas, Formats, newProject, Outliner.
 */

export type McpToolResult = {
  ok: boolean;
  message?: string;
  error?: string;
  data?: string;
};

const MAX_BATCH_OPS = 100;

function newBlockbenchAnimation(data: AnimationOptions): _Animation {
  return new Blockbench.Animation(data);
}
const MAX_HISTORY_RETURN = 100;

function requireOpenProject(): ModelProject {
  const p = Project;
  if (typeof p === "number" || !p) {
    throw new Error("No open Blockbench project.");
  }
  return p;
}

function asVec3(a: unknown): ArrayVector3 | undefined {
  if (!Array.isArray(a) || a.length !== 3) return undefined;
  const n = a.map((x) => Number(x));
  if (n.some((x) => Number.isNaN(x))) return undefined;
  return n as ArrayVector3;
}

function clampTextureDim(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(4096, Math.floor(value)));
}

/**
 * Coerce texture width/height from number or numeric string (LLM JSON often uses strings).
 */
function coerceTextureDim(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(1, Math.min(4096, Math.floor(value)));
  }
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim().replace(/_/g, ""));
    if (Number.isFinite(n)) return Math.max(1, Math.min(4096, Math.floor(n)));
  }
  return Math.max(1, Math.min(4096, Math.floor(fallback)));
}

/** PNG IHDR width/height from a data URL (sync) so project resolution can match before add(). */
function readPngSizeFromDataUrl(dataUrl: string): { w: number; h: number } | undefined {
  const s = dataUrl.trim();
  const i = s.indexOf("base64,");
  if (i === -1) return undefined;
  const header = s.slice(0, i);
  if (!/image\/png/i.test(header)) return undefined;
  let binary: string;
  try {
    binary = atob(s.slice(i + 7).replace(/\s/g, ""));
  } catch {
    return undefined;
  }
  if (binary.length < 24) return undefined;
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let k = 0; k < 8; k++) {
    if (binary.charCodeAt(k) !== sig[k]) return undefined;
  }
  const w =
    (binary.charCodeAt(16) << 24) |
    (binary.charCodeAt(17) << 16) |
    (binary.charCodeAt(18) << 8) |
    binary.charCodeAt(19);
  const h =
    (binary.charCodeAt(20) << 24) |
    (binary.charCodeAt(21) << 16) |
    (binary.charCodeAt(22) << 8) |
    binary.charCodeAt(23);
  if (w < 1 || h < 1 || w > 8192 || h > 8192) return undefined;
  return { w, h };
}

/**
 * Align Blockbench project texture resolution with atlas size so new textures are not downscaled to 16×16.
 */
function ensureProjectTextureResolution(
  width: number,
  height: number,
  modifyUv: boolean
): void {
  const p = Project;
  if (typeof p === "number" || !p) return;
  if (width < 1 || height < 1) return;
  if (typeof setProjectResolution !== "function") return;
  if (p.texture_width === width && p.texture_height === height) return;
  setProjectResolution(width, height, modifyUv);
}

function serializeCube(c: Cube) {
  return {
    type: "cube" as const,
    uuid: c.uuid,
    name: c.name,
    from: [...c.from] as [number, number, number],
    to: [...c.to] as [number, number, number],
    origin: [...c.origin] as [number, number, number],
    rotation: [...c.rotation] as [number, number, number],
    inflate: c.inflate,
    visibility: c.visibility,
  };
}

function serializeGroup(g: Group): Record<string, unknown> {
  return {
    type: "group" as const,
    uuid: g.uuid,
    name: g.name,
    origin: [...g.origin] as [number, number, number],
    rotation: [...g.rotation] as [number, number, number],
    children: g.children.map((ch) => serializeOutlinerNode(ch)),
  };
}

function serializeOutlinerNode(n: OutlinerNode): Record<string, unknown> {
  if (n instanceof Cube) return serializeCube(n);
  if (n instanceof Group) return serializeGroup(n);
  return {
    type: "element" as const,
    uuid: n.uuid,
    name: n.name,
  };
}

function resolveTexture(ref: string): Texture | undefined {
  const t = Texture.all.find(
    (x) => x.uuid === ref || x.name === ref || x.id === ref
  );
  return t;
}

function resolveParent(
  parent: string | undefined
): Group | undefined {
  if (!parent || parent === "root") return undefined;
  const g = Group.all.find((x) => x.name === parent);
  if (!g) throw new Error(`Parent group not found: "${parent}"`);
  return g;
}

function resolveOutlinerElement(
  uuid?: string,
  name?: string
): OutlinerNode | undefined {
  if (uuid && OutlinerNode.uuids[uuid]) {
    return OutlinerNode.uuids[uuid];
  }
  if (name) {
    const cube = Cube.all.find((c) => c.name === name);
    if (cube) return cube;
    const grp = Group.all.find((g) => g.name === name);
    if (grp) return grp;
  }
  return undefined;
}

export function mcpGetProjectInfo(): McpToolResult {
  try {
    const p = requireOpenProject();
    const fmt = p.format;
    const info = {
      name: p.name,
      uuid: p.uuid,
      formatId: fmt?.id ?? "unknown",
      formatName: fmt?.name ?? "unknown",
      savePath: p.save_path || null,
      exportPath: p.export_path || null,
      boxUv: p.box_uv,
      textureWidth: p.texture_width,
      textureHeight: p.texture_height,
      modelIdentifier: p.model_identifier || null,
      cubeCount: Cube.all.length,
      groupCount: Group.all.length,
      textureCount: Texture.all.length,
      animationCount: p.animations?.length ?? 0,
    };
    return {
      ok: true,
      message: "Current Blockbench project summary (see data JSON).",
      data: JSON.stringify(info, null, 2),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function mcpGetOutliner(): McpToolResult {
  try {
    requireOpenProject();
    const tree = Outliner.root.map((n) => serializeOutlinerNode(n));
    return {
      ok: true,
      message: "Outliner tree (root children) as JSON in data.",
      data: JSON.stringify({ root: tree }, null, 2),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function mcpGetTextures(): McpToolResult {
  try {
    requireOpenProject();
    const list = Texture.all.map((t) => ({
      uuid: t.uuid,
      name: t.name,
      id: t.id,
      path: t.path ?? null,
      namespace: t.namespace,
      width: t.width,
      height: t.height,
      particle: t.particle,
      render_mode: t.render_mode,
    }));
    return {
      ok: true,
      message: "Texture list JSON in data.",
      data: JSON.stringify({ textures: list }, null, 2),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function mcpGetCommandHistory(
  entries: ReadonlyArray<{ timestamp: Date; type: string; command: string; data?: unknown }>,
  limit: number
): McpToolResult {
  const n = Math.min(Math.max(1, limit | 0) || 30, MAX_HISTORY_RETURN);
  const slice = entries.slice(-n).map((e) => ({
    time: e.timestamp.toISOString(),
    type: e.type,
    command: e.command,
    data: e.data,
  }));
  return {
    ok: true,
    message: `Last ${slice.length} MCP / socket events (newest last).`,
    data: JSON.stringify({ events: slice }, null, 2),
  };
}

function runOneOperation(op: Record<string, unknown>): void {
  const kind = op.op;
  if (typeof kind !== "string") {
    throw new Error("Each operation must have a string \"op\" field.");
  }

  switch (kind) {
    case "new_project": {
      const fmtId =
        typeof op.format === "string" ? op.format : "java_block";
      const table = Formats as unknown as Record<string, ModelFormat | undefined>;
      const fmt = table[fmtId];
      if (!fmt) {
        throw new Error(
          `new_project: unknown format id "${fmtId}". Use blockbench_list_formats and pass the exact "id" string as "format".`
        );
      }
      if (typeof newProject !== "function") {
        throw new Error("newProject is not available.");
      }
      newProject(fmt);
      break;
    }
    case "create_group": {
      requireOpenProject();
      const name =
        typeof op.name === "string" ? op.name : "group";
      const parent = resolveParent(
        typeof op.parent === "string" ? op.parent : undefined
      );
      const g = new Group({ name }).init();
      if (parent) {
        g.addTo(parent);
      } else {
        g.addTo();
      }
      break;
    }
    case "create_cube": {
      requireOpenProject();
      const from = asVec3(op.from);
      const to = asVec3(op.to);
      if (!from || !to) {
        throw new Error("create_cube requires from and to as [x,y,z] arrays.");
      }
      const origin = asVec3(op.origin);
      const rotation = asVec3(op.rotation);
      const name =
        typeof op.name === "string" ? op.name : "cube";
      const parent = resolveParent(
        typeof op.parent === "string" ? op.parent : undefined
      );
      const opt: ICubeOptions = {
        name,
        from,
        to,
      };
      if (origin) opt.origin = origin;
      if (rotation) opt.rotation = rotation;
      if (typeof op.inflate === "number") opt.inflate = op.inflate;
      const c = new Cube(opt).init();
      if (parent) {
        c.addTo(parent);
      } else {
        c.addTo();
      }
      break;
    }
    case "delete_element": {
      requireOpenProject();
      const el = resolveOutlinerElement(
        typeof op.uuid === "string" ? op.uuid : undefined,
        typeof op.name === "string" ? op.name : undefined
      );
      if (!el) {
        throw new Error("delete_element: no element matched uuid/name.");
      }
      el.remove();
      break;
    }
    case "update_cube": {
      requireOpenProject();
      const cube = resolveOutlinerElement(
        typeof op.uuid === "string" ? op.uuid : undefined,
        typeof op.name === "string" ? op.name : undefined
      );
      if (!cube || !(cube instanceof Cube)) {
        throw new Error("update_cube: target must be a cube (uuid or name).");
      }
      const patch: ICubeOptions = {};
      const from = asVec3(op.from);
      const to = asVec3(op.to);
      const origin = asVec3(op.origin);
      const rotation = asVec3(op.rotation);
      if (from) patch.from = from;
      if (to) patch.to = to;
      if (origin) patch.origin = origin;
      if (rotation) patch.rotation = rotation;
      if (typeof op.inflate === "number") patch.inflate = op.inflate;
      if (typeof op.newName === "string") patch.name = op.newName;
      if (Object.keys(patch).length === 0) {
        throw new Error("update_cube: provide at least one of from,to,origin,rotation,inflate,newName.");
      }
      cube.extend(patch);
      if (typeof op.newName === "string") {
        cube.name = op.newName;
      }
      break;
    }
    case "apply_texture": {
      requireOpenProject();
      const texRef = typeof op.texture === "string" ? op.texture : "";
      if (!texRef) {
        throw new Error("apply_texture requires texture (name, uuid, or id).");
      }
      const texture = resolveTexture(texRef);
      if (!texture) {
        throw new Error(`apply_texture: texture not found: ${texRef}`);
      }
      const target = resolveOutlinerElement(
        typeof op.targetUuid === "string" ? op.targetUuid : undefined,
        typeof op.targetName === "string" ? op.targetName : undefined
      );
      if (!target || !(target instanceof Cube)) {
        throw new Error("apply_texture: target must be a cube (targetUuid or targetName).");
      }
      const faces = op.faces;
      let faceArg: true | CubeFaceDirection[] = true;
      if (faces !== true && Array.isArray(faces)) {
        const allowed: CubeFaceDirection[] = [
          "north",
          "south",
          "east",
          "west",
          "up",
          "down",
        ];
        faceArg = faces.filter((f): f is CubeFaceDirection =>
          allowed.includes(f as CubeFaceDirection)
        ) as CubeFaceDirection[];
        if (faceArg.length === 0) {
          throw new Error("apply_texture: faces array was empty or invalid.");
        }
      }
      target.applyTexture(texture, faceArg);
      break;
    }
    case "apply_texture_all_cubes": {
      requireOpenProject();
      const texRef = typeof op.texture === "string" ? op.texture : "";
      if (!texRef) {
        throw new Error("apply_texture_all_cubes requires texture (name, uuid, or id).");
      }
      const texture = resolveTexture(texRef);
      if (!texture) {
        throw new Error(`apply_texture_all_cubes: texture not found: ${texRef}`);
      }
      const faces = op.faces;
      let faceArg: true | CubeFaceDirection[] = true;
      if (faces !== true && Array.isArray(faces)) {
        const allowed: CubeFaceDirection[] = [
          "north",
          "south",
          "east",
          "west",
          "up",
          "down",
        ];
        faceArg = faces.filter((f): f is CubeFaceDirection =>
          allowed.includes(f as CubeFaceDirection)
        ) as CubeFaceDirection[];
        if (faceArg.length === 0) {
          throw new Error(
            "apply_texture_all_cubes: faces array was empty or invalid."
          );
        }
      }
      for (const cube of Cube.all) {
        cube.applyTexture(texture, faceArg);
      }
      break;
    }
    case "set_project_resolution": {
      const proj = requireOpenProject();
      const w = coerceTextureDim(op.width, proj.texture_width);
      const h = coerceTextureDim(op.height, proj.texture_height);
      const modifyUv = op.modify_uv !== false;
      ensureProjectTextureResolution(w, h, modifyUv);
      break;
    }
    case "create_texture": {
      requireOpenProject();
      const name =
        typeof op.name === "string" ? op.name.trim() : "";
      if (!name) {
        throw new Error("create_texture requires a non-empty name.");
      }
      if (Texture.all.some((t) => t.name === name)) {
        throw new Error(`A texture named "${name}" already exists.`);
      }
      const proj = requireOpenProject();
      const modifyUv = op.modify_uv !== false;

      if (
        typeof op.dataUrl === "string" &&
        op.dataUrl.startsWith("data:image/")
      ) {
        let preW: number | undefined;
        let preH: number | undefined;
        if (op.width != null || op.height != null) {
          preW = coerceTextureDim(op.width, proj.texture_width);
          preH = coerceTextureDim(op.height, proj.texture_height);
        } else {
          const dims = readPngSizeFromDataUrl(op.dataUrl);
          if (dims) {
            preW = dims.w;
            preH = dims.h;
          }
        }
        if (preW != null && preH != null) {
          ensureProjectTextureResolution(preW, preH, modifyUv);
        }
        const created = new Texture({ name }).fromDataURL(op.dataUrl).add(false);
        if (
          (preW == null || preH == null) &&
          created.width > 0 &&
          created.height > 0
        ) {
          const p2 = requireOpenProject();
          if (
            created.width !== p2.texture_width ||
            created.height !== p2.texture_height
          ) {
            ensureProjectTextureResolution(
              created.width,
              created.height,
              modifyUv
            );
          }
        }
        break;
      }

      const w = coerceTextureDim(op.width, proj.texture_width);
      const h = coerceTextureDim(op.height, proj.texture_height);
      ensureProjectTextureResolution(w, h, modifyUv);

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("create_texture: could not get a 2D canvas context.");
      }
      if (op.transparent === true) {
        ctx.clearRect(0, 0, w, h);
      } else {
        const color =
          typeof op.color === "string" && op.color.length > 0
            ? op.color
            : "#d8d8d8";
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
      }
      const pngUrl = canvas.toDataURL("image/png");
      new Texture({ name }).fromDataURL(pngUrl).add(false);
      break;
    }
    case "switch_mode": {
      const m = typeof op.mode === "string" ? op.mode : "";
      if (m === "edit") Modes.options.edit.select();
      else if (m === "paint") Modes.options.paint.select();
      else if (m === "animate") Modes.options.animate.select();
      else {
        throw new Error('switch_mode: mode must be "edit", "paint", or "animate".');
      }
      break;
    }
    case "create_animation": {
      requireOpenProject();
      const name = typeof op.name === "string" ? op.name.trim() : "";
      if (!name) {
        throw new Error("create_animation requires name.");
      }
      const length =
        typeof op.length === "number" && op.length > 0 ? op.length : 2;
      const loop: "once" | "hold" | "loop" =
        op.loop === "once" || op.loop === "hold" || op.loop === "loop"
          ? op.loop
          : "loop";
      newBlockbenchAnimation({ name, length, loop }).add(false);
      break;
    }
    case "add_keyframe": {
      const proj = requireOpenProject();
      const animName = typeof op.animation === "string" ? op.animation : "";
      const boneName = typeof op.bone === "string" ? op.bone : "";
      if (!animName || !boneName) {
        throw new Error("add_keyframe requires animation and bone (group name).");
      }
      const channel =
        op.channel === "position" ||
        op.channel === "rotation" ||
        op.channel === "scale"
          ? op.channel
          : "rotation";
      const time = typeof op.time === "number" ? op.time : 0;
      const anim = proj.animations.find((a) => a.name === animName);
      if (!anim) {
        throw new Error(`Animation not found: "${animName}"`);
      }
      const group = Group.all.find((g) => g.name === boneName);
      if (!group) {
        throw new Error(`Bone/group not found: "${boneName}"`);
      }
      anim.select();
      const animator = anim.getBoneAnimator(group);
      if (!animator) {
        throw new Error(
          `No bone animator for "${boneName}". Use a bone-rig format (e.g. Bedrock entity).`
        );
      }
      const x = op.x ?? 0;
      const y = op.y ?? 0;
      const z = op.z ?? 0;
      const interpolation =
        typeof op.interpolation === "string" ? op.interpolation : "linear";
      (animator as any).createKeyframe(
        { data_points: [{ x, y, z }], interpolation },
        time,
        channel,
        false,
        false
      );
      anim.setLength(Math.max(anim.length, time + 1e-3));
      break;
    }
    case "set_animation_length": {
      const proj = requireOpenProject();
      const animName = typeof op.animation === "string" ? op.animation : "";
      const len = typeof op.length === "number" ? op.length : -1;
      if (!animName || len < 0) {
        throw new Error("set_animation_length requires animation name and length >= 0.");
      }
      const anim = proj.animations.find((a) => a.name === animName);
      if (!anim) {
        throw new Error(`Animation not found: "${animName}"`);
      }
      anim.setLength(len);
      break;
    }
    case "set_cube_face_uv": {
      requireOpenProject();
      const cube = resolveOutlinerElement(
        typeof op.targetUuid === "string" ? op.targetUuid : undefined,
        typeof op.targetName === "string" ? op.targetName : undefined
      );
      if (!cube || !(cube instanceof Cube)) {
        throw new Error("set_cube_face_uv: target must be a cube.");
      }
      const face = op.face as string;
      const allowed: CubeFaceDirection[] = [
        "north",
        "south",
        "east",
        "west",
        "up",
        "down",
      ];
      if (!allowed.includes(face as CubeFaceDirection)) {
        throw new Error("set_cube_face_uv: invalid face.");
      }
      const uv = op.uv;
      if (!Array.isArray(uv) || uv.length !== 4) {
        throw new Error("set_cube_face_uv: uv must be [u0,v0,u1,v1].");
      }
      const nums = uv.map((n: unknown) => Number(n));
      if (nums.some((n: number) => Number.isNaN(n))) {
        throw new Error("set_cube_face_uv: uv values must be numbers.");
      }
      cube.faces[face as CubeFaceDirection].extend({
        uv: nums as [number, number, number, number],
      });
      break;
    }
    case "cube_map_autouv": {
      requireOpenProject();
      const cube = resolveOutlinerElement(
        typeof op.targetUuid === "string" ? op.targetUuid : undefined,
        typeof op.targetName === "string" ? op.targetName : undefined
      );
      if (!cube || !(cube instanceof Cube)) {
        throw new Error("cube_map_autouv: target must be a cube.");
      }
      if (op.autouv === 0 || op.autouv === 1 || op.autouv === 2) {
        cube.autouv = op.autouv;
      }
      cube.mapAutoUV();
      break;
    }
    case "texture_fill_rect": {
      requireOpenProject();
      const texRef = typeof op.texture === "string" ? op.texture : "";
      if (!texRef) {
        throw new Error("texture_fill_rect requires texture name/uuid/id.");
      }
      const texture = resolveTexture(texRef);
      if (!texture) {
        throw new Error(`texture_fill_rect: texture not found: ${texRef}`);
      }
      const x = Number(op.x);
      const y = Number(op.y);
      const w = Number(op.width);
      const h = Number(op.height);
      const color =
        typeof op.color === "string" && op.color.length ? op.color : "#888888";
      if ([x, y, w, h].some((n) => Number.isNaN(n) || w <= 0 || h <= 0)) {
        throw new Error(
          "texture_fill_rect: x, y, width, height must be valid numbers (w,h > 0)."
        );
      }
      texture.edit(
        (canvas) => {
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.fillStyle = color;
          ctx.fillRect(x, y, w, h);
        },
        {}
      );
      texture.updateChangesAfterEdit();
      break;
    }
    case "texture_linear_gradient": {
      requireOpenProject();
      const texRef = typeof op.texture === "string" ? op.texture : "";
      if (!texRef) {
        throw new Error("texture_linear_gradient requires texture.");
      }
      const texture = resolveTexture(texRef);
      if (!texture) {
        throw new Error(`texture_linear_gradient: texture not found: ${texRef}`);
      }
      const x = Number(op.x);
      const y = Number(op.y);
      const w = Number(op.width);
      const h = Number(op.height);
      const c0 =
        typeof op.colorFrom === "string" ? op.colorFrom : "#ffffff";
      const c1 = typeof op.colorTo === "string" ? op.colorTo : "#000000";
      const vertical = op.vertical === true;
      if ([x, y, w, h].some((n) => Number.isNaN(n) || w <= 0 || h <= 0)) {
        throw new Error(
          "texture_linear_gradient: x, y, width, height invalid."
        );
      }
      texture.edit(
        (canvas) => {
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          const grd = vertical
            ? ctx.createLinearGradient(x, y, x, y + h)
            : ctx.createLinearGradient(x, y, x + w, y);
          grd.addColorStop(0, c0);
          grd.addColorStop(1, c1);
          ctx.fillStyle = grd;
          ctx.fillRect(x, y, w, h);
        },
        {}
      );
      texture.updateChangesAfterEdit();
      break;
    }
    default:
      throw new Error(`Unknown operation op: "${kind}"`);
  }
}

/**
 * Loaded Blockbench plugins (from the plugin registry). Use `installed` / `disabled` to see what is active.
 * `contributesFormats` lists format ids a plugin declares (e.g. GeckoLib).
 */
export function mcpListPlugins(): McpToolResult {
  try {
    if (typeof Plugins === "undefined" || !Array.isArray(Plugins.all)) {
      throw new Error("Plugins API is not available in this Blockbench build.");
    }
    const installRows =
      typeof Plugins !== "undefined" && Array.isArray(Plugins.installed)
        ? Plugins.installed
        : [];
    const metaById = new Map(
      installRows.map((row) => [row.id, row] as const)
    );
    const plugins = Plugins.all.map((p) => {
      const meta = metaById.get(p.id);
      return {
        id: p.id,
        title: p.title,
        author: p.author,
        version: p.version,
        installed: p.installed,
        disabled: p.disabled,
        contributesFormats: p.contributes?.formats ?? [],
        installSource: meta?.source ?? null,
        installPath: meta?.path ?? null,
      };
    });
    return {
      ok: true,
      message:
        "Blockbench plugin registry (see data JSON). Match contributesFormats to blockbench_list_formats ids for new_project.",
      data: JSON.stringify({ plugins, count: plugins.length }, null, 2),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * All registered model formats (built-in + plugin-registered). Use `id` as new_project `format`.
 */
export function mcpListFormats(): McpToolResult {
  try {
    if (typeof Formats === "undefined") {
      throw new Error("Formats is not available in this Blockbench build.");
    }
    const table = Formats as unknown as Record<string, ModelFormat>;
    const list: Array<{
      id: string;
      name: string;
      description: string;
      category: string;
      target: string | string[];
      show_on_start_screen: boolean;
      animation_mode: boolean;
      edit_mode: boolean;
      pose_mode: boolean;
      has_codec: boolean;
    }> = [];
    for (const key of Object.keys(table)) {
      const f = table[key];
      if (!f || typeof f !== "object") continue;
      if (typeof f.id !== "string" || typeof f.name !== "string") continue;
      list.push({
        id: f.id,
        name: f.name,
        description: typeof f.description === "string" ? f.description : "",
        category: typeof f.category === "string" ? f.category : "",
        target: f.target,
        show_on_start_screen: !!f.show_on_start_screen,
        animation_mode: !!f.animation_mode,
        edit_mode: !!f.edit_mode,
        pose_mode: !!f.pose_mode,
        has_codec: typeof f.codec !== "undefined" && f.codec !== null,
      });
    }
    list.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
    );
    return {
      ok: true,
      message:
        "Model formats registered in Blockbench (see data JSON). Use \"id\" in new_project { op: \"new_project\", format: \"...\" }.",
      data: JSON.stringify({ formats: list, count: list.length }, null, 2),
    };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function mcpRunModelOperations(raw: unknown): McpToolResult {
  try {
    if (!raw || typeof raw !== "object") {
      throw new Error("model_operations input must be an object.");
    }
    const operations = (raw as { operations?: unknown }).operations;
    if (!Array.isArray(operations)) {
      throw new Error("model_operations requires an \"operations\" array.");
    }
    if (operations.length > MAX_BATCH_OPS) {
      throw new Error(`At most ${MAX_BATCH_OPS} operations per call (split into multiple tool calls if needed).`);
    }
    if (operations.length === 0) {
      throw new Error("operations array is empty.");
    }

    let tail = operations.slice();
    const first = tail[0];
    if (
      first &&
      typeof first === "object" &&
      (first as { op?: string }).op === "new_project"
    ) {
      runOneOperation(first as Record<string, unknown>);
      tail = tail.slice(1);
    }

    if (tail.length === 0) {
      Canvas.updateView({});
      return {
        ok: true,
        message: "Applied new_project.",
        data: JSON.stringify({ applied: 1 }, null, 2),
      };
    }

    const projForUndo = requireOpenProject();
    Undo.initEdit({
      outliner: true,
      collections: [],
      animations: projForUndo.animations,
      textures: Texture.all,
    } as any);
    try {
      for (let i = 0; i < tail.length; i++) {
        const op = tail[i];
        if (!op || typeof op !== "object") {
          throw new Error(`Operation ${i} is not an object.`);
        }
        if ((op as { op?: string }).op === "new_project") {
          throw new Error(
            "new_project may only appear once, and only as the first operation."
          );
        }
        runOneOperation(op as Record<string, unknown>);
      }
      Undo.finishEdit(`MCP: model_operations (${operations.length} ops)`);
      Canvas.updateView({});
      return {
        ok: true,
        message: `Applied ${operations.length} modeling operation(s).`,
        data: JSON.stringify({ applied: operations.length }, null, 2),
      };
    } catch (inner) {
      try {
        Undo.cancelEdit();
      } catch {
        /* ignore */
      }
      throw inner;
    }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
