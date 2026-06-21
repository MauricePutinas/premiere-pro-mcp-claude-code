# Installation & Integration Guide

Step-by-step setup for the Premiere Pro MCP server on Windows. Tested on Premiere Pro 2025 (v25.5.0), CEP 12, Node v25.

---

## Option A — One-click Claude Desktop extension (.mcpb) — recommended

1. Build the bundle (once): `npm install` then `npm run build:mcpb` → produces `build\premiere-mcp.mcpb`.
2. In **Claude Desktop**: *Einstellungen → Erweiterungen → "Erweiterung installieren"* and pick `build\premiere-mcp.mcpb`.
3. In the extension's settings, optionally set the **Bridge-Port** (default 3030) and **erlaubte Schreib-/Export-Ordner**.
4. Install the in-Premiere panel **from Claude**: ask Claude to run `premiere_install_bridge_panel` (sets the registry flag + copies the panel — no admin).
5. **Restart Premiere**, open **Fenster → Erweiterungen → Premiere MCP Bridge**.
6. Verify: ask Claude to run `premiere_status` (should say "running and bridge connected").

The `.mcpb` bundles the server, its dependencies **and** the Premiere panel — nothing else to install manually. The rest of this guide (Option B) is the manual/dev path.

---

---

## Prerequisites

- **Adobe Premiere Pro 2025** installed.
- **Node.js 18+** (`node --version`).
- This repository, cloned locally.

---

## Step 1 — Build the MCP server

```powershell
cd Premiere-MCP
npm install
npm run build      # compiles src -> dist
```

Smoke-test it without Premiere (uses the bundled mock bridge):

```powershell
npm run test:server   # expect "15 passed, 0 failed"
```

---

## Step 2 — Install the in-Premiere bridge panel

This copies the panel to `%APPDATA%\Adobe\CEP\extensions\com.mp.premiere.mcp` and sets the registry flag that allows unsigned CEP extensions (`HKCU\Software\Adobe\CSXS.12\PlayerDebugMode = "1"`).

```powershell
npm run install-extension
# verbose CEP logging:  powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -VerboseLog
```

No admin rights needed — everything is per-user.

---

## Step 3 — Open the panel in Premiere

1. **Fully quit** Premiere if it is running (CEP only reads new extensions at launch).
2. Start **Adobe Premiere Pro 2025**.
3. Open a project (or create one) — most DOM tools need a project open.
4. Menu: **Window → Extensions → Premiere MCP Bridge**.
5. The panel shows a green dot and `Listening on 127.0.0.1:3030`.

> Premiere remembers open panels per workspace, so you usually only do this once.

Quick check from a terminal (no MCP needed):

```powershell
Invoke-RestMethod http://127.0.0.1:3030/ping
# -> ok=True, app=PPRO, version=25.x, hostReady=True
```

---

## Step 4 — Connect Claude

### Claude Desktop (app)

Edit `%APPDATA%\Claude\claude_desktop_config.json` and merge:

```json
{
  "mcpServers": {
    "premiere": {
      "command": "node",
      "args": ["C:\\path\\to\\Premiere-MCP\\dist\\index.js"],
      "env": { "PREMIERE_MCP_BRIDGE_PORT": "3030" }
    }
  }
}
```

Restart Claude Desktop. The `premiere` server should appear in the MCP/tools list.

### Claude Code (CLI)

```powershell
claude mcp add premiere -- node "C:\path\to\Premiere-MCP\dist\index.js"
```

Or drop a `.mcp.json` in your project with the same `mcpServers` block.

---

## Step 5 — Verify the tools work

Ask Claude (or use MCP Inspector — `npm run inspector`):

1. `premiere_status` → Premiere running + bridge connected.
2. `premiere_bridge_selftest` → `passed: true`.
3. `premiere_get_app_info` → real version/build.
4. `premiere_list_export_presets` with query `H264` → real `.epr` paths.
5. `premiere_generate_report` → full state overview.

If `premiere_status` reports the bridge isn't connected, the panel is closed — reopen it (Step 3).

---

## Updating

After editing server code: `npm run build` (Claude reloads on restart).
After editing the panel: `npm run install-extension`, then reopen the panel (or restart Premiere if you changed `manifest.xml`).

## Uninstall

```powershell
npm run uninstall-extension
# also remove the debug flag:
powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1 -DisableDebugMode
```

Then remove the `premiere` entry from your Claude config.
