/** Tier 4 - UI-automation fallback (screenshot, focus, keystrokes, window list). */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runPowerShell, runPowerShellJson } from "../exec.js";
import { type ToolDef, imageResult, jsonResult, textResult } from "./_kit.js";

const PS_USER32 = `Add-Type @"
using System;
using System.Runtime.InteropServices;
public class U32 {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  public struct RECT { public int Left, Top, Right, Bottom; }
}
"@`;

function premiereHandleSnippet(): string {
  return `$proc = Get-Process -Name "${CONFIG.premiere.processName}" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1`;
}

export const uiTools: ToolDef[] = [
  {
    name: "premiere_screenshot",
    title: "Screenshot Premiere",
    description:
      "Capture a PNG screenshot of Premiere's main window (or the full screen) so you can SEE the current UI state - useful when a tool reports an unexpected result or a dialog may be open. Returns the image inline plus the saved file path.",
    inputSchema: {
      fullScreen: z.boolean().optional().describe("Capture the entire screen instead of just Premiere's window."),
      embed: z.boolean().optional().describe("Return the image inline so you can see it (default true)."),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: async (args) => {
      fs.mkdirSync(CONFIG.logDir, { recursive: true });
      const outPath = path.join(CONFIG.logDir, `screenshot-${Date.now()}.png`);
      const full = args.fullScreen === true;
      const ps = `${PS_USER32}
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
${premiereHandleSnippet()}
$bounds = $null
if (-not ${full ? "$true" : "$false"} -and $proc) {
  $r = New-Object U32+RECT
  [void][U32]::GetWindowRect($proc.MainWindowHandle, [ref]$r)
  if (($r.Right - $r.Left) -gt 0) { $bounds = New-Object System.Drawing.Rectangle $r.Left, $r.Top, ($r.Right - $r.Left), ($r.Bottom - $r.Top) }
}
if ($null -eq $bounds) { $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen }
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bounds.Size)
$bmp.Save('${outPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
'saved'`;
      const res = await runPowerShell(ps, { timeoutMs: 20000 });
      if (!fs.existsSync(outPath)) {
        return textResult(`Screenshot failed: ${res.stderr || res.stdout}`);
      }
      const embed = args.embed !== false;
      if (!embed) return textResult(`Screenshot saved: ${outPath}`);
      const b64 = fs.readFileSync(outPath).toString("base64");
      return imageResult(b64, "image/png", `Premiere screenshot (${full ? "full screen" : "main window"}) saved to ${outPath}`);
    },
  },

  {
    name: "premiere_focus_window",
    title: "Focus Premiere",
    description: "Bring Premiere's main window to the foreground.",
    inputSchema: {},
    annotations: { openWorldHint: true },
    handler: async () => {
      const ps = `${PS_USER32}
${premiereHandleSnippet()}
if ($proc) { [void][U32]::ShowWindow($proc.MainWindowHandle, 9); [void][U32]::SetForegroundWindow($proc.MainWindowHandle); 'focused' } else { 'not-running' }`;
      const res = await runPowerShell(ps, { timeoutMs: 8000 });
      return textResult(res.stdout === "focused" ? "Premiere brought to foreground." : "Premiere window not found.");
    },
  },

  {
    name: "premiere_ui_describe",
    title: "Describe Premiere windows",
    description:
      "List Premiere's top-level window titles and whether Premiere is the foreground app. A lightweight way to detect dialogs. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => {
      const ps = `${PS_USER32}
$fg = [U32]::GetForegroundWindow()
$wins = Get-Process -Name "${CONFIG.premiere.processName}" -ErrorAction SilentlyContinue | ForEach-Object {
  [pscustomobject]@{ pid = $_.Id; title = $_.MainWindowTitle; handle = [int64]$_.MainWindowHandle; isForeground = ([int64]$_.MainWindowHandle -eq [int64]$fg) }
}
if ($wins) { $wins | ConvertTo-Json -Compress } else { '[]' }`;
      const data = await runPowerShellJson(ps, { timeoutMs: 8000 });
      return jsonResult(data ?? [], "Premiere top-level windows.");
    },
  },

  {
    name: "premiere_send_shortcut",
    title: "Send keystrokes/shortcut",
    description:
      "ADVANCED FALLBACK: focus Premiere and send keystrokes (Windows SendKeys syntax, e.g. '^s' for Ctrl+S, '%{F4}' for Alt+F4). Use only when no dedicated tool exists. Premiere must be running.",
    inputSchema: {
      keys: z.string().describe("SendKeys string, e.g. '^s' (Ctrl+S), '^+e' (Ctrl+Shift+E), '{ESC}'."),
    },
    annotations: { openWorldHint: true },
    handler: async (args) => {
      const keys = String(args.keys).replace(/'/g, "''");
      const ps = `${PS_USER32}
Add-Type -AssemblyName System.Windows.Forms
${premiereHandleSnippet()}
if (-not $proc) { 'not-running' } else {
  [void][U32]::ShowWindow($proc.MainWindowHandle, 9)
  [void][U32]::SetForegroundWindow($proc.MainWindowHandle)
  Start-Sleep -Milliseconds 250
  [System.Windows.Forms.SendKeys]::SendWait('${keys}')
  'sent'
}`;
      const res = await runPowerShell(ps, { timeoutMs: 8000 });
      return textResult(
        res.stdout === "sent"
          ? `Sent keystrokes "${args.keys}" to Premiere.`
          : "Premiere is not running - cannot send keystrokes.",
      );
    },
  },
];
