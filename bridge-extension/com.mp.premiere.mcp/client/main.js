/**
 * Premiere MCP Bridge - panel logic (runs in the CEP CEFHtmlEngine, Node enabled).
 *
 * Starts a localhost HTTP server that the external Node MCP server talks to. Each
 * request is translated into a CSInterface.evalScript() call against the host JSX
 * ($._PPRO_MCP). Every call has a hard timeout so a modal Premiere dialog can
 * freeze ExtendScript without freezing this server.
 *
 * Endpoints:
 *   GET  /ping  -> { ok, app, version, build, hasProject, projectName, panel, hostReady }
 *   POST /run   -> body { fn, args, timeoutMs } | { script, timeoutMs }
 *                  -> { ok:true, result } | { ok:false, error }  (envelope from the host)
 */
(function () {
  "use strict";

  // --- Node require (robust across CEP context modes) ---
  var nodeRequire =
    typeof require !== "undefined"
      ? require
      : window.cep_node && window.cep_node.require;
  var http = nodeRequire("http");
  var fs = nodeRequire("fs");
  var path = nodeRequire("path");

  var cs = new CSInterface();
  var DEFAULT_PORT = 3030;
  var server = null;
  var currentPort = null;

  // --- tiny DOM logger ---
  var logEl, statusEl, portInput, dot;
  function ts() {
    var d = new Date();
    return (
      ("0" + d.getHours()).slice(-2) +
      ":" +
      ("0" + d.getMinutes()).slice(-2) +
      ":" +
      ("0" + d.getSeconds()).slice(-2)
    );
  }
  function logLine(msg, cls) {
    if (!logEl) return;
    var line = document.createElement("div");
    line.className = "log-line" + (cls ? " " + cls : "");
    line.textContent = "[" + ts() + "] " + msg;
    logEl.insertBefore(line, logEl.firstChild);
    while (logEl.childNodes.length > 200) logEl.removeChild(logEl.lastChild);
  }
  function setStatus(text, up) {
    if (statusEl) statusEl.textContent = text;
    if (dot) dot.className = "dot " + (up ? "up" : "down");
  }

  // --- evalScript wrapped in a Promise with a hard timeout ---
  function evalScriptAsync(script, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        resolve({
          timedOut: true,
          raw: null,
        });
      }, timeoutMs || 20000);
      try {
        cs.evalScript(script, function (result) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ timedOut: false, raw: result });
        });
      } catch (e) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ timedOut: false, raw: null, throwError: String(e) });
      }
    });
  }

  function envelope(ok, extra) {
    var base = { ok: ok };
    if (extra) for (var k in extra) if (extra.hasOwnProperty(k)) base[k] = extra[k];
    return JSON.stringify(base);
  }

  // Build the ExtendScript source for a host call. args is embedded as a native
  // ES3 object literal (JSON is a subset of ES3 object-literal syntax), so the
  // host never needs JSON.parse.
  function buildScript(body) {
    if (typeof body.script === "string") {
      return "$._PPRO_MCP.runRaw(" + JSON.stringify(body.script) + ")";
    }
    var fn = JSON.stringify(String(body.fn || ""));
    var args = JSON.stringify(body.args || {});
    return "$._PPRO_MCP && $._PPRO_MCP.dispatch ? $._PPRO_MCP.dispatch(" + fn + ", " + args + ') : "NO_HOST"';
  }

  function handleRun(body, res) {
    var timeoutMs = body.timeoutMs && body.timeoutMs > 0 ? body.timeoutMs : 20000;
    var script = buildScript(body);
    var label = body.script ? "runRaw" : body.fn;
    logLine("run " + label + " (timeout " + timeoutMs + "ms)");
    evalScriptAsync(script, timeoutMs).then(function (r) {
      res.writeHead(200, { "Content-Type": "application/json" });
      if (r.timedOut) {
        logLine("TIMEOUT " + label, "err");
        res.end(
          envelope(false, {
            error:
              "ExtendScript call '" +
              label +
              "' timed out after " +
              timeoutMs +
              "ms. Premiere may be showing a modal dialog or is busy.",
          })
        );
        return;
      }
      if (r.throwError) {
        res.end(envelope(false, { error: "evalScript threw: " + r.throwError }));
        return;
      }
      var raw = r.raw;
      if (raw === "EvalScript error.") {
        logLine("EvalScript error " + label, "err");
        res.end(
          envelope(false, {
            error:
              "EvalScript error - the host script failed to run (JSX syntax error, host not loaded, or modal dialog active).",
          })
        );
        return;
      }
      if (raw === "NO_HOST") {
        res.end(
          envelope(false, {
            error: "Host script $._PPRO_MCP not loaded. Re-open the panel or restart Premiere.",
          })
        );
        return;
      }
      // raw is already a host envelope {ok, result|error} -> forward verbatim
      logLine("ok " + label, "ok");
      res.end(raw);
    });
  }

  function handlePing(res) {
    evalScriptAsync('$._PPRO_MCP && $._PPRO_MCP.dispatch ? $._PPRO_MCP.dispatch("getAppInfo", {}) : "NO_HOST"', 4000).then(function (r) {
      var ping = {
        ok: true,
        app: "PPRO",
        version: "unknown",
        hasProject: false,
        panel: "1.0.0",
        hostReady: false,
      };
      if (!r.timedOut && r.raw && r.raw !== "NO_HOST" && r.raw !== "EvalScript error.") {
        try {
          var env = JSON.parse(r.raw);
          if (env.ok && env.result) {
            ping.hostReady = true;
            ping.version = env.result.version || "unknown";
            ping.build = env.result.build;
            ping.hasProject = !!env.result.hasProject;
          }
        } catch (e) {}
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(ping));
    });
  }

  function requestHandler(req, res) {
    var url = req.url.split("?")[0];
    if (req.method === "GET" && url === "/ping") {
      handlePing(res);
      return;
    }
    if (req.method === "POST" && url === "/run") {
      var chunks = "";
      req.on("data", function (d) {
        chunks += d;
        if (chunks.length > 8 * 1024 * 1024) req.destroy(); // 8MB guard
      });
      req.on("end", function () {
        var body;
        try {
          body = JSON.parse(chunks || "{}");
        } catch (e) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(envelope(false, { error: "Invalid JSON body" }));
          return;
        }
        handleRun(body, res);
      });
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(envelope(false, { error: "Not found: " + req.method + " " + url }));
  }

  function writePortFile(port) {
    try {
      var dir = cs.getSystemPath(SystemPath.USER_DATA);
      var file = path.join(dir, "com.mp.premiere.mcp.port.json");
      fs.writeFileSync(file, JSON.stringify({ port: port, pid: process.pid, updated: Date.now() }));
    } catch (e) {
      logLine("could not write port file: " + e, "warn");
    }
  }

  function startServer(port) {
    if (server) {
      logLine("server already running on " + currentPort, "warn");
      return;
    }
    port = port || DEFAULT_PORT;
    server = http.createServer(requestHandler);
    server.on("error", function (e) {
      if (e.code === "EADDRINUSE") {
        setStatus("Port " + port + " in use", false);
        logLine("Port " + port + " is already in use. Stop the other server or pick another port.", "err");
      } else {
        setStatus("Server error", false);
        logLine("server error: " + e.message, "err");
      }
      server = null;
    });
    server.listen(port, "127.0.0.1", function () {
      currentPort = port;
      writePortFile(port);
      setStatus("Listening on 127.0.0.1:" + port, true);
      logLine("Bridge server started on 127.0.0.1:" + port, "ok");
    });
  }

  function stopServer() {
    if (!server) return;
    try { server.close(); } catch (e) {}
    server = null;
    currentPort = null;
    setStatus("Stopped", false);
    logLine("Bridge server stopped", "warn");
  }

  // --- boot ---
  document.addEventListener("DOMContentLoaded", function () {
    logEl = document.getElementById("log");
    statusEl = document.getElementById("status");
    portInput = document.getElementById("port");
    dot = document.getElementById("dot");
    portInput.value = DEFAULT_PORT;

    document.getElementById("startBtn").addEventListener("click", function () {
      startServer(parseInt(portInput.value, 10) || DEFAULT_PORT);
    });
    document.getElementById("stopBtn").addEventListener("click", stopServer);
    document.getElementById("testBtn").addEventListener("click", function () {
      evalScriptAsync('$._PPRO_MCP.dispatch("getAppInfo", {})', 4000).then(function (r) {
        logLine("self-test: " + (r.raw || (r.timedOut ? "timeout" : "no result")));
      });
    });

    setStatus("Starting...", false);
    var appName = "";
    try { appName = cs.getApplicationID(); } catch (e) {}
    logLine("Panel loaded in host: " + (appName || "unknown") + ", node " + (process.versions ? process.versions.node : "?"));
    startServer(DEFAULT_PORT);
  });
})();
