/** Tier 1 - application lifecycle (process control via PowerShell + bridge ping). */
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runPowerShell, runPowerShellJson } from "../exec.js";
import { isBridgeUp, ping } from "../bridge.js";
import { requireConfirmation } from "../safety.js";
import { validateReadPath } from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

interface ProcInfo {
  running: boolean;
  count?: number;
  pid?: number;
  startTime?: string;
}

async function processInfo(): Promise<ProcInfo> {
  const ps = `$p = Get-Process -Name "${CONFIG.premiere.processName}" -ErrorAction SilentlyContinue
if ($p) {
  $arr = @($p)
  @{ running = $true; count = $arr.Count; pid = $arr[0].Id; startTime = $arr[0].StartTime.ToString('o') } | ConvertTo-Json -Compress
} else { @{ running = $false } | ConvertTo-Json -Compress }`;
  const res = await runPowerShellJson<ProcInfo>(ps, { timeoutMs: 10000 });
  return res ?? { running: false };
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export const lifecycleTools: ToolDef[] = [
  {
    name: "premiere_status",
    title: "Premiere status",
    description:
      "Report whether Adobe Premiere Pro is running, whether the in-app MCP bridge panel is reachable, and the app/host version. Always safe to call first.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: async () => {
      const proc = await processInfo();
      let bridge: Record<string, unknown> = { connected: false };
      if (proc.running) {
        try {
          const p = await ping();
          bridge = {
            connected: true,
            hostReady: (p as any).hostReady ?? true,
            appVersion: p.version,
            build: p.build,
            hasProject: p.hasProject,
          };
        } catch (e) {
          bridge = {
            connected: false,
            reason:
              "Premiere is running but the bridge panel is not reachable. Open Window > Extensions > Premiere MCP Bridge.",
          };
        }
      }
      return jsonResult(
        {
          process: proc,
          bridge,
          bridgeUrl: `http://${CONFIG.bridge.host}:${CONFIG.bridge.port}`,
          exe: CONFIG.premiere.exe,
        },
        proc.running
          ? bridge.connected
            ? "Premiere is running and the bridge is connected."
            : "Premiere is running but the bridge panel is NOT open."
          : "Premiere is not running.",
      );
    },
  },

  {
    name: "premiere_launch",
    title: "Launch Premiere",
    description:
      "Start Adobe Premiere Pro. Optionally open a project by absolute .prproj path. Optionally wait until the bridge panel becomes reachable (the panel must be set to auto-open, or opened once manually).",
    inputSchema: {
      projectPath: z
        .string()
        .optional()
        .describe("Absolute path to a .prproj file to open on launch."),
      waitForBridgeSeconds: z
        .number()
        .int()
        .min(0)
        .max(180)
        .optional()
        .describe("Poll the bridge for up to N seconds after launch (default 0 = don't wait)."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const proc = await processInfo();
      if (proc.running) {
        return textResult("Premiere is already running. Use premiere_status to check the bridge.");
      }
      let argList = "";
      if (args.projectPath) {
        const p = validateReadPath(args.projectPath, { mustExist: true });
        argList = ` -ArgumentList @('${p.replace(/'/g, "''")}')`;
      }
      const ps = `Start-Process -FilePath '${CONFIG.premiere.exe.replace(/'/g, "''")}'${argList}; 'launched'`;
      const res = await runPowerShell(ps, { timeoutMs: 15000 });
      if (res.code !== 0 && !/launched/.test(res.stdout)) {
        return textResult(`Failed to launch Premiere: ${res.stderr || res.stdout}`);
      }
      const wait = args.waitForBridgeSeconds ?? 0;
      if (wait > 0) {
        const deadline = Date.now() + wait * 1000;
        while (Date.now() < deadline) {
          if (await isBridgeUp()) {
            return textResult("Premiere launched and the bridge is connected.");
          }
          await sleep(2000);
        }
        return textResult(
          `Premiere launched. The bridge did not become reachable within ${wait}s - open Window > Extensions > Premiere MCP Bridge.`,
        );
      }
      return textResult(
        "Premiere is launching. It can take 20-40s to be ready; then open the bridge panel if it is not set to auto-open.",
      );
    },
  },

  {
    name: "premiere_quit",
    title: "Quit Premiere (graceful)",
    description:
      "Gracefully close Premiere by sending its window the close signal. Premiere will show its OWN save prompt if there are unsaved changes (this is intentional and safe). Requires confirm:true. Use force:true only to hard-kill (data loss).",
    inputSchema: {
      confirm: z.boolean().optional().describe("Must be true to proceed."),
      force: z
        .boolean()
        .optional()
        .describe("Hard-kill the process instead of a graceful close (DISCARDS unsaved work)."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) => {
      requireConfirmation(args.confirm, "quit Premiere Pro");
      const proc = await processInfo();
      if (!proc.running) return textResult("Premiere is not running.");
      if (args.force) {
        requireConfirmation(args.confirm, "FORCE-kill Premiere (unsaved work will be lost)");
        await runPowerShell(
          `Stop-Process -Name "${CONFIG.premiere.processName}" -Force`,
          { timeoutMs: 10000 },
        );
        return textResult("Premiere was force-killed. Unsaved work is lost.");
      }
      const ps = `$p = Get-Process -Name "${CONFIG.premiere.processName}" -ErrorAction SilentlyContinue
if ($p) { @($p)[0].CloseMainWindow() | Out-Null; 'closing' } else { 'not-running' }`;
      const res = await runPowerShell(ps, { timeoutMs: 10000 });
      return textResult(
        `Sent graceful close to Premiere (${res.stdout || "ok"}). If there are unsaved changes, Premiere is now showing its save dialog - answer it on screen.`,
      );
    },
  },

  {
    name: "premiere_restart",
    title: "Restart Premiere",
    description:
      "Gracefully close Premiere, wait, then start it again (optionally reopening a project). Requires confirm:true. Premiere may show a save prompt during close.",
    inputSchema: {
      confirm: z.boolean().optional(),
      projectPath: z.string().optional().describe("Project to reopen after restart."),
    },
    annotations: { destructiveHint: true },
    handler: async (args) => {
      requireConfirmation(args.confirm, "restart Premiere Pro");
      await runPowerShell(
        `$p = Get-Process -Name "${CONFIG.premiere.processName}" -ErrorAction SilentlyContinue; if ($p) { @($p)[0].CloseMainWindow() | Out-Null }`,
        { timeoutMs: 10000 },
      );
      // give it time to exit
      for (let i = 0; i < 15; i++) {
        await sleep(1500);
        const p = await processInfo();
        if (!p.running) break;
      }
      let argList = "";
      if (args.projectPath) {
        const p = validateReadPath(args.projectPath, { mustExist: true });
        argList = ` -ArgumentList @('${p.replace(/'/g, "''")}')`;
      }
      await runPowerShell(
        `Start-Process -FilePath '${CONFIG.premiere.exe.replace(/'/g, "''")}'${argList}`,
        { timeoutMs: 15000 },
      );
      return textResult("Premiere is restarting. Reopen the bridge panel once it is ready.");
    },
  },
];
