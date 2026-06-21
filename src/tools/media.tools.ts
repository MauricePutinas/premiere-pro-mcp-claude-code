/** Tier 2 - media import + project-item (bins/clips) operations via the bridge. */
import { z } from "zod";
import { runHost } from "../bridge.js";
import { requireConfirmation, validateReadPath } from "../safety.js";
import { type ToolDef, jsonResult } from "./_kit.js";

export const mediaTools: ToolDef[] = [
  {
    name: "premiere_import_files",
    title: "Import media files",
    description:
      "Import one or more media files (video/audio/image) into the open project, optionally into a named bin. All paths must exist. Warning dialogs are suppressed by default.",
    inputSchema: {
      paths: z
        .array(z.string())
        .min(1)
        .describe("Absolute paths of media files to import."),
      binName: z
        .string()
        .optional()
        .describe("Name of an existing bin to import into (defaults to the project root)."),
      importAsNumberedStills: z
        .boolean()
        .optional()
        .describe("Treat a numbered image sequence as a single still clip."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const paths = (args.paths as string[]).map((p) => validateReadPath(p, { mustExist: true }));
      const r = await runHost(
        "importFiles",
        {
          paths,
          binName: args.binName,
          importAsNumberedStills: args.importAsNumberedStills === true,
          suppressUI: true,
        },
        { timeoutMs: 120000 },
      );
      return jsonResult(r, `Import requested for ${paths.length} file(s).`);
    },
  },

  {
    name: "premiere_create_bin",
    title: "Create bin",
    description: "Create a new bin (folder) in the project, optionally inside an existing parent bin.",
    inputSchema: {
      name: z.string().describe("Name of the new bin."),
      parentBinName: z.string().optional().describe("Existing parent bin (defaults to root)."),
    },
    handler: async (args) =>
      jsonResult(
        await runHost("createBin", { name: args.name, parentBinName: args.parentBinName }),
        "Bin created.",
      ),
  },

  {
    name: "premiere_list_project_items",
    title: "List project items",
    description:
      "List the project's bins and clips (the Project panel tree), flattened with paths. Supports limit/offset paging and optional media paths. Read-only.",
    inputSchema: {
      limit: z.number().int().min(1).max(5000).optional().describe("Max items (default 1000)."),
      offset: z.number().int().min(0).optional().describe("Items to skip (default 0)."),
      includeMedia: z.boolean().optional().describe("Include each clip's on-disk media path."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) =>
      jsonResult(
        await runHost("listProjectItems", {
          limit: args.limit,
          offset: args.offset,
          includeMedia: args.includeMedia === true,
        }),
      ),
  },

  {
    name: "premiere_find_project_item",
    title: "Find project item",
    description:
      "Find project items whose name contains the query (case-insensitive). Returns matches with their nodeId, type and tree path. Read-only.",
    inputSchema: {
      query: z.string().describe("Substring to search for in item names."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => jsonResult(await runHost("findProjectItem", { query: args.query })),
  },

  {
    name: "premiere_remove_project_item",
    title: "Remove project item (bin)",
    description:
      "Delete a BIN from the project by nodeId. Irreversible -> requires confirm:true. (Individual clips cannot be deleted via the stable DOM; do that in the Premiere UI.) Get nodeIds from premiere_list_project_items.",
    inputSchema: {
      nodeId: z.string().describe("nodeId of the bin to delete (from list/find tools)."),
      confirm: z.boolean().optional().describe("Must be true to proceed."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) => {
      requireConfirmation(args.confirm, `delete project bin ${args.nodeId}`);
      return jsonResult(await runHost("removeProjectItem", { nodeId: args.nodeId }), "Bin deleted.");
    },
  },
];
