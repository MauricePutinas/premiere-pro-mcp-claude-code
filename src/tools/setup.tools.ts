/** One-click setup: install the bundled CEP bridge panel into Premiere from within Claude. */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runPowerShell } from "../exec.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

const psQuote = (s: string) => s.replace(/'/g, "''");
const regPath = CONFIG.extension.debugRegistryKey.replace(/^HKCU\\/, "HKCU:\\");

export const setupTools: ToolDef[] = [
  {
    name: "premiere_bridge_panel_status",
    title: "Bridge panel install status",
    description:
      "Check whether the in-Premiere bridge panel is installed and whether unsigned CEP extensions are enabled. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => {
      const installed = fs.existsSync(path.join(CONFIG.extension.installDir, "CSXS", "manifest.xml"));
      const ps = `$v = (Get-ItemProperty -Path '${regPath}' -Name PlayerDebugMode -ErrorAction SilentlyContinue).PlayerDebugMode; if ($null -eq $v) { 'unset' } else { $v }`;
      const reg = await runPowerShell(ps, { timeoutMs: 8000 });
      return jsonResult({
        panelInstalled: installed,
        installDir: CONFIG.extension.installDir,
        playerDebugMode: reg.stdout || "unset",
        bundledPanelDir: CONFIG.extension.bundledPanelDir,
        bundledPanelFound: fs.existsSync(path.join(CONFIG.extension.bundledPanelDir, "CSXS", "manifest.xml")),
      });
    },
  },

  {
    name: "premiere_install_bridge_panel",
    title: "Install bridge panel into Premiere",
    description:
      "Install the CEP bridge panel into Premiere for the current user (no admin): enables unsigned CEP extensions (PlayerDebugMode) and copies the bundled panel to the Adobe CEP extensions folder. After this, RESTART Premiere and open Window > Extensions > Premiere MCP Bridge.",
    inputSchema: {},
    annotations: { openWorldHint: true },
    handler: async () => {
      const src = CONFIG.extension.bundledPanelDir;
      if (!fs.existsSync(path.join(src, "CSXS", "manifest.xml"))) {
        return textResult(
          `Bundled panel not found at ${src}. (Are you running from the .mcpb bundle or the repo? The bridge-extension folder must sit next to the server.)`,
        );
      }
      const destRoot = path.dirname(CONFIG.extension.installDir);
      const dest = CONFIG.extension.installDir;
      const ps = `$ErrorActionPreference='Stop'
if (-not (Test-Path '${psQuote(regPath)}')) { New-Item -Path '${psQuote(regPath)}' -Force | Out-Null }
New-ItemProperty -Path '${psQuote(regPath)}' -Name 'PlayerDebugMode' -Value '1' -PropertyType String -Force | Out-Null
New-Item -ItemType Directory -Force -Path '${psQuote(destRoot)}' | Out-Null
if (Test-Path '${psQuote(dest)}') { Remove-Item -Path '${psQuote(dest)}' -Recurse -Force }
Copy-Item -Path '${psQuote(src)}' -Destination '${psQuote(dest)}' -Recurse -Force
'installed'`;
      const res = await runPowerShell(ps, { timeoutMs: 20000 });
      if (!/installed/.test(res.stdout)) {
        return textResult(`Install failed: ${res.stderr || res.stdout}`);
      }
      return jsonResult(
        { installed: true, dest, playerDebugMode: "1" },
        "Bridge panel installed. Next: RESTART Adobe Premiere Pro, then open Window > Extensions > Premiere MCP Bridge. Verify with premiere_status.",
      );
    },
  },
];
