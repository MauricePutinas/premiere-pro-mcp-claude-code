/** Audio beat/onset detection + sync to the timeline (markers on beats). */
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { runPowerShell } from "../exec.js";
import { validateReadPath } from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

interface BeatResult {
  ok: boolean;
  bpm: number | null;
  durationSec: number;
  beatCount: number;
  beats: number[];
  strength: number[];
  error?: string;
}

async function detect(audioPath: string, sensitivity: number): Promise<BeatResult> {
  const ps = `python "${CONFIG.paths.beatScript.replace(/'/g, "''")}" "${audioPath.replace(/'/g, "''")}" ${sensitivity}`;
  const res = await runPowerShell(ps, { timeoutMs: 120000 });
  const line = res.stdout.split(/\r?\n/).filter(Boolean).pop() ?? "";
  let parsed: BeatResult;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error(`Beat detector returned no JSON. ${res.stderr.slice(0, 300) || line.slice(0, 300)}`);
  }
  if (!parsed.ok) throw new Error(`Beat detection failed: ${parsed.error}`);
  return parsed;
}

export const beatsTools: ToolDef[] = [
  {
    name: "premiere_detect_beats",
    title: "Detect beats / onsets in audio",
    description:
      "Analyze an audio file (any format, via ffmpeg) and return the beat/onset times in seconds, their strength, and an estimated BPM. Use the returned times to cut clips, place keyframes or markers on the beat / bass drops. Read-only (no Premiere needed).",
    inputSchema: {
      audioPath: z.string().describe("Absolute path to the audio file."),
      sensitivity: z.number().min(0).max(1).optional().describe("0=only strong hits, 1=many onsets (default 0.5)."),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: async (args) => {
      const audio = validateReadPath(args.audioPath, { mustExist: true });
      const r = await detect(audio, args.sensitivity ?? 0.5);
      return jsonResult(r, `Found ${r.beatCount} beat(s)${r.bpm ? `, ~${r.bpm} BPM` : ""}.`);
    },
  },

  {
    name: "premiere_add_beat_markers",
    title: "Add markers on detected beats",
    description:
      "Detect beats in an audio file and drop a timeline marker on each beat of the active (or given) sequence - so you can cut/edit precisely on the music. Returns how many markers were placed.",
    inputSchema: {
      audioPath: z.string().describe("Absolute path to the audio file to analyze."),
      sensitivity: z.number().min(0).max(1).optional().describe("Beat sensitivity (default 0.5)."),
      sequenceId: z.string().optional().describe("Target sequence (defaults to active)."),
      offsetSeconds: z.number().optional().describe("Shift all markers by this many seconds (if the music doesn't start at 0)."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const audio = validateReadPath(args.audioPath, { mustExist: true });
      const r = await detect(audio, args.sensitivity ?? 0.5);
      if (r.beatCount === 0) return textResult("No beats detected - nothing to mark.");
      const off = args.offsetSeconds ?? 0;
      const markers = r.beats.map((t, i) => ({ timeSeconds: Math.max(0, t + off), name: `Beat ${i + 1}` }));
      const placed = await runHost("addMarkers", { markers, sequenceId: args.sequenceId }, { timeoutMs: 120000 });
      return jsonResult({ bpm: r.bpm, ...((placed ?? {}) as object), beats: r.beats }, `Placed markers on ${r.beatCount} beats.`);
    },
  },
];
