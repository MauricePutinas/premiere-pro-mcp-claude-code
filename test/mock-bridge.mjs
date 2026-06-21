/**
 * Mock CEP bridge: a fake "Premiere panel" HTTP server implementing the same
 * /ping and /run contract as bridge-extension/.../client/main.js, with canned
 * ExtendScript results. Lets us test the MCP server end-to-end without Premiere.
 *
 * Run standalone:  node test/mock-bridge.mjs [port]
 * Or import:       import { startMockBridge } from "./mock-bridge.mjs"
 */
import http from "node:http";

const CANNED = {
  getAppInfo: () => ({
    version: "25.5.0 (mock)",
    build: "mock-build",
    numProjects: 1,
    hasProject: true,
    hasActiveSequence: true,
    appPrefPath: "C:/mock/prefs",
    systemPrefPath: "C:/mock/system",
  }),
  getCapabilities: () => ({
    hostVersion: "1.0.0",
    appVersion: "25.5.0 (mock)",
    appBuild: "mock-build",
    functions: ["getAppInfo", "getProjectInfo", "listSequences", "exportSequenceDirect"],
    hasProject: true,
    hasActiveSequence: true,
  }),
  getProjectInfo: () => ({
    name: "Mock.prproj",
    path: "C:/mock/Mock.prproj",
    documentID: "mock-doc-id",
    numSequences: 2,
    rootItemCount: 5,
    activeSequence: { name: "Seq 01", sequenceID: "seq-1" },
  }),
  listSequences: () => ({
    count: 2,
    activeSequenceID: "seq-1",
    sequences: [
      { index: 0, name: "Seq 01", sequenceID: "seq-1", videoTracks: 3, audioTracks: 4, frameWidth: 1920, frameHeight: 1080 },
      { index: 1, name: "Seq 02", sequenceID: "seq-2", videoTracks: 1, audioTracks: 2, frameWidth: 3840, frameHeight: 2160 },
    ],
  }),
  exportSequenceDirect: (args) => ({
    exported: true,
    outputPath: args.outputPath,
    fileExists: true,
    fileSizeBytes: 1234567,
    sequence: "Seq 01",
    range: args.range || "entire",
  }),
};

export function startMockBridge(port = 3999) {
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    if (req.method === "GET" && url === "/ping") {
      const info = CANNED.getAppInfo();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ ok: true, app: "PPRO", version: info.version, build: info.build, hasProject: info.hasProject, panel: "mock", hostReady: true }),
      );
      return;
    }
    if (req.method === "POST" && url === "/run") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        let parsed;
        try {
          parsed = JSON.parse(body || "{}");
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "bad json" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        if (parsed.script !== undefined) {
          res.end(JSON.stringify({ ok: true, result: { echoedRaw: parsed.script } }));
          return;
        }
        const fn = CANNED[parsed.fn];
        if (!fn) {
          res.end(JSON.stringify({ ok: false, error: "Unknown host function: " + parsed.fn }));
          return;
        }
        res.end(JSON.stringify({ ok: true, result: fn(parsed.args || {}) }));
      });
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "not found" }));
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

// standalone
if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}`) {
  const port = Number(process.argv[2]) || 3999;
  startMockBridge(port).then(() => console.log(`Mock bridge listening on 127.0.0.1:${port}`));
}
