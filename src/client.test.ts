import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { createClient, type FetchLike } from "./client.js";

const packageJson = createRequire(import.meta.url)("../package.json") as { version: string };

describe("User-Agent", () => {
  it("identifies the MCP server and its package version on every request", async () => {
    const seen: RequestInit[] = [];
    const fakeFetch: FetchLike = async (_url, init) => {
      seen.push(init);
      return new Response(JSON.stringify({ domains: [], limit: 1 }), { status: 200 });
    };
    const client = createClient({ apiKey: "env_test_abc", baseUrl: "https://api.test", fetch: fakeFetch });

    await client.listDomains();
    await client.sendEmail({ from: "a@example.com", to: "b@example.com", subject: "Hi", text: "Hi" }, "key-1");

    expect(seen).toHaveLength(2);
    for (const init of seen) {
      const headers = init.headers as Record<string, string>;
      expect(headers["User-Agent"]).toBe(`envello-mcp/${packageJson.version}`);
    }
  });
});
