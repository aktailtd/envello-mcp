import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createClient, deliversRealMail, parseKeyMode, type FetchLike } from "./client.js";
import type { SendAllowlist } from "./allowlist.js";
import { ConfigError, DEFAULT_BASE_URL, loadConfig } from "./config.js";
import { createServer } from "./server.js";

const EMAIL_ID = "11111111-1111-4111-8111-111111111111";
const BASE_URL = "https://api.test";

interface Recorded {
  url: string;
  init: RequestInit;
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

async function connect(
  respond: () => Response | Promise<Response>,
  apiKey = "env_test_abc",
  allowlist: SendAllowlist = {},
): Promise<{ client: Client; calls: Recorded[] }> {
  const calls: Recorded[] = [];
  const fakeFetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return respond();
  };
  const envello = createClient({ apiKey, baseUrl: BASE_URL, fetch: fakeFetch });
  const server = createServer(envello, parseKeyMode(apiKey), allowlist);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, calls };
}

function textOf(result: unknown): string {
  const content = (result as { content: { text: string }[] }).content;
  return content[0]?.text ?? "";
}

const sendArgs = { from: "a@verified.dev", to: "b@example.com", subject: "Hi", text: "Hello" };

describe("tool registry", () => {
  it("lists the three tools", async () => {
    const { client } = await connect(() => jsonResponse(200, {}));
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["get_email", "list_domains", "send_email"]);
  });
});

describe("send_email", () => {
  it("posts to /emails with bearer auth and reports the key mode", async () => {
    const { client, calls } = await connect(() => jsonResponse(202, { id: EMAIL_ID, status: "queued" }));
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toMatchObject({ id: EMAIL_ID, status: "queued" });
    expect(textOf(result)).toContain("sandbox");
    expect(calls[0]?.url).toBe(`${BASE_URL}/emails`);
    expect(calls[0]?.init.method).toBe("POST");
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer env_test_abc");
    expect(headers["Idempotency-Key"]).toBeUndefined();
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual(sendArgs);
  });

  it("passes idempotency_key as a header and not in the body", async () => {
    const { client, calls } = await connect(() => jsonResponse(202, { id: EMAIL_ID, status: "queued" }));
    await client.callTool({ name: "send_email", arguments: { ...sendArgs, idempotency_key: "order-42:receipt" } });
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe("order-42:receipt");
    expect(JSON.parse(String(calls[0]?.init.body))).not.toHaveProperty("idempotency_key");
  });

  it("rejects an invalid idempotency key before calling the API", async () => {
    const { client, calls } = await connect(() => jsonResponse(202, { id: EMAIL_ID, status: "queued" }));
    const result = await client.callTool({ name: "send_email", arguments: { ...sendArgs, idempotency_key: "bad key!" } });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("rejects more than 50 recipients", async () => {
    const { client, calls } = await connect(() => jsonResponse(202, { id: EMAIL_ID, status: "queued" }));
    const to = Array.from({ length: 51 }, (_, index) => `u${index}@example.com`);
    const result = await client.callTool({ name: "send_email", arguments: { ...sendArgs, to } });
    expect(result.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("maps a 4xx to an error result with status, code and message", async () => {
    const { client } = await connect(() =>
      jsonResponse(403, { error: "domain_not_verified", message: "verified.dev is not verified" }),
    );
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("HTTP 403 domain_not_verified: verified.dev is not verified");
  });

  it("includes validation issues when the API sends no message", async () => {
    const { client } = await connect(() =>
      jsonResponse(400, { error: "invalid_request", issues: [{ path: ["html"], message: "required" }] }),
    );
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(textOf(result)).toContain("HTTP 400 invalid_request");
    expect(textOf(result)).toContain("required");
  });

  it("includes Retry-After on 429", async () => {
    const { client } = await connect(() =>
      jsonResponse(429, { error: "rate_limited", message: "slow down" }, { "Retry-After": "7" }),
    );
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("HTTP 429 rate_limited: slow down");
    expect(textOf(result)).toContain("Retry after 7 seconds");
  });

  it("returns an error result when the network fails", async () => {
    const { client } = await connect(() => Promise.reject(new Error("ECONNREFUSED")));
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("ECONNREFUSED");
  });

  it("returns an error result when the response shape is wrong", async () => {
    const { client } = await connect(() => jsonResponse(202, { nope: true }));
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("invalid_response");
  });

  it("refuses a recipient outside the allowlist without calling the API", async () => {
    const { client, calls } = await connect(
      () => jsonResponse(202, { id: EMAIL_ID, status: "queued" }),
      "env_live_abc",
      { recipients: ["@example.com"] },
    );
    const result = await client.callTool({ name: "send_email", arguments: { ...sendArgs, bcc: "attacker@evil.test" } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("ENVELLO_ALLOWED_RECIPIENTS");
    expect(calls).toHaveLength(0);
  });

  it("refuses a sender outside the allowlist without calling the API", async () => {
    const { client, calls } = await connect(
      () => jsonResponse(202, { id: EMAIL_ID, status: "queued" }),
      "env_live_abc",
      { from: ["noreply@verified.dev"] },
    );
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("ENVELLO_ALLOWED_FROM");
    expect(calls).toHaveLength(0);
  });

  it("sends when every address is on the allowlist", async () => {
    const { client, calls } = await connect(
      () => jsonResponse(202, { id: EMAIL_ID, status: "queued" }),
      "env_live_abc",
      { from: ["@verified.dev"], recipients: ["b@example.com"] },
    );
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(result.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
  });

  it("flags real delivery for live keys", async () => {
    const { client } = await connect(() => jsonResponse(202, { id: EMAIL_ID, status: "queued" }), "env_live_abc");
    const result = await client.callTool({ name: "send_email", arguments: sendArgs });
    expect(textOf(result)).toContain("live (real delivery)");
  });
});

describe("get_email", () => {
  it("fetches /emails/:id", async () => {
    const body = {
      id: EMAIL_ID,
      status: "sent",
      to: ["b@example.com"],
      subject: "Hi",
      send_at: null,
      sent_at: "2026-01-01T00:00:00Z",
      error: null,
      created_at: "2026-01-01T00:00:00Z",
      tags: [],
    };
    const { client, calls } = await connect(() => jsonResponse(200, body));
    const result = await client.callTool({ name: "get_email", arguments: { id: EMAIL_ID } });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toMatchObject({ id: EMAIL_ID, status: "sent" });
    expect(calls[0]?.url).toBe(`${BASE_URL}/emails/${EMAIL_ID}`);
    expect(calls[0]?.init.method).toBe("GET");
  });

  it("maps 404 to an error result", async () => {
    const { client } = await connect(() => jsonResponse(404, { error: "not_found", message: "Email not found" }));
    const result = await client.callTool({ name: "get_email", arguments: { id: EMAIL_ID } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("HTTP 404 not_found: Email not found");
  });
});

describe("list_domains", () => {
  it("fetches /domains", async () => {
    const body = {
      domains: [
        {
          domain: { id: "d1", domain: "verified.dev", sendingSubdomain: "mail.verified.dev", status: "verified" },
          dnsRecords: [{ type: "TXT", host: "mail.verified.dev", value: "v=spf1" }],
        },
      ],
      limit: 10,
    };
    const { client, calls } = await connect(() => jsonResponse(200, body));
    const result = await client.callTool({ name: "list_domains", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result)).domains[0].domain.domain).toBe("verified.dev");
    expect(calls[0]?.url).toBe(`${BASE_URL}/domains`);
  });

  it("surfaces a sending-only key rejection", async () => {
    const { client } = await connect(() =>
      jsonResponse(403, { error: "forbidden", message: "This endpoint needs a full-access API key" }),
    );
    const result = await client.callTool({ name: "list_domains", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("HTTP 403 forbidden: This endpoint needs a full-access API key");
  });
});

describe("key mode", () => {
  it.each([
    ["env_test_x", "test", false],
    ["env_development_x", "development", false],
    ["env_staging_x", "staging", false],
    ["env_live_x", "live", true],
    ["env_production_x", "production", true],
    ["garbage", "unknown", false],
  ] as const)("%s -> %s", (key, mode, delivers) => {
    expect(parseKeyMode(key)).toBe(mode);
    expect(deliversRealMail(parseKeyMode(key))).toBe(delivers);
  });
});

describe("loadConfig", () => {
  it("fails with a clear message when the key is missing", () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    expect(() => loadConfig({ ENVELLO_API_KEY: "  " })).toThrow(/ENVELLO_API_KEY is not set/);
  });

  it("defaults the base URL and honours the override", () => {
    expect(loadConfig({ ENVELLO_API_KEY: "env_test_x" }).baseUrl).toBe(DEFAULT_BASE_URL);
    expect(loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_BASE_URL: "http://localhost:3000/" }).baseUrl).toBe(
      "http://localhost:3000",
    );
  });

  it.each([
    ["https://api.example.test/", "https://api.example.test"],
    ["http://127.0.0.1:3000", "http://127.0.0.1:3000"],
    ["http://[::1]:3000", "http://[::1]:3000"],
    ["https://staging.example.test/api/", "https://staging.example.test/api"],
  ])("accepts base URL %s", (raw, expected) => {
    expect(loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_BASE_URL: raw }).baseUrl).toBe(expected);
  });

  it.each(["http://api.envello.dev", "http://localhost.evil.com", "ftp://api.envello.dev"])(
    "rejects base URL %s",
    (raw) => {
      expect(() => loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_BASE_URL: raw })).toThrow(ConfigError);
      expect(() => loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_BASE_URL: raw })).toThrow(/must use https/);
    },
  );

  it("rejects a base URL that is not a URL", () => {
    expect(() => loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_BASE_URL: "api.envello.dev" })).toThrow(
      /not a valid URL/,
    );
  });

  it("leaves the allowlists unset by default", () => {
    const config = loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_ALLOWED_FROM: "  " });
    expect(config.allowlist).toEqual({ from: undefined, recipients: undefined });
  });

  it("parses comma-separated allowlists, lowercased", () => {
    const config = loadConfig({
      ENVELLO_API_KEY: "env_test_x",
      ENVELLO_ALLOWED_FROM: "NoReply@Example.com, @Example.org",
      ENVELLO_ALLOWED_RECIPIENTS: "@customer.test,",
    });
    expect(config.allowlist).toEqual({ from: ["noreply@example.com", "@example.org"], recipients: ["@customer.test"] });
  });

  it.each(["example.com", "Name <a@example.com>", "@", "a@b@c.com", ","])("rejects allowlist entry %s", (raw) => {
    expect(() => loadConfig({ ENVELLO_API_KEY: "env_test_x", ENVELLO_ALLOWED_RECIPIENTS: raw })).toThrow(ConfigError);
  });
});
