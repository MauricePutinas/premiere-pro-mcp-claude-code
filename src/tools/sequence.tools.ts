/** Tier 2 - sequence + timeline + marker operations via the bridge. */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { validateReadPath } from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

function scanSqPresets(dir: string, query: string | undefined, out: { name: string; path: string; group: string }[], depth: number, cap: number): void {
  if (out.length >= cap || depth > 5) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= cap) return;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) scanSqPresets(full, query, out, depth + 1, cap);
    else if (e.isFile() && /\.sqpreset$/i.test(e.name)) {
      if (query && !e.name.toLowerCase().includes(query.toLowerCase())) continue;
      out.push({ name: e.name.replace(/\.sqpreset$/i, ""), path: full, group: path.basename(path.dirname(full)) });
    }
  }
}

export const sequenceTools: ToolDef[] = [
  {
    name: "premiere_list_sequence_presets",
    title: "List sequence presets",
    description:
      "List available .sqpreset sequence presets on disk (HD 1080p, UHD, Broadcast, etc.), optionally filtered. Pass a 'path' to premiere_create_sequence for an exact, non-interactive setup. Read-only.",
    inputSchema: {
      query: z.string().optional().describe("Filter by filename substring (e.g. '1080', '25 fps', 'UHD')."),
      limit: z.number().int().min(1).max(500).optional().describe("Max presets (default 60)."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const out: { name: string; path: string; group: string }[] = [];
      scanSqPresets(CONFIG.paths.sequencePresetDir, args.query, out, 0, args.limit ?? 60);
      if (out.length === 0) return textResult(`No .sqpreset files found${args.query ? ` matching "${args.query}"` : ""} in ${CONFIG.paths.sequencePresetDir}`);
      return jsonResult({ count: out.length, presets: out, default: CONFIG.paths.defaultSequencePreset }, `Found ${out.length} sequence preset(s).`);
    },
  },

  {
    name: "premiere_list_sequences",
    title: "List sequences",
    description:
      "List all sequences in the open project with their IDs, track counts and frame size, and which one is active. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => jsonResult(await runHost("listSequences")),
  },

  {
    name: "premiere_get_active_sequence",
    title: "Get active sequence",
    description: "Return details of the currently active sequence, or null if none is active. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => jsonResult(await runHost("getActiveSequence")),
  },

  {
    name: "premiere_create_sequence",
    title: "Create sequence",
    description:
      "Create a new sequence. NOTE: In Premiere Pro 2025, scripting a sequence creation opens Premiere's modal 'New Sequence' dialog (a Premiere limitation) - if a presetPath is given it is offered there; a human confirms it on screen. If nobody confirms, this returns a 'modal dialog' message. Defaults to an HD 1080p 25fps preset. Use premiere_list_sequence_presets to pick another.",
    inputSchema: {
      name: z.string().describe("Name of the new sequence."),
      presetPath: z.string().optional().describe("Absolute path to a .sqpreset (offered in the dialog)."),
      useDefaultPreset: z
        .boolean()
        .optional()
        .describe("Offer the built-in HD 1080p 25fps preset when no presetPath is given (default true)."),
      timeoutSeconds: z.number().int().min(5).max(300).optional().describe("How long to wait for the dialog to be confirmed (default 60)."),
    },
    handler: async (args) => {
      const payload: Record<string, unknown> = { name: args.name };
      let preset: string | undefined = args.presetPath;
      if (!preset && args.useDefaultPreset !== false && fs.existsSync(CONFIG.paths.defaultSequencePreset)) {
        preset = CONFIG.paths.defaultSequencePreset;
      }
      if (preset) payload.presetPath = validateReadPath(preset, { mustExist: true });
      return jsonResult(
        await runHost("createSequence", payload, { timeoutMs: (args.timeoutSeconds ?? 60) * 1000 }),
        "Sequence creation requested (confirm Premiere's dialog on screen if it appears).",
      );
    },
  },

  {
    name: "premiere_set_active_sequence",
    title: "Set active sequence",
    description: "Open/activate a sequence by its sequenceID (from premiere_list_sequences).",
    inputSchema: {
      sequenceId: z.string().describe("sequenceID of the sequence to activate."),
    },
    handler: async (args) =>
      jsonResult(await runHost("setActiveSequence", { sequenceId: args.sequenceId }), "Active sequence set."),
  },

  {
    name: "premiere_get_sequence_tracks",
    title: "Get sequence tracks & clips",
    description:
      "Return the video and audio tracks of a sequence (active one if no id given), with per-clip names and in/out/start/end times. Read-only. Set includeClips:false for a lighter summary.",
    inputSchema: {
      sequenceId: z.string().optional().describe("Target sequence (defaults to the active one)."),
      includeClips: z.boolean().optional().describe("Include the clips on each track (default true)."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) =>
      jsonResult(
        await runHost("getSequenceTracks", {
          sequenceId: args.sequenceId,
          includeClips: args.includeClips,
        }),
      ),
  },

  {
    name: "premiere_add_marker",
    title: "Add marker",
    description:
      "Add a timeline marker to a sequence at a given time (seconds). Optional name, comment and type (comment|chapter|weblink|segmentation).",
    inputSchema: {
      timeSeconds: z.number().min(0).describe("Marker position in seconds."),
      name: z.string().optional(),
      comment: z.string().optional(),
      type: z.enum(["comment", "chapter", "weblink", "segmentation"]).optional(),
      sequenceId: z.string().optional().describe("Target sequence (defaults to the active one)."),
    },
    handler: async (args) =>
      jsonResult(
        await runHost("addMarker", {
          sequenceId: args.sequenceId,
          timeSeconds: args.timeSeconds,
          name: args.name,
          comment: args.comment,
          type: args.type,
        }),
        "Marker added.",
      ),
  },

  {
    name: "premiere_list_markers",
    title: "List markers",
    description: "List all markers of a sequence (active one if no id given). Read-only.",
    inputSchema: {
      sequenceId: z.string().optional().describe("Target sequence (defaults to the active one)."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => jsonResult(await runHost("listMarkers", { sequenceId: args.sequenceId })),
  },
];
