import { z } from "zod";
import { USER_AGENT } from "./version.js";

export type KeyMode = "test" | "development" | "staging" | "live" | "production" | "unknown";

const NON_DELIVERING_MODES: readonly KeyMode[] = ["test", "development", "staging"];
const DELIVERING_MODES: readonly KeyMode[] = ["live", "production"];
const KEY_PATTERN = /^env_([a-z]+)_/;

/** Reads the mode from an `env_<mode>_<secret>` key. Never returns the secret. */
export function parseKeyMode(apiKey: string): KeyMode {
  const candidate = KEY_PATTERN.exec(apiKey)?.[1];
  const known = [...NON_DELIVERING_MODES, ...DELIVERING_MODES].find((mode) => mode === candidate);
  return known ?? "unknown";
}

/** Test, development and staging keys never reach a real mailbox. */
export function deliversRealMail(mode: KeyMode): boolean {
  return DELIVERING_MODES.includes(mode);
}

export interface SendEmailInput {
  from: string;
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  cc?: string | string[];
  bcc?: string | string[];
  reply_to?: string;
}

// Local, minimal response schemas: we only validate the fields we hand to the
// agent, so additive API changes don't break the server.
const sendEmailResponseSchema = z.object({ id: z.string(), status: z.string() });
const getEmailResponseSchema = z.object({
  id: z.string(),
  status: z.string(),
  to: z.array(z.string()),
  subject: z.string(),
  send_at: z.string().nullable(),
  sent_at: z.string().nullable(),
  error: z.string().nullable(),
  created_at: z.string(),
  tags: z.array(z.unknown()),
});
const listDomainsResponseSchema = z.object({
  domains: z.array(
    z.object({
      domain: z.object({
        id: z.string(),
        domain: z.string(),
        sendingSubdomain: z.string(),
        status: z.string(),
      }),
      dnsRecords: z.array(z.object({ type: z.string(), host: z.string(), value: z.string() })),
    }),
  ),
  limit: z.number(),
});

export type SendEmailResponse = z.infer<typeof sendEmailResponseSchema>;
export type GetEmailResponse = z.infer<typeof getEmailResponseSchema>;
export type ListDomainsResponse = z.infer<typeof listDomainsResponseSchema>;

export interface ApiError {
  /** HTTP status, or 0 when the request never got a response. */
  status: number;
  code: string;
  message: string;
  retryAfter?: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface EnvelloClientOptions {
  apiKey: string;
  baseUrl: string;
  fetch?: FetchLike;
}

export interface EnvelloClient {
  sendEmail(input: SendEmailInput, idempotencyKey?: string): Promise<ApiResult<SendEmailResponse>>;
  getEmail(id: string): Promise<ApiResult<GetEmailResponse>>;
  listDomains(): Promise<ApiResult<ListDomainsResponse>>;
}

const IDEMPOTENCY_HEADER = "Idempotency-Key";
const RETRY_AFTER_HEADER = "Retry-After";
const HTTP_TOO_MANY_REQUESTS = 429;
const MAX_RAW_BODY_CHARS = 500;

const errorBodySchema = z
  .object({
    error: z.string().optional(),
    message: z.string().optional(),
    issues: z.unknown().optional(),
  })
  .passthrough();

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function describeErrorBody(response: Response, body: unknown, fields: z.infer<typeof errorBodySchema>): string {
  if (fields.message) return fields.message;
  if (fields.issues !== undefined) return JSON.stringify(fields.issues);
  if (typeof body === "string" && body) return body.slice(0, MAX_RAW_BODY_CHARS);
  return response.statusText || "Request failed";
}

function toApiError(response: Response, body: unknown): ApiError {
  const parsed = errorBodySchema.safeParse(body);
  const fields = parsed.success ? parsed.data : {};
  const error: ApiError = {
    status: response.status,
    code: fields.error ?? "unknown_error",
    message: describeErrorBody(response, body, fields),
  };
  if (response.status === HTTP_TOO_MANY_REQUESTS) {
    const retryAfter = response.headers.get(RETRY_AFTER_HEADER);
    if (retryAfter) error.retryAfter = retryAfter;
  }
  return error;
}

export function createClient(options: EnvelloClientOptions): EnvelloClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));

  async function request<T>(
    method: "GET" | "POST",
    path: string,
    schema: z.ZodType<T>,
    extra: { body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${options.apiKey}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      ...extra.headers,
    };
    const init: RequestInit = { method, headers };
    if (extra.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(extra.body);
    }

    let response: Response;
    try {
      response = await doFetch(`${options.baseUrl}${path}`, init);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      return { ok: false, error: { status: 0, code: "network_error", message: `Could not reach Envello: ${reason}` } };
    }

    const body = await readJson(response);
    if (!response.ok) return { ok: false, error: toApiError(response, body) };

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          status: response.status,
          code: "invalid_response",
          message: `Envello returned an unexpected response shape: ${parsed.error.message}`,
        },
      };
    }
    return { ok: true, data: parsed.data };
  }

  return {
    sendEmail: (input, idempotencyKey) =>
      request("POST", "/emails", sendEmailResponseSchema, {
        body: input,
        headers: idempotencyKey ? { [IDEMPOTENCY_HEADER]: idempotencyKey } : {},
      }),
    getEmail: (id) => request("GET", `/emails/${encodeURIComponent(id)}`, getEmailResponseSchema),
    listDomains: () => request("GET", "/domains", listDomainsResponseSchema),
  };
}
