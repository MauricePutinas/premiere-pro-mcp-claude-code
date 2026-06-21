/** High-level auto-edit: build a full timeline from an edit-spec, and a cinematic intro generator. */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { requireConfirmation, validateReadPath, validateWritePath } from "../safety.js";
import { type ToolDef, jsonResult } from "./_kit.js";

const clipSchema = z.object({
  path: z.string(),
  track: z.number().int().min(1).optional(),
  at: z.number().min(0).optional(),
  in: z.number().min(0).optional(),
  out: z.number().min(0).optional(),
  ripple: z.boolean().optional(),
});
const titleSchema = z.object({
  text: z.string(),
  track: z.number().int().min(1).optional(),
  at: z.number().min(0).optional(),
  duration: z.number().min(0.2).optional(),
  mogrt: z.string().optional(),
});
const audioSchema = z.object({
  path: z.string(),
  track: z.number().int().min(1).optional(),
  at: z.number().min(0).optional(),
  in: z.number().min(0).optional(),
  out: z.number().min(0).optional(),
});
const transitionSchema = z.object({
  name: z.string().optional(),
  videoTrack: z.number().int().min(1).optional(),
  clipIndex: z.number().int().min(0).optional(),
  durationSeconds: z.number().min(0.1).optional(),
  position: z.number().min(0).max(1).optional(),
});
const effectSchema = z.object({
  name: z.string(),
  videoTrack: z.number().int().min(1).optional(),
  clipIndex: z.number().int().min(0).optional(),
});

/** Shared: render the active sequence to a file with overwrite gating. */
async function exportActive(
  outputPath: string,
  presetPath: string | undefined,
  confirm: boolean | undefined,
  timeoutMinutes: number,
): Promise<unknown> {
  const outAbs = validateWritePath(outputPath);
  const presetAbs = presetPath
    ? validateReadPath(presetPath, { mustExist: true })
    : CONFIG.paths.defaultExportPreset;
  if (!fs.existsSync(presetAbs)) throw new Error(`Export preset not found: ${presetAbs}`);
  if (fs.existsSync(outAbs)) requireConfirmation(confirm, `overwrite existing output ${outAbs}`);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  return runHost(
    "exportSequenceDirect",
    { outputPath: outAbs, presetPath: presetAbs, range: "entire" },
    { timeoutMs: timeoutMinutes * 60000 },
  );
}

export const buildTools: ToolDef[] = [
  {
    name: "premiere_build_video",
    title: "Build video from edit-spec",
    description:
      "Assemble a whole timeline in one shot from a JSON edit-spec: create a sequence, place video clips, add titles (MOGRT), add audio, apply transitions/effects - then optionally render it out. This is the main fully-automatic assembly tool. All asset paths must exist. Returns a per-step report with warnings for any step that failed (the rest still apply).",
    inputSchema: {
      sequence: z
        .object({ name: z.string().optional(), presetPath: z.string().optional() })
        .optional()
        .describe("Create a fresh sequence (silent). Omit to build into the active sequence."),
      video: z.array(clipSchema).optional().describe("Video clips to place."),
      titles: z.array(titleSchema).optional().describe("Titles/text via MOGRT."),
      audio: z.array(audioSchema).optional().describe("Audio/music/SFX to place."),
      transitions: z.array(transitionSchema).optional().describe("Transitions (QE)."),
      effects: z.array(effectSchema).optional().describe("Video effects (QE)."),
      export: z
        .object({
          outputPath: z.string(),
          presetPath: z.string().optional(),
          confirm: z.boolean().optional(),
          timeoutMinutes: z.number().min(1).max(720).optional(),
        })
        .optional()
        .describe("Render the result to a file after assembly."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      // Validate every referenced asset exists before touching Premiere.
      for (const v of args.video ?? []) validateReadPath(v.path, { mustExist: true });
      for (const a of args.audio ?? []) validateReadPath(a.path, { mustExist: true });
      for (const t of args.titles ?? []) if (t.mogrt) validateReadPath(t.mogrt, { mustExist: true });

      const spec: Record<string, unknown> = {};
      if (args.sequence) {
        const presetPath = args.sequence.presetPath
          ? validateReadPath(args.sequence.presetPath, { mustExist: true })
          : CONFIG.paths.defaultSequencePreset;
        spec.sequence = { name: args.sequence.name ?? "Auto Sequence", presetPath };
      }
      if (args.video) spec.video = args.video;
      if (args.audio) spec.audio = args.audio;
      if (args.titles) spec.titles = args.titles;
      if (args.transitions) spec.transitions = args.transitions;
      if (args.effects) spec.effects = args.effects;

      const report = await runHost("buildTimeline", spec, { timeoutMs: 180000 });
      const out: Record<string, unknown> = { build: report };
      if (args.export) {
        out.export = await exportActive(
          args.export.outputPath,
          args.export.presetPath,
          args.export.confirm,
          args.export.timeoutMinutes ?? 30,
        );
      }
      return jsonResult(out, "Timeline built." + (args.export ? " Export attempted." : ""));
    },
  },

  {
    name: "premiere_create_intro",
    title: "Create cinematic intro (auto)",
    description:
      "Fully automatic cinematic logo/title intro. Creates a sequence, places an animated logo (defaults to the user's M.P logo), overlays a title (and optional subtitle) via MOGRT, adds music, and optionally renders it to a file. Best results come from a PRE-RENDERED animated logo with alpha/own background (Remotion/After Effects output) - Premiere composites + exports. Returns the build report.",
    inputSchema: {
      title: z.string().describe("Main title text, e.g. 'M.P CINEMATIC'."),
      subtitle: z.string().optional().describe("Optional subtitle / tagline."),
      logoPath: z
        .string()
        .optional()
        .describe("Animated logo video (mp4/mov/webm) or image. Defaults to the M.P cinematic logo if present."),
      musicPath: z.string().optional().describe("Background music/SFX audio file."),
      durationSeconds: z.number().min(2).max(30).optional().describe("Intro length (default 6)."),
      aspect: z.enum(["16:9", "9:16"]).optional().describe("16:9 (default) or 9:16 vertical."),
      sequencePresetPath: z.string().optional().describe("Override the .sqpreset."),
      outputPath: z.string().optional().describe("If set, render the intro to this file."),
      exportPresetPath: z.string().optional().describe("Override the .epr export preset."),
      confirm: z.boolean().optional().describe("Required only if outputPath already exists."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const dur = args.durationSeconds ?? 6;
      // Resolve the logo (default to the bundled brand logo in the Remotion project).
      const logoDefaults = [path.join(CONFIG.paths.remotionIntroDir, "public", "logo.png")];
      let logoPath = args.logoPath;
      if (!logoPath) logoPath = logoDefaults.find((p) => fs.existsSync(p));
      if (!logoPath) throw new Error("No logoPath given and no default logo found - pass logoPath.");
      validateReadPath(logoPath, { mustExist: true });

      // Sequence preset by aspect.
      let presetPath = args.sequencePresetPath
        ? validateReadPath(args.sequencePresetPath, { mustExist: true })
        : args.aspect === "9:16"
          ? CONFIG.paths.verticalSequencePreset
          : CONFIG.paths.defaultSequencePreset;
      if (!fs.existsSync(presetPath)) presetPath = CONFIG.paths.defaultSequencePreset;

      // Build the spec: logo on V1 (full), title on V2, optional subtitle (lower third) on V3, music on A1.
      const titles: Record<string, unknown>[] = [
        { text: args.title, track: 2, at: Math.min(0.8, dur * 0.15), duration: dur - 0.8 },
      ];
      if (args.subtitle) {
        titles.push({
          text: args.subtitle,
          track: 3,
          at: Math.min(1.4, dur * 0.25),
          duration: dur - 1.4,
          mogrt: fs.existsSync(CONFIG.paths.defaultLowerThirdMogrt) ? CONFIG.paths.defaultLowerThirdMogrt : undefined,
        });
      }
      const spec: Record<string, unknown> = {
        sequence: { name: `Intro - ${args.title}`, presetPath },
        video: [{ path: logoPath, track: 1, at: 0, out: dur }],
        titles,
      };
      if (args.musicPath) {
        validateReadPath(args.musicPath, { mustExist: true });
        // Music on A2 so it doesn't clobber the logo clip's own audio on A1.
        spec.audio = [{ path: args.musicPath, track: 2, at: 0, out: dur }];
      }

      const report = await runHost("buildTimeline", spec, { timeoutMs: 180000 });
      const out: Record<string, unknown> = { intro: report, logo: logoPath, durationSeconds: dur };
      if (args.outputPath) {
        out.export = await exportActive(args.outputPath, args.exportPresetPath, args.confirm, 30);
      }
      return jsonResult(
        out,
        "Cinematic intro assembled" + (args.outputPath ? " and rendered." : " (call premiere_export_sequence to render)."),
      );
    },
  },
];
