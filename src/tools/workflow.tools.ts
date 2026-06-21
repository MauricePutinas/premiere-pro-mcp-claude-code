/** Composed, higher-level workflow tools built on the primitives. */
import { z } from "zod";
import { isBridgeUp, runHost } from "../bridge.js";
import { type ToolDef, jsonResult } from "./_kit.js";

async function tryHost(fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  try {
    return await runHost(fn, args);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export const workflowTools: ToolDef[] = [
  {
    name: "premiere_generate_report",
    title: "Generate project report",
    description:
      "Produce a single consolidated, read-only report of the current state: app info, project metadata, all sequences, the active sequence's tracks, and a sample of project items. Great as a first overview.",
    inputSchema: {
      includeTracks: z.boolean().optional().describe("Include the active sequence's tracks/clips (default true)."),
      itemSample: z.number().int().min(0).max(2000).optional().describe("How many project items to include (default 100)."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const app = await tryHost("getAppInfo");
      const report: Record<string, unknown> = { app };
      const hasProject = (app as any)?.hasProject === true;
      if (hasProject) {
        report.project = await tryHost("getProjectInfo");
        report.sequences = await tryHost("listSequences");
        if (args.includeTracks !== false && (app as any)?.hasActiveSequence) {
          report.activeSequenceTracks = await tryHost("getSequenceTracks", { includeClips: true });
        }
        report.projectItems = await tryHost("listProjectItems", { limit: args.itemSample ?? 100, includeMedia: true });
      } else {
        report.note = "No project is open - only app info is available.";
      }
      return jsonResult(report, "Premiere state report.");
    },
  },

  {
    name: "premiere_bridge_selftest",
    title: "Bridge self-test",
    description:
      "Run a sequence of safe, read-only checks against the live bridge and report pass/fail per step. Use to verify the whole chain (MCP -> panel -> ExtendScript) is healthy.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => {
      const steps: { step: string; ok: boolean; detail?: unknown }[] = [];
      const up = await isBridgeUp();
      steps.push({ step: "bridge_reachable", ok: up });
      if (up) {
        for (const fn of ["getCapabilities", "getAppInfo"]) {
          try {
            const r = await runHost(fn);
            steps.push({ step: fn, ok: true, detail: r });
          } catch (e) {
            steps.push({ step: fn, ok: false, detail: e instanceof Error ? e.message : String(e) });
          }
        }
      }
      const passed = steps.every((s) => s.ok);
      return jsonResult({ passed, steps }, passed ? "All bridge checks passed." : "Some bridge checks failed.");
    },
  },
];
