/**
 * Beat-cut short-video mode: cut a folder of footage to the beat of a music track.
 *   detect beats -> build shots that switch exactly on the beat -> place trimmed
 *   clips on V1 -> music on A1 -> export. Built on the verified primitives.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { runPowerShell } from "../exec.js";
import { requireConfirmation, validateReadPath, validateWritePath } from "../safety.js";
import { type ToolDef, jsonResult } from "./_kit.js";

const VIDEO_EXT = /\.(mp4|mov|m4v|mkv|avi|webm|mxf)$/i;

function scanFootage(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((f) => VIDEO_EXT.test(f))
    .map((f) => path.join(dir, f))
    .sort();
}

async function probeDuration(p: string): Promise<number> {
  const r = await runPowerShell(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${p.replace(/"/g, "")}"`, { timeoutMs: 15000 });
  const d = parseFloat(r.stdout.trim());
  return Number.isFinite(d) ? d : 0;
}

interface Beats {
  ok: boolean;
  bpm: number | null;
  durationSec: number;
  beats: number[];
  error?: string;
}

async function detectBeats(audio: string, sensitivity: number): Promise<Beats> {
  const r = await runPowerShell(`python "${CONFIG.paths.beatScript.replace(/"/g, "")}" "${audio.replace(/"/g, "")}" ${sensitivity}`, { timeoutMs: 120000 });
  const line = r.stdout.split(/\r?\n/).filter(Boolean).pop() ?? "";
  const j = JSON.parse(line) as Beats;
  if (!j.ok) throw new Error(`Beat detection failed: ${j.error}`);
  return j;
}

function shuffled<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const cutTools: ToolDef[] = [
  {
    name: "premiere_beat_cut_video",
    title: "Beat-cut short video (auto)",
    description:
      "Automatically cut a set of footage clips to the beat of a music track. Detects beats, builds shots that switch exactly on the beat (every `beatsPerCut` beats), places trimmed segments on V1, lays the music on A1, and optionally renders it out. Provide a footage folder or explicit clip paths + a music file. Footage is conformed to a 1080p sequence (or 9:16 vertical).",
    inputSchema: {
      footageDir: z.string().optional().describe("Folder containing the footage clips (video files)."),
      footagePaths: z.array(z.string()).optional().describe("Explicit list of clip paths (overrides footageDir)."),
      musicPath: z.string().describe("Music track the cuts are timed to."),
      beatsPerCut: z.number().int().min(1).max(16).optional().describe("Beats per shot: 1=cut on every beat, 2=every 2nd (default 2)."),
      sensitivity: z.number().min(0).max(1).optional().describe("Beat detection sensitivity (default 0.55)."),
      order: z.enum(["sequence", "shuffle"]).optional().describe("Use clips in order or shuffle (default sequence)."),
      aspect: z.enum(["16:9", "9:16"]).optional().describe("Output orientation (default 16:9)."),
      maxShots: z.number().int().min(2).max(400).optional().describe("Cap the number of shots (default 120)."),
      maxDurationSeconds: z.number().min(2).optional().describe("Stop cutting after this many seconds (default = music length)."),
      pushIn: z.boolean().optional().describe("Add a subtle scale push-in to each shot for energy (slower; default false)."),
      sequencePresetPath: z.string().optional().describe("Override the .sqpreset."),
      outputPath: z.string().optional().describe("If set, render the result to this file."),
      exportPresetPath: z.string().optional().describe("Override the .epr export preset."),
      confirm: z.boolean().optional().describe("Required only if the output already exists."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      // 1) Resolve footage.
      let footage: string[];
      if (args.footagePaths?.length) {
        footage = (args.footagePaths as string[]).map((p) => validateReadPath(p, { mustExist: true }));
      } else if (args.footageDir) {
        const dir = validateReadPath(args.footageDir, { mustExist: true });
        footage = scanFootage(dir).map((p) => validateReadPath(p, { mustExist: true }));
      } else {
        throw new Error("Provide footageDir or footagePaths.");
      }
      if (footage.length === 0) throw new Error("No video files found in the footage source.");
      const music = validateReadPath(args.musicPath, { mustExist: true });

      // 2) Beats + clip durations.
      const beatsInfo = await detectBeats(music, args.sensitivity ?? 0.55);
      if (beatsInfo.beats.length < 2) {
        throw new Error(`Only ${beatsInfo.beats.length} beat(s) detected - need a more rhythmic track or higher sensitivity.`);
      }
      const durations = await Promise.all(footage.map(probeDuration));

      // 3) Cut points = every beatsPerCut-th beat, within the time budget.
      const bpc = args.beatsPerCut ?? 2;
      const budget = args.maxDurationSeconds ?? beatsInfo.durationSec;
      const cuts = beatsInfo.beats.filter((_, i) => i % bpc === 0 && beatsInfo.beats[i] <= budget);
      const maxShots = args.maxShots ?? 120;

      // 4) Build the shot list (each shot exactly fills a beat interval).
      const orderList = args.order === "shuffle" ? shuffled(footage.map((_, i) => i)) : footage.map((_, i) => i);
      const video: Record<string, unknown>[] = [];
      const usage: Record<number, number> = {};
      const warnings: string[] = [];
      for (let i = 0; i < cuts.length - 1 && video.length < maxShots; i++) {
        const start = cuts[i];
        const end = cuts[i + 1];
        const len = end - start;
        if (len <= 0.05) continue;
        const ci = orderList[video.length % orderList.length];
        const clip = footage[ci];
        const dur = durations[ci] || 0;
        const useN = usage[ci] ?? 0;
        usage[ci] = useN + 1;
        let offset = 0;
        if (dur > len + 0.05) offset = Math.min(dur - len, useN * len);
        else if (dur < len) warnings.push(`clip too short for a ${len.toFixed(2)}s shot: ${path.basename(clip)}`);
        video.push({
          path: clip,
          track: 1,
          at: Number(start.toFixed(3)),
          in: Number(offset.toFixed(3)),
          out: Number((offset + len).toFixed(3)),
        });
      }
      if (video.length === 0) throw new Error("No usable shots could be built from the beats.");

      // 5) Assemble in one atomic host call: sequence + footage on V1 + music on A1.
      const presetPath = args.sequencePresetPath
        ? validateReadPath(args.sequencePresetPath, { mustExist: true })
        : args.aspect === "9:16"
          ? CONFIG.paths.verticalSequencePreset
          : CONFIG.paths.landscape30Preset;
      const spec = {
        sequence: { name: `Beat Cut (${beatsInfo.bpm ?? "?"} BPM)`, presetPath },
        video,
        audio: [{ path: music, track: 1, at: 0 }],
      };
      const build = await runHost("buildTimeline", spec, { timeoutMs: 300000 });

      // 6) Optional per-shot push-in.
      if (args.pushIn) {
        for (let i = 0; i < video.length; i++) {
          try {
            await runHost(
              "keyframeClip",
              { property: "scale", videoTrack: 1, clipIndex: i, keys: [{ at: 0, value: 100, interp: "ease" }, { at: 5, value: 106, interp: "ease" }] },
              { timeoutMs: 15000 },
            );
          } catch {
            /* best-effort */
          }
        }
      }

      // 7) Export.
      const out: Record<string, unknown> = {
        bpm: beatsInfo.bpm,
        beatsPerCut: bpc,
        shots: video.length,
        clips: footage.length,
        warnings: [...warnings, ...((build as any)?.warnings ?? [])],
        build,
      };
      if (args.outputPath) {
        const outAbs = validateWritePath(args.outputPath);
        const preset = args.exportPresetPath ? validateReadPath(args.exportPresetPath, { mustExist: true }) : CONFIG.paths.defaultExportPreset;
        if (fs.existsSync(outAbs)) requireConfirmation(args.confirm, `overwrite existing output ${outAbs}`);
        fs.mkdirSync(path.dirname(outAbs), { recursive: true });
        out.export = await runHost("exportSequenceDirect", { outputPath: outAbs, presetPath: preset, range: "entire" }, { timeoutMs: 30 * 60000 });
      }
      return jsonResult(out, `Beat-cut: ${video.length} shots from ${footage.length} clip(s) at ${beatsInfo.bpm ?? "?"} BPM.`);
    },
  },
];
