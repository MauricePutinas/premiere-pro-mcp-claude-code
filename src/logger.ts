/**
 * Logging for the MCP server.
 *
 * CRITICAL: a stdio MCP server uses **stdout** for the JSON-RPC protocol.
 * Nothing here may ever write to stdout — only stderr and a rotating log file.
 */
import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "./config.js";

type Level = "debug" | "info" | "warn" | "error";

let logFile: string | null = null;

function ensureLogFile(): string | null {
  if (logFile) return logFile;
  try {
    fs.mkdirSync(CONFIG.logDir, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    logFile = path.join(CONFIG.logDir, `premiere-mcp-${day}.log`);
    return logFile;
  } catch {
    return null; // logging must never crash the server
  }
}

/** Mask obvious secrets so tokens never land in the audit log. */
function redact(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(
      /(token|password|secret|apikey|api_key|authorization)("?\s*[:=]\s*"?)([^"\s,}]+)/gi,
      "$1$2***",
    );
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = Array.isArray(value) ? ([] as never) : {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /token|password|secret|apikey|api_key|auth/i.test(k) ? "***" : redact(v);
    }
    return out;
  }
  return value;
}

function write(level: Level, msg: string, meta?: unknown): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg,
    ...(meta !== undefined ? { meta: redact(meta) } : {}),
  });
  // stderr is safe for stdio transport and shows up in Claude's MCP logs.
  process.stderr.write(line + "\n");
  const file = ensureLogFile();
  if (file) {
    try {
      fs.appendFileSync(file, line + "\n");
    } catch {
      /* ignore */
    }
  }
}

export const log = {
  debug: (msg: string, meta?: unknown) => write("debug", msg, meta),
  info: (msg: string, meta?: unknown) => write("info", msg, meta),
  warn: (msg: string, meta?: unknown) => write("warn", msg, meta),
  error: (msg: string, meta?: unknown) => write("error", msg, meta),
  /** Structured audit record for every tool invocation. */
  audit: (tool: string, args: unknown, outcome: "ok" | "error" | "blocked", detail?: unknown) =>
    write("info", `audit:${tool}:${outcome}`, { tool, args: redact(args), outcome, detail }),
};
