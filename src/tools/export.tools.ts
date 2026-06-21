/** Tier 2/3 - export presets (filesystem) + direct sequence export (bridge). */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { requireConfirmation, validateReadPath, validateWritePath } from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

interface PresetEntry {
  name: string;
  path: string;
  group: string;
}

/** Recursively collect .epr files under a directory, bounded by depth + count. */
function scanPresets(dir: string, query: string | undefined, out: PresetEntry[], depth: number, cap: number): void {
  if (out.length >= cap || depth > 4) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= cap) return;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      scanPresets(full, query, out, depth + 1, cap);
    } else if (e.isFile() && /\.epr$/i.test(e.name)) {
      if (query && !e.name.toLowerCase().includes(query.toLowerCase())) continue;
      out.push({ name: e.name.replace(/\.epr$/i, ""), path: full, group: path.basename(path.dirname(full)) });
    }
  }
}

export const exportTools: ToolDef[] = [
  {
    name: "premiere_list_export_presets",
    title: "List export presets",
    description:
      "List available .epr export presets found on disk (H.264/HEVC/ProRes/AAC etc.), optionally filtered by a name query. Pass one of these 'path' values to premiere_export_sequence. Read-only.",
    inputSchema: {
      query: z.string().optional().describe("Filter presets by filename substring (e.g. 'H264', 'ProRes', '1080')."),
      limit: z.number().int().min(1).max(500).optional().describe("Max presets to return (default 80)."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const cap = args.limit ?? 80;
      const out: PresetEntry[] = [];
      for (const dir of CONFIG.paths.presetDirs) {
        if (out.length >= cap) break;
        scanPresets(dir, args.query, out, 0, cap);
      }
      if (out.length === 0) {
        return textResult(
          `No .epr presets found${args.query ? ` matching "${args.query}"` : ""}. Searched: ${CONFIG.paths.presetDirs.join(" | ")}`,
        );
      }
      return jsonResult({ count: out.length, presets: out }, `Found ${out.length} export preset(s).`);
    },
  },

  {
    name: "premiere_export_sequence",
    title: "Export sequence (render)",
    description:
      "Render/export a sequence to a media file using Premiere's built-in direct exporter (no Adobe Media Encoder needed). This BLOCKS until the render finishes. Provide an output path (in an allowed root) and a preset path from premiere_list_export_presets. Overwriting an existing output requires confirm:true.",
    inputSchema: {
      outputPath: z.string().describe("Absolute output file path incl. extension matching the preset (e.g. C:\\\\out\\\\render.mp4)."),
      presetPath: z.string().describe("Absolute path to an .epr preset (see premiere_list_export_presets)."),
      sequenceId: z.string().optional().describe("Sequence to export (defaults to the active one)."),
      range: z.enum(["entire", "inout", "workarea"]).optional().describe("What to render (default 'entire')."),
      confirm: z.boolean().optional().describe("Required only when the output file already exists."),
      timeoutMinutes: z.number().min(1).max(720).optional().describe("Max render time before giving up (default 30)."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const outAbs = validateWritePath(args.outputPath);
      const presetAbs = validateReadPath(args.presetPath, { mustExist: true });
      if (!/\.epr$/i.test(presetAbs)) {
        return textResult(`presetPath must be an .epr file: ${presetAbs}`);
      }
      if (fs.existsSync(outAbs)) {
        requireConfirmation(args.confirm, `overwrite existing output ${outAbs}`);
      }
      // make sure the output directory exists
      fs.mkdirSync(path.dirname(outAbs), { recursive: true });
      const timeoutMs = (args.timeoutMinutes ?? 30) * 60000;
      const r = await runHost(
        "exportSequenceDirect",
        { outputPath: outAbs, presetPath: presetAbs, sequenceId: args.sequenceId, range: args.range ?? "entire" },
        { timeoutMs },
      );
      return jsonResult(r, "Export finished (or attempted) - check exported/fileExists/fileSizeBytes.");
    },
  },
];
