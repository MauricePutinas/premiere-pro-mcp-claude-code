/** Tier 3 - file/registry tier. Works WITHOUT Premiere running or the bridge. */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { z } from "zod";
import { CONFIG } from "../config.js";
import { runPowerShell } from "../exec.js";
import { backupFile, humanSize, validateReadPath } from "../safety.js";
import { type ToolDef, jsonResult, textResult } from "./_kit.js";

function tail(text: string, lines: number): string {
  const arr = text.split(/\r?\n/);
  return arr.slice(Math.max(0, arr.length - lines)).join("\n");
}

/** Shallow scan a directory for *.prproj sorted by mtime desc. */
function scanProjects(dir: string, out: { path: string; mtime: string; size: string }[], cap: number): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (out.length >= cap) return;
    const full = path.join(dir, e.name);
    if (e.isFile() && /\.prproj$/i.test(e.name)) {
      try {
        const st = fs.statSync(full);
        out.push({ path: full, mtime: st.mtime.toISOString(), size: humanSize(st.size) });
      } catch {
        /* ignore */
      }
    }
  }
}

export const fileTools: ToolDef[] = [
  {
    name: "premiere_list_recent_projects",
    title: "List recent projects",
    description:
      "List recently used / nearby Premiere projects from the registry (RecoveryOpenProjectInfos) and by scanning the default project folders. Works without Premiere running. Read-only.",
    inputSchema: {
      extraDir: z.string().optional().describe("Additional folder to scan for .prproj files."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const ps = `$v = (Get-ItemProperty -Path '${CONFIG.paths.mruRegistryKey.replace("HKCU\\", "HKCU:\\")}' -Name 'RecoveryOpenProjectInfos' -ErrorAction SilentlyContinue).RecoveryOpenProjectInfos
if ($null -eq $v) { '' } else { $v }`;
      const reg = await runPowerShell(ps, { timeoutMs: 8000 });
      const found: { path: string; mtime: string; size: string }[] = [];
      const dirs = [CONFIG.paths.docsDir, path.dirname(CONFIG.paths.docsDir), ...CONFIG.allowedWriteRoots];
      if (args.extraDir) dirs.unshift(validateReadPath(args.extraDir));
      for (const d of dirs) scanProjects(d, found, 50);
      found.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
      return jsonResult(
        {
          registryRecovery: reg.stdout || "(empty - populates after projects are opened/closed)",
          scannedDirs: dirs,
          recentByModified: found.slice(0, 30),
        },
        `Found ${found.length} project file(s) by scanning.`,
      );
    },
  },

  {
    name: "premiere_get_logs",
    title: "Get logs",
    description:
      "Read Premiere's log/diagnostic files (Plugin Loading.log, Debug/Trace databases, logs folder). Returns the tail of each, or the full content of one file if 'file' is given. Read-only.",
    inputSchema: {
      file: z.string().optional().describe("Absolute path of a single log file to read fully (bounded to 200 KB)."),
      tailLines: z.number().int().min(1).max(2000).optional().describe("Lines from the end of each log (default 40)."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      if (args.file) {
        const abs = validateReadPath(args.file, { mustExist: true });
        const buf = fs.readFileSync(abs);
        const text = buf.subarray(0, 200 * 1024).toString("utf8");
        return textResult(`# ${abs} (${humanSize(buf.length)})\n\n${text}`);
      }
      const lines = args.tailLines ?? 40;
      const sections: Record<string, unknown> = {};
      for (const candidate of CONFIG.paths.logCandidates) {
        try {
          const st = fs.statSync(candidate);
          if (st.isDirectory()) {
            sections[candidate] = {
              type: "directory",
              files: fs.readdirSync(candidate).slice(0, 50),
            };
          } else {
            const text = fs.readFileSync(candidate, "utf8");
            sections[candidate] = { type: "file", size: humanSize(st.size), tail: tail(text, lines) };
          }
        } catch {
          /* missing - skip */
        }
      }
      if (Object.keys(sections).length === 0) {
        return textResult(`No logs found. Looked in: ${CONFIG.paths.logCandidates.join(" | ")}`);
      }
      return jsonResult(sections);
    },
  },

  {
    name: "premiere_get_preference_files",
    title: "Get preference files",
    description:
      "List Premiere's on-disk preference/profile folders (APPDATA + Documents) and their files. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => {
      const out: Record<string, unknown> = {};
      for (const dir of [CONFIG.paths.prefsDir, CONFIG.paths.docsDir]) {
        try {
          out[dir] = fs.readdirSync(dir, { withFileTypes: true }).map((e) => ({
            name: e.name,
            kind: e.isDirectory() ? "dir" : "file",
          }));
        } catch {
          out[dir] = "(not found)";
        }
      }
      return jsonResult(out);
    },
  },

  {
    name: "premiere_inspect_project_file",
    title: "Inspect project file",
    description:
      "Inspect a .prproj WITHOUT opening Premiere: decompress the gzipped XML and report file size, decompressed size, project metadata and approximate counts of sequences/media/clips. Read-only.",
    inputSchema: {
      path: z.string().describe("Absolute path to a .prproj file."),
      includeHead: z.boolean().optional().describe("Include the first 2 KB of decompressed XML."),
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const abs = validateReadPath(args.path, { mustExist: true });
      const raw = fs.readFileSync(abs);
      let xml = "";
      let compressed = false;
      if (raw[0] === 0x1f && raw[1] === 0x8b) {
        compressed = true;
        xml = zlib.gunzipSync(raw).toString("utf8");
      } else {
        xml = raw.toString("utf8");
      }
      const count = (re: RegExp) => (xml.match(re) ?? []).length;
      const verMatch = xml.match(/<Project[^>]*Version="(\d+)"/i);
      const result = {
        path: abs,
        fileSize: humanSize(raw.length),
        gzipCompressed: compressed,
        decompressedSize: humanSize(Buffer.byteLength(xml)),
        projectVersionAttr: verMatch ? verMatch[1] : null,
        approxCounts: {
          sequences: count(/<Sequence\b/gi),
          media: count(/<Media\b/gi),
          projectItems: count(/<ProjectItem\b/gi),
          clipItems: count(/<ClipProjectItem\b/gi),
        },
        ...(args.includeHead ? { head: xml.slice(0, 2048) } : {}),
      };
      return jsonResult(result, "Project file inspected (offline).");
    },
  },

  {
    name: "premiere_backup_project",
    title: "Backup project file",
    description:
      "Make a timestamped backup copy of a .prproj file (copied next to the original as .bak-<timestamp>). Safe, non-destructive.",
    inputSchema: {
      path: z.string().describe("Absolute path to the .prproj to back up."),
    },
    handler: async (args) => {
      const abs = validateReadPath(args.path, { mustExist: true });
      const backup = backupFile(abs);
      return textResult(backup ? `Backup created: ${backup}` : `Nothing to back up (missing): ${abs}`);
    },
  },

  {
    name: "premiere_list_autosaves",
    title: "List auto-save projects",
    description:
      "List Premiere's automatic backup projects (the 'Adobe Premiere Pro Auto-Save' folders). Useful for recovery. Read-only.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
    handler: async () => {
      const candidates = [
        path.join(CONFIG.paths.docsDir, "Adobe Premiere Pro Auto-Save"),
        path.join(path.dirname(CONFIG.paths.docsDir), "Adobe Premiere Pro Auto-Save"),
      ];
      const out: Record<string, unknown> = {};
      for (const dir of candidates) {
        const found: { path: string; mtime: string; size: string }[] = [];
        scanProjects(dir, found, 100);
        found.sort((a, b) => (a.mtime < b.mtime ? 1 : -1));
        if (found.length) out[dir] = found;
      }
      if (Object.keys(out).length === 0) {
        return textResult(`No auto-save projects found. Looked in: ${candidates.join(" | ")}`);
      }
      return jsonResult(out);
    },
  },
];
