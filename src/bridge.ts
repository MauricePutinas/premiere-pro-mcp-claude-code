/**
 * HTTP client for the in-Premiere CEP bridge panel.
 *
 * The panel ("Premiere MCP Bridge", Window > Extensions) runs a tiny zero-dependency
 * Node HTTP server. We POST a host-function name + JSON args; the panel runs the
 * matching ExtendScript via CSInterface.evalScript and returns the JSON result.
 *
 * Endpoints implemented by the panel (see bridge-extension/.../client/main.js):
 *   GET  /ping        -> { ok, app, version, build, hasProject, projectName, panel }
 *   POST /run         -> body { fn, args, timeoutMs } | { script, timeoutMs }
 *                        -> { ok:true, result } | { ok:false, error }
 */
import { CONFIG } from "./config.js";
import { log } from "./logger.js";

export class BridgeError extends Error {
  readonly hint: string;
  constructor(message: string, hint?: string) {
    super(message);
    this.name = "BridgeError";
    this.hint =
      hint ??
      "Make sure Premiere Pro is running AND the bridge panel is open " +
        "(menu: Window > Extensions > Premiere MCP Bridge). " +
        "If it is not listed, run scripts/install.ps1 and restart Premiere.";
  }
  override toString() {
    return `${this.message}\n${this.hint}`;
  }
}

export interface PingResult {
  ok: boolean;
  app: string;
  version: string;
  build?: string;
  hasProject: boolean;
  projectName?: string;
  projectPath?: string;
  panel: string;
}

function baseUrl(): string {
  return `http://${CONFIG.bridge.host}:${CONFIG.bridge.port}`;
}

async function httpJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) {
      throw new BridgeError(`Bridge HTTP ${res.status}: ${text.slice(0, 500)}`);
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new BridgeError(`Bridge returned non-JSON response: ${text.slice(0, 500)}`);
    }
  } catch (err) {
    if (err instanceof BridgeError) throw err;
    const e = err as Error;
    if (e.name === "AbortError") {
      throw new BridgeError(
        `Bridge call timed out after ${timeoutMs} ms. ` +
          `Premiere may be busy or blocked by a modal dialog.`,
      );
    }
    throw new BridgeError(`Cannot reach the Premiere bridge at ${baseUrl()}: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
}

/** Lightweight reachability + identity probe. Throws BridgeError if unreachable. */
export async function ping(): Promise<PingResult> {
  const data = (await httpJson(`${baseUrl()}/ping`, { method: "GET" }, CONFIG.bridge.pingTimeoutMs)) as PingResult;
  return data;
}

/** True/false without throwing — used by status tools. */
export async function isBridgeUp(): Promise<boolean> {
  try {
    const r = await ping();
    return !!r.ok;
  } catch {
    return false;
  }
}

interface RunOptions {
  timeoutMs?: number;
}

interface RunEnvelope {
  ok: boolean;
  result?: unknown;
  error?: string;
  stack?: string;
}

/**
 * Call a named host function (preferred). `args` is sent as JSON; the panel
 * handles URI-encoding before handing it to ExtendScript, so no escaping here.
 */
export async function runHost<T = unknown>(
  fn: string,
  args: Record<string, unknown> = {},
  opts: RunOptions = {},
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? CONFIG.bridge.defaultTimeoutMs;
  log.debug("bridge.runHost", { fn, args, timeoutMs });
  const env = (await httpJson(
    `${baseUrl()}/run`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fn, args, timeoutMs }),
    },
    timeoutMs + 1500,
  )) as RunEnvelope;
  if (!env.ok) {
    throw new BridgeError(
      `Premiere host error in "${fn}": ${env.error ?? "unknown error"}`,
      env.stack ? `ExtendScript stack:\n${env.stack}` : undefined,
    );
  }
  return env.result as T;
}

/** Run a raw ExtendScript snippet (advanced/escape hatch). */
export async function runRaw<T = unknown>(script: string, opts: RunOptions = {}): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? CONFIG.bridge.defaultTimeoutMs;
  const env = (await httpJson(
    `${baseUrl()}/run`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ script, timeoutMs }),
    },
    timeoutMs + 1500,
  )) as RunEnvelope;
  if (!env.ok) {
    throw new BridgeError(`Raw ExtendScript error: ${env.error ?? "unknown error"}`, env.stack);
  }
  return env.result as T;
}
