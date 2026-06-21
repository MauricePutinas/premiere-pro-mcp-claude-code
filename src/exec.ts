/**
 * Robust PowerShell execution helper used by the lifecycle, file/registry and
 * UI-automation tiers. Scripts are passed via -EncodedCommand (base64 UTF-16LE)
 * so we never fight Windows quoting rules.
 */
import { spawn } from "node:child_process";

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
  timedOut: boolean;
}

export function runPowerShell(
  script: string,
  opts: { timeoutMs?: number } = {},
): Promise<ExecResult> {
  const timeoutMs = opts.timeoutMs ?? 30000;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return new Promise((resolve) => {
    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true },
    );
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code: code ?? -1, timedOut });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: String(err), code: -1, timedOut });
    });
  });
}

/** Run a PS script that ends in `ConvertTo-Json` and parse it. Tolerates empty output. */
export async function runPowerShellJson<T = unknown>(
  script: string,
  opts: { timeoutMs?: number } = {},
): Promise<T | null> {
  const res = await runPowerShell(script, opts);
  if (res.timedOut) throw new Error(`PowerShell timed out after ${opts.timeoutMs ?? 30000} ms`);
  const out = res.stdout.trim();
  if (!out) return null;
  try {
    return JSON.parse(out) as T;
  } catch {
    throw new Error(`Expected JSON from PowerShell but got: ${out.slice(0, 400)}`);
  }
}
