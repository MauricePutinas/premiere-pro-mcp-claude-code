/** Verify the BUNDLED server (inside build/mcpb) boots and lists tools using its own node_modules. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const bundled = path.join(__dirname, "..", "build", "mcpb", "server", "index.js");

const transport = new StdioClientTransport({ command: process.execPath, args: [bundled], env: { ...process.env } });
const client = new Client({ name: "verify-bundle", version: "1.0.0" });
await client.connect(transport);
const { tools } = await client.listTools();
console.log(`BUNDLE OK: booted from ${bundled}`);
console.log(`tools: ${tools.length}`);
console.log(`has create_intro: ${tools.some((t) => t.name === "premiere_create_intro")}`);
console.log(`has install_bridge_panel: ${tools.some((t) => t.name === "premiere_install_bridge_panel")}`);
await client.close();
