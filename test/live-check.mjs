/**
 * LIVE check against a REAL running Premiere + bridge panel on port 3030.
 * Unlike test-server.mjs (mock), this proves the full MCP -> panel -> ExtendScript
 * chain end to end. Requires Premiere open with the bridge panel running.
 *
 * Run:  node test/live-check.mjs
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, "..", "dist", "index.js");

const textOf = (r) => (r.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");

async function main() {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: { ...process.env, PREMIERE_MCP_BRIDGE_PORT: "3030" },
  });
  const client = new Client({ name: "premiere-live-check", version: "1.0.0" });
  await client.connect(transport);

  for (const [name, args] of [
    ["premiere_status", {}],
    ["premiere_get_app_info", {}],
    ["premiere_get_project_info", {}],
    ["premiere_list_sequences", {}],
    ["premiere_bridge_selftest", {}],
  ]) {
    const res = await client.callTool({ name, arguments: args });
    console.log(`\n===== ${name} =====`);
    console.log(textOf(res).slice(0, 900));
  }

  await client.close();
}
main().catch((e) => {
  console.error("live-check error:", e);
  process.exit(1);
});
