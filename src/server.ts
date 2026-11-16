import { createRequire } from "node:module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { checkSendAllowed, type SendAllowlist } from "./allowlist.js";
import type { EnvelloClient, KeyMode } from "./client.js";
import { toToolResult, type ToolResult } from "./results.js";

export const SERVER_NAME = "envello";
// Read from package.json so scripts/release.sh's version bump is the only place a version changes.
const packageJson: unknown = createRequire(import.meta.url)("../package.json");
export const SERVER_VERSION: string =
  typeof packageJson === "object" && packageJson !== null && "version" in packageJson && typeof packageJson.version === "string"
    ? packageJson.version
    : "0.0.0";

// Mirrors the API's own limits (packages/schemas email.ts, emails/idempotency.ts).
const MAX_RECIPIENTS_PER_FIELD = 50;
const MAX_SUBJECT_LENGTH = 998;
const MAX_ADDRESS_LENGTH = 320;
const MAX_IDEMPOTENCY_KEY_LENGTH = 255;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;

const address = z.string().trim().min(3).max(MAX_ADDRESS_LENGTH);
const recipients = z.union([address, z.array(address).min(1).max(MAX_RECIPIENTS_PER_FIELD)]);

export const sendEmailInputShape = {
  from: address.describe(
    'Sender, e.g. "you@yourdomain.com" or "Name <you@yourdomain.com>". Must be on a verified domain in the account (use list_domains to check).',
  ),
  to: recipients.describe(`One address or an array of up to ${MAX_RECIPIENTS_PER_FIELD}.`),
  subject: z.string().min(1).max(MAX_SUBJECT_LENGTH),
  html: z.string().optional().describe("HTML body. Provide html, text, or both."),
  text: z.string().optional().describe("Plain text body. Provide html, text, or both."),
  cc: recipients.optional(),
  bcc: recipients.optional(),
  reply_to: address.optional(),
  idempotency_key: z
    .string()
    .min(1)
    .max(MAX_IDEMPOTENCY_KEY_LENGTH)
    .regex(IDEMPOTENCY_KEY_PATTERN, "Letters, digits, '.', '_', ':' and '-' only")
    .optional()
    .describe(
      "Stable key that makes a retry safe. When retrying a send that failed or timed out, pass the same key again so the email is not sent twice. Use a new key for a new email.",
    ),
};

const SEND_EMAIL_DESCRIPTION =
  "Send one transactional email through Envello. One email per call. The `from` address must be on a verified domain in the account (call list_domains first if unsure). " +
  "Transactional only (receipts, password resets, notifications): no bulk or marketing mail, per Envello's acceptable use policy. " +
  "Returns the email id and status; use get_email to check delivery later. Test, development and staging keys do not deliver to real mailboxes. " +
  "If you retry after an error or timeout, pass the same idempotency_key.";

export function createServer(client: EnvelloClient, mode: KeyMode, allowlist: SendAllowlist = {}): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    "send_email",
    {
      title: "Send email",
      description: SEND_EMAIL_DESCRIPTION,
      inputSchema: sendEmailInputShape,
    },
    async ({ idempotency_key, ...email }): Promise<ToolResult> => {
      // Checked before the API call so a refused send never leaves the machine.
      const refusal = checkSendAllowed(email, allowlist);
      if (refusal !== undefined) {
        return { content: [{ type: "text", text: `Send refused by this server's allowlist: ${refusal}` }], isError: true };
      }
      return toToolResult(await client.sendEmail(email, idempotency_key), mode);
    },
  );

  server.registerTool(
    "list_domains",
    {
      title: "List sending domains",
      description:
        "List the account's sending domains with verification status and the DNS records each needs. Use it to find which `from` domains are verified before sending. Requires a full-access API key; a sending-only key is rejected with an error.",
      annotations: { readOnlyHint: true },
    },
    async (): Promise<ToolResult> => toToolResult(await client.listDomains(), mode),
  );

  server.registerTool(
    "get_email",
    {
      title: "Get email status",
      description:
        "Look up an email by the id returned from send_email. Returns status (queued, scheduled, sent, send_error, canceled), recipients, subject, timestamps and any error.",
      inputSchema: { id: z.string().uuid().describe("Email id returned by send_email.") },
      annotations: { readOnlyHint: true },
    },
    async ({ id }): Promise<ToolResult> => toToolResult(await client.getEmail(id), mode),
  );

  return server;
}
