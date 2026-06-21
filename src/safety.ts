/**
 * Safety layer: path validation, write-allowlist enforcement, backups and the
 * confirmation/dry-run helpers used by destructive tools.
 */
import fs from "node:fs";
import path from "node:path";
import { CONFIG } from "./config.js";
import { log } from "./logger.js";

export class SafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafetyError";
  }
}

function normalize(p: string): string {
  return path.resolve(p.replace(/^"+|"+$/g, "").trim());
}

/** True if `target` is inside (or equal to) `root`. */
function isWithin(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Validate a path for reading. Returns the normalized absolute path.
 * Does not enforce the write-allowlist.
 */
export function validateReadPath(p: string, opts: { mustExist?: boolean } = {}): string {
  if (!p || typeof p !== "string") throw new SafetyError("A file path is required.");
  const abs = normalize(p);
  if (opts.mustExist && !fs.existsSync(abs)) {
    throw new SafetyError(`Path does not exist: ${abs}`);
  }
  return abs;
}

/**
 * Validate a path for writing/overwriting/deleting. Enforces the allowlist so the
 * server can never touch files outside the configured working roots.
 */
export function validateWritePath(p: string, opts: { mustExist?: boolean } = {}): string {
  const abs = validateReadPath(p, opts);
  const allowed = CONFIG.allowedWriteRoots.some((root) => isWithin(root, abs));
  if (!allowed) {
    throw new SafetyError(
      `Refusing to write outside the allowed roots.\n` +
        `Path:    ${abs}\n` +
        `Allowed: ${CONFIG.allowedWriteRoots.join("  |  ")}\n` +
        `Set PREMIERE_MCP_ALLOWED_ROOTS to extend this list.`,
    );
  }
  return abs;
}

/**
 * Guard for destructive/irreversible actions. Throws unless the caller passed
 * confirm:true. The thrown message is actionable (tells the agent what to do).
 */
export function requireConfirmation(confirm: boolean | undefined, action: string): void {
  if (confirm === true) return;
  throw new SafetyError(
    `BLOCKED: "${action}" is a potentially destructive action and requires explicit confirmation. ` +
      `Re-call this tool with confirm:true once you are sure. ` +
      `Tip: many tools also support dryRun:true to preview the effect first.`,
  );
}

/**
 * Make a timestamped backup copy of a file before it is overwritten/changed.
 * Returns the backup path, or null if the source did not exist.
 */
export function backupFile(filePath: string): string | null {
  const abs = normalize(filePath);
  if (!fs.existsSync(abs)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = `${abs}.bak-${stamp}`;
  fs.copyFileSync(abs, backup);
  log.info("backup.created", { source: abs, backup });
  return backup;
}

/** Human-readable file size. */
export function humanSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}
