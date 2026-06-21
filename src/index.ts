#!/usr/bin/env node
/**
 * Premiere Pro MCP server (stdio transport).
 *
 * Exposes ~40 tools that let an MCP client (Claude Code Desktop) operate Adobe
 * Premiere Pro 2025 through a hybrid of:
 *   - ExtendScript via an in-app CEP bridge panel (projects, media, sequences, export)
 *   - file/registry access (recent projects, logs, prefs, .prproj inspection, backups)
 *   - process control (launch/quit/restart)
 *   - UI automation fallback (screenshot, focus, keystrokes)
 *
 * stdout is reserved for the MCP protocol; all logging goes to stderr + a file.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CONFIG } from "./config.js";
import { log } from "./logger.js";
import { registerTools } from "./tools/_kit.js";
import { allTools } from "./tools/index.js";

async function main(): Promise<void> {
  const server = new McpServer(
    { name: CONFIG.serverName, version: CONFIG.serverVersion },
    {
      instructions:
        "Tools to operate Adobe Premiere Pro 2025. Call premiere_status first to confirm Premiere " +
        "is running and the bridge panel (Window > Extensions > Premiere MCP Bridge) is connected. " +
        "Read-only tools are always safe; destructive ones require confirm:true and many support " +
        "dryRun:true. File/registry tools work even when Premiere is closed.",
    },
  );

  registerTools(server, allTools);
  log.info("server.starting", {
    name: CONFIG.serverName,
    version: CONFIG.serverVersion,
    tools: allTools.length,
    bridge: `${CONFIG.bridge.host}:${CONFIG.bridge.port}`,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  log.info("server.connected", { tools: allTools.length });
}

main().catch((err) => {
  log.error("server.fatal", { error: err instanceof Error ? err.stack : String(err) });
  process.exit(1);
});
