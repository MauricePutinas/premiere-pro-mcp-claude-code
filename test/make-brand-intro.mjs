/** Drive the full intro director by STYLE preset. Usage: node test/make-brand-intro.mjs [style] [aspect] */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, "..", "dist", "index.js");
const style = process.argv[2] || "neural";
const aspect = process.argv[3] || "16:9";
const textOf = (r) => (r.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverPath],
  env: { ...process.env, PREMIERE_MCP_BRIDGE_PORT: "3030" },
});
const client = new Client({ name: "make-brand-intro", version: "1.0.0" });
await client.connect(transport);

const res = await client.callTool(
  {
    name: "premiere_create_brand_intro",
    arguments: {
      title: "M.P",
      subtitle: "KI · AUTOMATISIERUNG · VIDEO",
      durationSeconds: 6,
      style,
      aspect,
      withSfx: true,
      // outputPath omitted -> renders to the default output folder (see config).
      confirm: true,
    },
  },
  undefined,
  { timeout: 900000 },
);
console.log(textOf(res));
await client.close();
