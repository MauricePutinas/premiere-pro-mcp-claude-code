/** Shared tool plumbing: types, result helpers and the registration wrapper. */
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { log } from "../logger.js";
import { SafetyError } from "../safety.js";
import { BridgeError } from "../bridge.js";

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export interface ToolResult {
  content: ContentBlock[];
  isError?: boolean;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodRawShape;
  annotations?: ToolAnnotations;
  handler: (args: Record<string, any>) => Promise<ToolResult> | ToolResult;
}

export function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}

export function jsonResult(data: unknown, summary?: string): ToolResult {
  const body = "```json\n" + JSON.stringify(data, null, 2) + "\n```";
  return { content: [{ type: "text", text: summary ? `${summary}\n\n${body}` : body }] };
}

export function errorResult(message: string): ToolResult {
  return { content: [{ type: "text", text: `ERROR: ${message}` }], isError: true };
}

export function imageResult(base64: string, mimeType: string, caption?: string): ToolResult {
  const content: ContentBlock[] = [{ type: "image", data: base64, mimeType }];
  if (caption) content.unshift({ type: "text", text: caption });
  return { content };
}

/** Register a batch of ToolDefs, wrapping each with audit logging + error capture. */
export function registerTools(server: McpServer, tools: ToolDef[]): void {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      // The SDK passes validated args; our handlers take a plain object.
      (async (args: Record<string, any>) => {
        try {
          const res = await tool.handler(args ?? {});
          log.audit(tool.name, args, res.isError ? "error" : "ok");
          return res;
        } catch (e: unknown) {
          const blocked = e instanceof SafetyError;
          const msg =
            e instanceof BridgeError
              ? e.toString()
              : e instanceof Error
                ? e.message
                : String(e);
          log.audit(tool.name, args, blocked ? "blocked" : "error", msg);
          return errorResult(msg);
        }
      }) as never,
    );
  }
}
