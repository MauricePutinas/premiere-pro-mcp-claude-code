/**
 * Intro Director: the world-class auto-intro pipeline.
 *   Remotion renders the cinematic visual (neon, your brand) ->
 *   a timed sound-design bed is synthesized ->
 *   Premiere composites video + bed (+ music) and exports 16:9 and/or 9:16.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runHost } from "../bridge.js";
import { runPowerShell } from "../exec.js";
import { requireConfirmation, validateReadPath, validateWritePath } from "../safety.js";
import { type ToolDef, jsonResult } from "./_kit.js";

const psq = (s: string) => s.replace(/'/g, "''");

async function runInDir(dir: string, cmdline: string, timeoutMs: number) {
  const script = `Set-Location -LiteralPath '${psq(dir)}'\n${cmdline}\nexit $LASTEXITCODE`;
  return runPowerShell(script, { timeoutMs });
}

async function exportActiveTo(
  outputPath: string,
  presetPath: string | undefined,
  confirm: boolean | undefined,
  timeoutMin: number,
): Promise<unknown> {
  const outAbs = validateWritePath(outputPath);
  const preset = presetPath ? validateReadPath(presetPath, { mustExist: true }) : CONFIG.paths.defaultExportPreset;
  if (!fs.existsSync(preset)) throw new Error(`Export preset not found: ${preset}`);
  if (fs.existsSync(outAbs)) requireConfirmation(confirm, `overwrite existing output ${outAbs}`);
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  return runHost("exportSequenceDirect", { outputPath: outAbs, presetPath: preset, range: "entire" }, { timeoutMs: timeoutMin * 60000 });
}

export const directorTools: ToolDef[] = [
  {
    name: "premiere_create_brand_intro",
    title: "Create world-class brand intro (auto)",
    description:
      "THE flagship: produce a cinematic, broadcast-style brand intro fully automatically. Renders a neon Remotion visual (your M.P brand language) with your title/subtitle, synthesizes a timed sound-design bed (whoosh/impact/riser/sub/ambience), composites it in Premiere, and exports 16:9 and/or 9:16. Requires the Remotion project (a path WITHOUT '!') and the bridge panel. Overwriting outputs needs confirm:true.",
    inputSchema: {
      title: z.string().describe("Big title text, e.g. 'M.P'."),
      subtitle: z.string().optional().describe("Tagline, e.g. 'KI · AUTOMATISIERUNG · VIDEO'."),
      accent: z.string().optional().describe("Primary neon color (hex, default cyan #00e7d4)."),
      accent2: z.string().optional().describe("Secondary neon color (hex, default green #8cff3a)."),
      style: z
        .enum(["neural", "stadium", "datagrid", "glass"])
        .optional()
        .describe("Visual style preset: neural (default brand), stadium (broadcast god-rays), datagrid (AI control room), glass (premium glassmorphism)."),
      grade: z.enum(["neon", "teal-orange", "mono", "none"]).optional().describe("Cinematic color grade (default neon)."),
      gradeStrength: z.number().min(0).max(2).optional().describe("Grade intensity (default 1; push to 1.3-1.6 for a stronger look)."),
      titleStyle: z.enum(["stack", "spread", "minimal"]).optional().describe("Title treatment: 'spread' = epic wide-tracked uppercase (default stack)."),
      lightLeak: z.boolean().optional().describe("Add a drifting warm light leak (default true)."),
      logoPath: z.string().optional().describe("Transparent logo PNG to feature (defaults to the bundled M.P logo)."),
      musicPath: z.string().optional().describe("Optional music bed (added under the SFX)."),
      durationSeconds: z.number().min(3).max(20).optional().describe("Intro length (default 6)."),
      aspect: z.enum(["16:9", "9:16", "both"]).optional().describe("Output format (default 16:9)."),
      withSfx: z.boolean().optional().describe("Add the synthesized sound-design bed (default true)."),
      outputDir: z.string().optional().describe("Folder for the exported file(s)."),
      outputPath: z.string().optional().describe("Exact output file (single aspect only)."),
      exportPresetPath: z.string().optional().describe("Override the .epr export preset."),
      confirm: z.boolean().optional().describe("Required only if an output file already exists."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const remDir = CONFIG.paths.remotionIntroDir;
      if (!fs.existsSync(path.join(remDir, "package.json")) || !fs.existsSync(path.join(remDir, "src", "index.ts"))) {
        throw new Error(
          `Remotion intro project not found at ${remDir}. It must live in a path WITHOUT "!" (webpack limitation). ` +
            `Set PREMIERE_MCP_REMOTION_DIR to its location.`,
        );
      }
      const dur = args.durationSeconds ?? 6;
      const durFrames = Math.round(dur * 30);
      const withSfx = args.withSfx !== false;
      const aspects = args.aspect === "both" ? ["16:9", "9:16"] : [args.aspect ?? "16:9"];

      if (args.logoPath) {
        const lp = validateReadPath(args.logoPath, { mustExist: true });
        fs.copyFileSync(lp, path.join(remDir, "public", "logo.png"));
      }
      const music = args.musicPath ? validateReadPath(args.musicPath, { mustExist: true }) : undefined;
      const safeTitle = args.title.replace(/[^\w.-]+/g, "_") || "Intro";
      const targetDir = args.outputDir ?? CONFIG.paths.defaultOutputDir;

      const renderOutDir = path.join(remDir, "out");
      fs.mkdirSync(renderOutDir, { recursive: true });

      const results: Record<string, unknown>[] = [];
      for (const asp of aspects) {
        const warnings: string[] = [];
        const comp = asp === "9:16" ? "BrandIntroPortrait" : "BrandIntroLandscape";
        const seqPreset = asp === "9:16" ? CONFIG.paths.verticalSequencePreset : CONFIG.paths.landscape30Preset;
        const tag = asp.replace(":", "x");
        const visual = path.join(renderOutDir, `intro_${tag}.mp4`);
        const propsFile = path.join(renderOutDir, `props_${tag}.json`);
        // Only pass explicitly-set look params; everything else resolves from the style preset.
        const props: Record<string, unknown> = {
          title: args.title,
          subtitle: args.subtitle ?? "",
          durationInFrames: durFrames,
          style: args.style ?? "neural",
        };
        if (args.accent) props.accent = args.accent;
        if (args.accent2) props.accent2 = args.accent2;
        if (args.grade) props.grade = args.grade;
        if (typeof args.gradeStrength === "number") props.gradeStrength = args.gradeStrength;
        if (args.titleStyle) props.titleStyle = args.titleStyle;
        if (typeof args.lightLeak === "boolean") props.lightLeak = args.lightLeak;
        fs.writeFileSync(propsFile, JSON.stringify(props));

        // 1) Render the Remotion visual.
        const r = await runInDir(
          remDir,
          `npx --no-install remotion render src/index.ts ${comp} "${visual}" --props="${propsFile}" --log=error`,
          12 * 60000,
        );
        if (!fs.existsSync(visual)) {
          throw new Error(`Remotion render failed for ${asp}: ${(r.stderr || r.stdout).slice(-600)}`);
        }

        // 2) Synthesize the timed sound bed.
        let bed: string | undefined;
        if (withSfx) {
          bed = path.join(renderOutDir, `bed_${tag}.wav`);
          await runPowerShell(`python "${psq(CONFIG.paths.sfxBedScript)}" bed ${dur} "${psq(bed)}" ${args.style ?? "neural"}`, { timeoutMs: 60000 });
          if (!fs.existsSync(bed)) {
            warnings.push("sound bed generation failed (python/numpy?) - exported without SFX");
            bed = undefined;
          }
        }

        // 3) Composite in Premiere: sequence matched to fps, video on V1, bed/music on A2/A3.
        await runHost("newSequenceFromPreset", { name: `Intro ${asp} - ${args.title}`, presetPath: seqPreset }, { timeoutMs: 30000 });
        await runHost("placeClip", { mediaPath: visual, videoTrack: 1, atSeconds: 0 }, { timeoutMs: 60000 });
        if (bed) {
          try {
            await runHost("addAudio", { mediaPath: bed, audioTrack: 2, atSeconds: 0 }, { timeoutMs: 60000 });
          } catch (e) {
            warnings.push("could not place SFX bed: " + (e instanceof Error ? e.message : String(e)));
          }
        }
        if (music) {
          try {
            await runHost("addAudio", { mediaPath: music, audioTrack: 3, atSeconds: 0 }, { timeoutMs: 60000 });
          } catch (e) {
            warnings.push("could not place music: " + (e instanceof Error ? e.message : String(e)));
          }
        }

        // 4) Export.
        const out =
          aspects.length === 1 && args.outputPath
            ? args.outputPath
            : path.join(targetDir, `Intro_${safeTitle}_${tag}.mp4`);
        const exp = await exportActiveTo(out, args.exportPresetPath, args.confirm, 30);
        results.push({ aspect: asp, visual, bed: bed ?? null, output: out, export: exp, warnings });
      }

      return jsonResult(
        { title: args.title, durationSeconds: dur, sfx: withSfx, results },
        `Brand intro(s) rendered, scored and exported: ${results.map((r) => r.aspect).join(", ")}.`,
      );
    },
  },
];
