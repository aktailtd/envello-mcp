#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createClient } from "./client.js";
import { loadConfig } from "./config.js";
import { describeMode } from "./results.js";
import { createServer, SERVER_VERSION } from "./server.js";

// stdout carries the MCP protocol, so every diagnostic goes to stderr.
// The API key is never printed.
async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const client = createClient({ apiKey: config.apiKey, baseUrl: config.baseUrl });
  const server = createServer(client, config.mode, config.allowlist);
  await server.connect(new StdioServerTransport());
  console.error(`envello-mcp ${SERVER_VERSION} ready. API: ${config.baseUrl}. Key mode: ${describeMode(config.mode)}.`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`envello-mcp: ${message}`);
  process.exit(1);
});
