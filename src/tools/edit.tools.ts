/** Auto-edit primitives: silent sequence creation, clip/title/audio placement, transitions, effects. */
import fs from "node:fs";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { validateReadPath } from "../safety.js";
import { type ToolDef, jsonResult } from "./_kit.js";

export const editTools: ToolDef[] = [
  {
    name: "premiere_new_sequence",
    title: "New sequence (silent)",
    description:
      "Create a new sequence WITHOUT any dialog, using a .sqpreset (app.project.newSequence). This is the reliable, fully-automatic way to make a sequence. Defaults to HD 1080p 25fps; pass presetPath (from premiere_list_sequence_presets) for other formats (e.g. 9:16 vertical, 4K).",
    inputSchema: {
      name: z.string().describe("Name of the new sequence."),
      presetPath: z.string().optional().describe("Absolute .sqpreset path (defaults to HD 1080p 25fps)."),
    },
    handler: async (args) => {
      const preset = args.presetPath
        ? validateReadPath(args.presetPath, { mustExist: true })
        : CONFIG.paths.defaultSequencePreset;
      if (!fs.existsSync(preset)) {
        throw new Error(`Sequence preset not found: ${preset}. Pass a valid presetPath.`);
      }
      return jsonResult(
        await runHost("newSequenceFromPreset", { name: args.name, presetPath: preset }, { timeoutMs: 30000 }),
        "Sequence created (no dialog).",
      );
    },
  },

  {
    name: "premiere_place_clip",
    title: "Place clip on timeline",
    description:
      "Place a media clip on a video track at a given time (seconds). Imports the file if needed. Optionally trim with inSeconds/outSeconds. mode 'overwrite' (default) stamps over; 'insert' ripples later clips right. The clip's own audio is routed automatically.",
    inputSchema: {
      mediaPath: z.string().describe("Absolute path to the media file."),
      videoTrack: z.number().int().min(1).optional().describe("Target video track, 1-based (default 1)."),
      atSeconds: z.number().min(0).optional().describe("Start time on the timeline in seconds (default 0)."),
      inSeconds: z.number().min(0).optional().describe("Trim: source in-point (seconds)."),
      outSeconds: z.number().min(0).optional().describe("Trim: source out-point (seconds)."),
      mode: z.enum(["overwrite", "insert"]).optional().describe("overwrite (default) or insert (ripple)."),
    },
    handler: async (args) => {
      const mediaPath = validateReadPath(args.mediaPath, { mustExist: true });
      return jsonResult(
        await runHost(
          "placeClip",
          {
            mediaPath,
            videoTrack: args.videoTrack,
            atSeconds: args.atSeconds,
            inSeconds: args.inSeconds,
            outSeconds: args.outSeconds,
            ripple: args.mode === "insert",
          },
          { timeoutMs: 60000 },
        ),
        "Clip placed.",
      );
    },
  },

  {
    name: "premiere_add_title",
    title: "Add title / text",
    description:
      "Add an animated title to the timeline by importing a Motion Graphics Template (.mogrt) and setting its text. Defaults to Premiere's built-in 'Basic Title'. Place on a video track above your footage. Optional durationSeconds.",
    inputSchema: {
      text: z.string().describe("The title text to show."),
      atSeconds: z.number().min(0).optional().describe("Start time in seconds (default 0)."),
      durationSeconds: z.number().min(0.2).optional().describe("How long the title stays (best-effort)."),
      videoTrack: z.number().int().min(1).optional().describe("Video track, 1-based (default 2 = above footage)."),
      mogrtPath: z.string().optional().describe("Custom .mogrt template (defaults to Basic Title)."),
    },
    handler: async (args) => {
      const payload: Record<string, unknown> = {
        text: args.text,
        atSeconds: args.atSeconds,
        durationSeconds: args.durationSeconds,
        videoTrack: args.videoTrack,
      };
      if (args.mogrtPath) payload.mogrtPath = validateReadPath(args.mogrtPath, { mustExist: true });
      return jsonResult(await runHost("addTitle", payload, { timeoutMs: 60000 }), "Title added.");
    },
  },

  {
    name: "premiere_add_audio",
    title: "Add audio / music",
    description:
      "Place an audio file (music, SFX, voiceover) on an audio track at a given time. Imports if needed. Optionally trim with inSeconds/outSeconds.",
    inputSchema: {
      mediaPath: z.string().describe("Absolute path to the audio file."),
      audioTrack: z.number().int().min(1).optional().describe("Audio track, 1-based (default 1)."),
      atSeconds: z.number().min(0).optional().describe("Start time in seconds (default 0)."),
      inSeconds: z.number().min(0).optional(),
      outSeconds: z.number().min(0).optional(),
      mode: z.enum(["overwrite", "insert"]).optional(),
    },
    handler: async (args) => {
      const mediaPath = validateReadPath(args.mediaPath, { mustExist: true });
      return jsonResult(
        await runHost(
          "addAudio",
          { mediaPath, audioTrack: args.audioTrack, atSeconds: args.atSeconds, inSeconds: args.inSeconds, outSeconds: args.outSeconds, ripple: args.mode === "insert" },
          { timeoutMs: 60000 },
        ),
        "Audio placed.",
      );
    },
  },

  {
    name: "premiere_add_transition",
    title: "Add transition (QE)",
    description:
      "Add a video transition (e.g. 'Cross Dissolve', 'Dip to Black', 'Film Dissolve') to a clip's cut, via the QE DOM. Experimental/unsupported but works on PPro 25. clipIndex is 0-based on the track.",
    inputSchema: {
      name: z.string().optional().describe("Transition name (default 'Cross Dissolve')."),
      videoTrack: z.number().int().min(1).optional().describe("Video track, 1-based (default 1)."),
      clipIndex: z.number().int().min(0).optional().describe("Clip index on the track (default 0)."),
      durationSeconds: z.number().min(0.1).optional().describe("Transition length (default 0.5)."),
      position: z.number().min(0).max(1).optional().describe("0=end-at-cut, 0.5=centered, 1=start-at-cut."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) =>
      jsonResult(await runHost("addTransition", args, { timeoutMs: 30000 }), "Transition added."),
  },

  {
    name: "premiere_add_effect",
    title: "Add video effect (QE)",
    description:
      "Apply a video effect by name (e.g. 'Directional Blur', 'Warp Stabilizer', 'Gaussian Blur') to a clip, via the QE DOM. Experimental. clipIndex is 0-based on the track.",
    inputSchema: {
      name: z.string().describe("Effect name as shown in Premiere's Effects panel."),
      videoTrack: z.number().int().min(1).optional(),
      clipIndex: z.number().int().min(0).optional(),
    },
    annotations: { destructiveHint: true },
    handler: async (args) =>
      jsonResult(await runHost("addEffect", args, { timeoutMs: 30000 }), "Effect added."),
  },

  {
    name: "premiere_keyframe",
    title: "Keyframe a clip (Motion/Opacity)",
    description:
      "Animate a clip with keyframes for organic, cinematic motion: property scale|opacity|rotation|position. Each key has at (seconds from the clip start), value (number; for position an [x,y] array), and interp (linear|hold|bezier|ease - bezier/ease give smooth ease-in/out). e.g. a push-in: scale 100->112 over 0..duration with ease. VERIFIED scriptable. (Speed ramps / time-remap are NOT reliably scriptable - bake those into the Remotion render.)",
    inputSchema: {
      property: z.enum(["scale", "opacity", "rotation", "position"]).describe("Which Motion/Opacity property to animate."),
      keys: z
        .array(
          z.object({
            at: z.number().min(0).describe("Seconds from the clip's start."),
            value: z.union([z.number(), z.array(z.number())]).describe("Value (number; [x,y] for position)."),
            interp: z.enum(["linear", "hold", "bezier", "ease"]).optional().describe("Interpolation (default bezier)."),
          }),
        )
        .min(1)
        .describe("Keyframes in time order."),
      videoTrack: z.number().int().min(1).optional().describe("Video track (default 1)."),
      clipIndex: z.number().int().min(0).optional().describe("Clip index on the track (default 0)."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) =>
      jsonResult(await runHost("keyframeClip", args, { timeoutMs: 30000 }), "Keyframes applied."),
  },

  {
    name: "premiere_add_overlay",
    title: "Add overlay (light leak / dust / grain)",
    description:
      "Place a media clip as an OVERLAY on a higher video track (default V2) with a blend mode (screen|add|overlay|multiply|soft light|...) and opacity - the cinematic way to add light leaks, dust, grain or letterbox elements. Combine with premiere_keyframe to fade the overlay in/out.",
    inputSchema: {
      mediaPath: z.string().describe("Absolute path to the overlay media (e.g. a light-leak mp4)."),
      videoTrack: z.number().int().min(1).optional().describe("Track to place it on (default 2)."),
      atSeconds: z.number().min(0).optional(),
      outSeconds: z.number().min(0).optional(),
      blendMode: z
        .enum(["normal", "screen", "add", "overlay", "multiply", "soft light", "hard light", "lighten", "darken"])
        .optional()
        .describe("Blend mode (default screen - ideal for light leaks)."),
      opacity: z.number().min(0).max(100).optional().describe("Clip opacity 0-100."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      validateReadPath(args.mediaPath, { mustExist: true });
      return jsonResult(await runHost("addOverlay", args, { timeoutMs: 60000 }), "Overlay added.");
    },
  },

  {
    name: "premiere_apply_lumetri",
    title: "Apply Lumetri Color (best-effort)",
    description:
      "Add a Lumetri Color effect to a clip (via QE) and report its parameters. NOTE: setting LUT/.cube and color params via script is version-fragile in Premiere; for a reliable cinematic grade (teal & orange etc.) bake it into the Remotion render instead. Use this to attach Lumetri so you can grade by hand, or pair with premiere_run_extendscript to set specific params.",
    inputSchema: {
      videoTrack: z.number().int().min(1).optional(),
      clipIndex: z.number().int().min(0).optional(),
    },
    annotations: { destructiveHint: true },
    handler: async (args) =>
      jsonResult(await runHost("applyLumetri", args, { timeoutMs: 30000 }), "Lumetri Color attached."),
  },
];
