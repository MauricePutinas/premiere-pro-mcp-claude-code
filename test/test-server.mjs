/**
 * Integration test: spawn the built MCP server over stdio, point it at the mock
 * bridge, list tools and call several read-only tools. Exits non-zero on failure.
 *
 * Run:  npm run build && npm run test:server
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startMockBridge } from "./mock-bridge.mjs";
import path from "node:path";
import url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, "..", "dist", "index.js");
const MOCK_PORT = 3999;

let pass = 0;
let fail = 0;
function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? "  -> " + detail : ""}`);
  }
}

function textOf(result) {
  return (result.content || [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
}

async function main() {
  console.log("Starting mock bridge on", MOCK_PORT);
  const mock = await startMockBridge(MOCK_PORT);

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: { ...process.env, PREMIERE_MCP_BRIDGE_PORT: String(MOCK_PORT), PREMIERE_MCP_ALLOWED_ROOTS: path.join(__dirname, "..") },
  });
  const client = new Client({ name: "premiere-mcp-test", version: "1.0.0" });
  await client.connect(transport);

  // 1) tools/list
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  console.log(`\nDiscovered ${tools.length} tools:`);
  console.log("  " + names.join(", ") + "\n");
  check("tools/list returns >= 30 tools", tools.length >= 30, `got ${tools.length}`);
  for (const n of [
    "premiere_status",
    "premiere_get_app_info",
    "premiere_export_sequence",
    "premiere_list_export_presets",
    "premiere_bridge_selftest",
    "premiere_run_extendscript",
  ]) {
    check(`catalog includes ${n}`, names.includes(n));
  }
  check(
    "every tool has a description",
    tools.every((t) => typeof t.description === "string" && t.description.length > 10),
  );

  // 2) bridge-backed read tool
  const appInfo = await client.callTool({ name: "premiere_get_app_info", arguments: {} });
  const appText = textOf(appInfo);
  check("premiere_get_app_info reaches mock bridge", appText.includes("25.5.0 (mock)"), appText.slice(0, 120));

  // 3) self-test through the whole chain
  const selftest = await client.callTool({ name: "premiere_bridge_selftest", arguments: {} });
  check("premiere_bridge_selftest passes", textOf(selftest).includes('"passed": true'));

  // 4) consolidated report
  const report = await client.callTool({ name: "premiere_generate_report", arguments: {} });
  check("premiere_generate_report includes sequences", textOf(report).includes("Seq 01"));

  // 5) filesystem tool (real install, no bridge needed)
  const presets = await client.callTool({ name: "premiere_list_export_presets", arguments: { query: "H264", limit: 10 } });
  const presetText = textOf(presets);
  check("premiere_list_export_presets finds .epr presets", /\.epr|preset/i.test(presetText) && !/^ERROR/.test(presetText), presetText.slice(0, 120));

  // 6) dry-run safety on the escape hatch
  const dry = await client.callTool({ name: "premiere_run_extendscript", arguments: { code: "app.version" } });
  check("premiere_run_extendscript defaults to DRY RUN", textOf(dry).includes("DRY RUN"));

  // 7) destructive op is blocked without confirm
  const blocked = await client.callTool({ name: "premiere_quit", arguments: {} });
  check("premiere_quit blocked without confirm", blocked.isError === true && /confirm/i.test(textOf(blocked)));

  // 8) export overwrite-guard path reaches the mock (uses a temp output)
  const out = path.join(__dirname, "..", "dist", "mock-export-output.mov");
  const exp = await client.callTool({
    name: "premiere_export_sequence",
    arguments: { outputPath: out, presetPath: serverPath, range: "entire" },
  });
  // presetPath isn't an .epr -> tool should reject cleanly (not crash)
  check("premiere_export_sequence validates preset extension", /\.epr/i.test(textOf(exp)));

  await client.close();
  mock.close();

  console.log(`\n==== ${pass} passed, ${fail} failed ====`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Test harness error:", e);
  process.exit(1);
});
