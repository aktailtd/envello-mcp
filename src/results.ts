import type { ApiError, ApiResult, KeyMode } from "./client.js";
import { deliversRealMail } from "./client.js";

export interface ToolResult {
  [key: string]: unknown;
  content: { type: "text"; text: string }[];
  isError?: boolean;
}

export function describeMode(mode: KeyMode): string {
  if (mode === "unknown") return "unknown (key prefix not recognised, assume mail may be delivered)";
  return deliversRealMail(mode)
    ? `${mode} (real delivery)`
    : `${mode} (sandbox: nothing is delivered to real mailboxes)`;
}

export function formatApiError(error: ApiError): string {
  const status = error.status === 0 ? "No response" : `HTTP ${error.status}`;
  const retry = error.retryAfter ? ` Retry after ${error.retryAfter} seconds.` : "";
  return `${status} ${error.code}: ${error.message}${retry}`;
}

/** Wraps an API result as an MCP tool result. API failures become `isError` results, never throws. */
export function toToolResult<T extends object>(result: ApiResult<T>, mode: KeyMode): ToolResult {
  if (!result.ok) {
    const message = `Envello request failed. ${formatApiError(result.error)} (key mode: ${describeMode(mode)})`;
    return { content: [{ type: "text", text: message }], isError: true };
  }
  const payload = JSON.stringify({ key_mode: describeMode(mode), ...result.data }, null, 2);
  return { content: [{ type: "text", text: payload }] };
}
