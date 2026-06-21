/** Tier 2 - project lifecycle via the ExtendScript bridge. */
import fs from "node:fs";
import { z } from "zod";
import { runHost } from "../bridge.js";
import {
  backupFile,
  requireConfirmation,
  validateReadPath,
  validateWritePath,
} from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

function ensurePrproj(p: string): string {
  return /\.prproj$/i.test(p) ? p : `${p}.prproj`;
}

/** Allowlist + overwrite-confirmation + auto-backup for a project write target. */
function gateProjectWrite(rawPath: string, confirm: boolean | undefined, action: string): string {
  const abs = ensurePrproj(validateWritePath(rawPath));
  if (fs.existsSync(abs)) {
    requireConfirmation(confirm, `${action} - this OVERWRITES the existing file ${abs}`);
    backupFile(abs);
  }
  return abs;
}

export const projectTools: ToolDef[] = [
  {
    name: "premiere_get_app_info",
    title: "Get app info",
    description:
      "Return Premiere's version/build, how many projects are open, whether a project and an active sequence exist, and the preference paths. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => jsonResult(await runHost("getAppInfo")),
  },

  {
    name: "premiere_get_project_info",
    title: "Get project info",
    description:
      "Return metadata about the currently open project: name, file path, document ID, sequence count, root bin item count and the active sequence. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => jsonResult(await runHost("getProjectInfo")),
  },

  {
    name: "premiere_get_preferences",
    title: "Get preferences (live)",
    description:
      "Return Premiere's live preference/scratch paths from the running app via the bridge. For raw on-disk preference files use premiere_get_preference_files.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => jsonResult(await runHost("getPreferences")),
  },

  {
    name: "premiere_open_project",
    title: "Open project",
    description:
      "Open an existing .prproj project in Premiere. Dialogs are suppressed. The file must exist.",
    inputSchema: {
      path: z.string().describe("Absolute path to an existing .prproj file."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const abs = validateReadPath(args.path, { mustExist: true });
      const r = await runHost("openProject", { path: abs }, { timeoutMs: 120000 });
      return jsonResult(r, "Open requested.");
    },
  },

  {
    name: "premiere_new_project",
    title: "Create new project",
    description:
      "Create a new empty .prproj project at the given absolute path. If the file already exists it is gated behind confirm:true and backed up first. The path must be inside an allowed working root.",
    inputSchema: {
      path: z.string().describe("Absolute path for the new .prproj (extension added if missing)."),
      confirm: z.boolean().optional().describe("Required only if the target already exists."),
    },
    annotations: { destructiveHint: false, openWorldHint: true },
    handler: async (args) => {
      const abs = gateProjectWrite(args.path, args.confirm, "create new project");
      const r = await runHost("newProject", { path: abs }, { timeoutMs: 60000 });
      return jsonResult(r, "New project created.");
    },
  },

  {
    name: "premiere_save_project",
    title: "Save project",
    description: "Save the currently open project to its existing file (in place).",
    inputSchema: {},
    annotations: { idempotentHint: true },
    handler: async () => jsonResult(await runHost("saveProject", {}, { timeoutMs: 60000 }), "Saved."),
  },

  {
    name: "premiere_save_project_as",
    title: "Save project as",
    description:
      "Save the open project to a new path. If the target exists it is gated behind confirm:true and backed up first. Path must be inside an allowed working root.",
    inputSchema: {
      path: z.string().describe("Absolute destination path (.prproj added if missing)."),
      confirm: z.boolean().optional().describe("Required only if the target already exists."),
    },
    annotations: { destructiveHint: false },
    handler: async (args) => {
      const abs = gateProjectWrite(args.path, args.confirm, "save project as");
      const r = await runHost("saveProjectAs", { path: abs }, { timeoutMs: 60000 });
      return jsonResult(r, "Saved as new file.");
    },
  },

  {
    name: "premiere_close_project",
    title: "Close project",
    description:
      "Close the current project. By default it saves first (save:true). Set save:false to discard - that DISCARDS unsaved changes and therefore requires confirm:true.",
    inputSchema: {
      save: z.boolean().optional().describe("Save before closing (default true)."),
      confirm: z.boolean().optional().describe("Required when save:false."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) => {
      const save = args.save !== false;
      if (!save) requireConfirmation(args.confirm, "close project WITHOUT saving");
      const r = await runHost("closeProject", { save }, { timeoutMs: 60000 });
      return jsonResult(r, save ? "Closed (saved)." : "Closed without saving.");
    },
  },
];
