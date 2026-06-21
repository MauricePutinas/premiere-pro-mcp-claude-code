/**
 * Central configuration for the Premiere Pro MCP server.
 *
 * Every value can be overridden with an environment variable so the same build
 * works on other machines / other Premiere versions without code changes.
 *
 * Verified against Adobe Premiere Pro 2025 (v25.5.0):
 *   - host id "PPRO", prefs folder "25.0"
 *   - CEP 12 (registry key HKCU\Software\Adobe\CSXS.12)
 *   - Adobe Media Encoder is NOT installed -> exports use the built-in direct exporter
 */
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Directory of the compiled config module (dist/ in dev, server/ inside an .mcpb bundle). */
const moduleDir = path.dirname(fileURLToPath(import.meta.url));

const home = os.homedir();
const appData = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
const programFiles = process.env["ProgramFiles"] ?? "C:\\Program Files";
const programData = process.env["ProgramData"] ?? "C:\\ProgramData";

/** Premiere version family used for prefs/registry paths (e.g. "25.0"). */
const vf = process.env.PREMIERE_MCP_VERSION_FAMILY ?? "25.0";

function envList(name: string): string[] {
  const raw = process.env[name];
  if (!raw) return [];
  return raw
    .split(/[;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function envNum(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

const premiereInstallDir =
  process.env.PREMIERE_MCP_INSTALL_DIR ??
  path.join(programFiles, "Adobe", "Adobe Premiere Pro 2025");

export const CONFIG = {
  serverName: "premiere-mcp",
  serverVersion: "1.0.0",

  versionFamily: vf,

  premiere: {
    exe:
      process.env.PREMIERE_MCP_EXE ??
      path.join(premiereInstallDir, "Adobe Premiere Pro.exe"),
    installDir: premiereInstallDir,
    /** Process image name (without .exe) as seen by Get-Process. */
    processName: process.env.PREMIERE_MCP_PROCESS_NAME ?? "Adobe Premiere Pro",
    hostId: "PPRO",
  },

  /** Local HTTP bridge exposed by the CEP panel running inside Premiere. */
  bridge: {
    host: process.env.PREMIERE_MCP_BRIDGE_HOST ?? "127.0.0.1",
    port: envNum("PREMIERE_MCP_BRIDGE_PORT", 3030),
    /** Default ExtendScript call timeout. Long jobs (export) override this. */
    defaultTimeoutMs: envNum("PREMIERE_MCP_BRIDGE_TIMEOUT_MS", 20000),
    /** Timeout used by the simple /ping reachability check. */
    pingTimeoutMs: 2500,
  },

  /** The CEP bridge extension that we install into Premiere. */
  extension: {
    bundleId: "com.mp.premiere.mcp",
    csxsVersion: "12",
    /** Per-user (no-admin) CEP extensions folder. */
    installDir: path.join(appData, "Adobe", "CEP", "extensions", "com.mp.premiere.mcp"),
    debugRegistryKey: "HKCU\\Software\\Adobe\\CSXS.12",
    /** The bridge panel shipped alongside the server (repo ../bridge-extension or bundle ../bridge-extension). */
    bundledPanelDir: path.resolve(moduleDir, "..", "bridge-extension", "com.mp.premiere.mcp"),
  },

  /** Filesystem locations used by the file/registry tier (read-only by default). */
  paths: {
    prefsDir: path.join(appData, "Adobe", "Premiere Pro", vf),
    docsDir: path.join(home, "Documents", "Adobe", "Premiere Pro", vf),
    /** Candidate log files/dirs; resolved at runtime, missing ones are skipped. */
    logCandidates: [
      path.join(appData, "Adobe", "Premiere Pro", vf, "logs"),
      path.join(appData, "Adobe", "Premiere Pro", "Logs"),
      path.join(appData, "Adobe", "Premiere Pro", vf, "Plugin Loading.log"),
      path.join(appData, "Adobe", "Premiere Pro", vf, "Debug Database.txt"),
      path.join(appData, "Adobe", "Premiere Pro", vf, "Trace Database.txt"),
    ],
    /** Registry key that holds the Most-Recently-Used project list. */
    mruRegistryKey: `HKCU\\Software\\Adobe\\Premiere Pro\\${vf}`,
    /** Directories scanned for .epr export presets (built-in + user). */
    presetDirs: [
      path.join(premiereInstallDir, "MediaIO", "systempresets"),
      path.join(premiereInstallDir, "Settings", "EncoderPresets"),
      path.join(premiereInstallDir, "LocalizedPresets"),
      path.join(appData, "Adobe", "Common", "AME"),
      path.join(home, "Documents", "Adobe", "Adobe Media Encoder"),
      path.join(programData, "Adobe", "Common"),
    ],
    /** Directory of .sqpreset sequence presets. */
    sequencePresetDir: path.join(premiereInstallDir, "Settings", "SequencePresets"),
    /** Default .sqpreset used so creating a sequence is non-interactive (no dialog). */
    defaultSequencePreset:
      process.env.PREMIERE_MCP_DEFAULT_SEQ_PRESET ??
      path.join(premiereInstallDir, "Settings", "SequencePresets", "HD 1080p", "HD 1080p 25 fps.sqpreset"),
    /** Vertical 9:16 sequence preset (best-effort; override via env). */
    verticalSequencePreset:
      process.env.PREMIERE_MCP_VERTICAL_SEQ_PRESET ??
      path.join(premiereInstallDir, "Settings", "SequencePresets", "Social", "Social Media Portrait 9x16 30 fps.sqpreset"),
    /** Default .epr export preset (H.264, Match Source High bitrate). */
    defaultExportPreset:
      process.env.PREMIERE_MCP_DEFAULT_EXPORT_PRESET ??
      path.join(premiereInstallDir, "MediaIO", "systempresets", "4E49434B_48323634", "00 - Match Source - High bitrate.epr"),
    /** Built-in title MOGRT. */
    defaultTitleMogrt: path.join(premiereInstallDir, "Essential Graphics", "Basic Title.mogrt"),
    /** Built-in lower-third MOGRT. */
    defaultLowerThirdMogrt: path.join(premiereInstallDir, "Essential Graphics", "Basic Lower Third.mogrt"),
    /** 30/29.97fps 1080p preset (matches the 30fps Remotion landscape render). */
    landscape30Preset: path.join(premiereInstallDir, "Settings", "SequencePresets", "HD 1080p", "HD 1080p 29.97 fps.sqpreset"),
    /**
     * The Remotion brand-intro renderer project. MUST live in a path WITHOUT "!"
     * (webpack reserves "!"). Override with PREMIERE_MCP_REMOTION_DIR.
     */
    remotionIntroDir: process.env.PREMIERE_MCP_REMOTION_DIR ?? path.resolve(moduleDir, "..", "remotion-intro"),
    /** Synthesized SFX kit (bundled with the server). */
    sfxDir: path.resolve(moduleDir, "..", "assets", "sfx"),
    sfxBedScript: path.resolve(moduleDir, "..", "assets", "sfx", "generate_sfx.py"),
    /** Beat/onset detector (Python + ffmpeg + numpy). */
    beatScript: path.resolve(moduleDir, "..", "assets", "audio", "detect_beats.py"),
    /** Cinematic overlay loops (light leak / grain / dust) for premiere_add_overlay. */
    overlaysDir: path.resolve(moduleDir, "..", "assets", "overlays"),
    /** Default folder for rendered intros/videos when no output path is given. */
    defaultOutputDir: process.env.PREMIERE_MCP_OUTPUT_DIR ?? path.join(home, "Videos", "premiere-mcp"),
  },

  /** Where the MCP server writes its own action/audit log (never stdout). */
  logDir: process.env.PREMIERE_MCP_LOG_DIR ?? path.join(appData, "premiere-mcp", "logs"),

  /**
   * Write/delete operations are only allowed inside these roots.
   * Override with PREMIERE_MCP_ALLOWED_ROOTS (semicolon separated).
   */
  allowedWriteRoots: (() => {
    const fromEnv = envList("PREMIERE_MCP_ALLOWED_ROOTS");
    if (fromEnv.length) return fromEnv.map((p) => path.resolve(p));
    return [
      path.join(home, "Documents"),
      path.join(home, "Videos"),
      path.join(home, "Desktop"),
      path.join(home, "Downloads"),
    ].map((p) => path.resolve(p));
  })(),
} as const;

export type Config = typeof CONFIG;
