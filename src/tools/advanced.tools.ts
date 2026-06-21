/** Tier 2 - advanced / escape-hatch tools (raw ExtendScript, QE menu, capabilities). */
import { z } from "zod";
import { runHost, runRaw } from "../bridge.js";
import { requireConfirmation } from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

export const advancedTools: ToolDef[] = [
  {
    name: "premiere_get_capabilities",
    title: "Get bridge capabilities",
    description:
      "Ask the in-app host which functions it exposes and report app version, project/sequence state. Good for verifying the bridge end-to-end. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => jsonResult(await runHost("getCapabilities")),
  },

  {
    name: "premiere_run_extendscript",
    title: "Run ExtendScript (advanced)",
    description:
      "ESCAPE HATCH: run an arbitrary ExtendScript (ES3) snippet inside Premiere and return its value as JSON. EXTREMELY powerful and can do destructive things, so it requires confirm:true to execute. Use dryRun:true (default) to preview the code first. Prefer the dedicated tools when one exists.",
    inputSchema: {
      code: z.string().describe("ExtendScript (ES3) source. Its final expression value is returned."),
      dryRun: z.boolean().optional().describe("If true (default), only echo the code without running it."),
      confirm: z.boolean().optional().describe("Must be true to actually execute."),
      timeoutMs: z.number().int().min(1000).max(1800000).optional().describe("Call timeout (default 20000)."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) => {
      const dryRun = args.dryRun !== false;
      if (dryRun) {
        return textResult(
          `DRY RUN - not executed. To run, call again with dryRun:false and confirm:true.\n\n--- code ---\n${args.code}`,
        );
      }
      requireConfirmation(args.confirm, "execute arbitrary ExtendScript in Premiere");
      const r = await runRaw(args.code, { timeoutMs: args.timeoutMs ?? 20000 });
      return jsonResult(r, "ExtendScript executed.");
    },
  },

  {
    name: "premiere_run_menu_command",
    title: "Run menu command (QE, experimental)",
    description:
      "EXPERIMENTAL: execute a Premiere menu command by numeric ID via the unsupported QE DOM. Can be unstable/crash-prone -> requires confirm:true. Many actions have dedicated tools; prefer those.",
    inputSchema: {
      menuId: z.number().int().describe("Numeric QE menu command ID."),
      confirm: z.boolean().optional().describe("Must be true to proceed."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) => {
      requireConfirmation(args.confirm, `run QE menu command ${args.menuId}`);
      return jsonResult(await runHost("runMenuCommand", { menuId: args.menuId }), "Menu command executed.");
    },
  },
];
