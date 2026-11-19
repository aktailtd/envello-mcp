# Handoff: User-Agent on every API request

## Goal
Count agent traffic. The MCP server sent no `User-Agent`, so Envello's API could not tell MCP requests from curl.

## What changed
- `src/version.ts` (new): `PACKAGE_VERSION` read from `package.json`, and `USER_AGENT` = `envello-mcp/<version>`.
- `src/client.ts`: sends `User-Agent` on every request.
- `src/client.test.ts` (new): asserts the header on a GET and a POST against the real package version.

## Decisions
- Format `envello-mcp/<version>` because the API's `parseEnvelloSdk` (`apps/api/src/modules/api-request-logs/user-agent.ts` in the monorepo) keeps only `envello-<name>/<version>` and drops everything else. No API change is needed.
- Not configurable. A caller-supplied suffix would defeat the count and nobody asked for one.
- `src/server.ts` still has its own `package.json` read for `SERVER_VERSION`. Left alone on purpose: PR 1 (allowlists) edits `server.ts` and `index.ts`, and this PR stays conflict-free by touching neither. After PR 1 merges, point `SERVER_VERSION` at `PACKAGE_VERSION` and delete the duplicate read.
- Test lives in a new file for the same reason (PR 1 adds 80 lines to `server.test.ts`).

## State
Done. `pnpm typecheck`, `pnpm test` (24 pass) and `pnpm build` are clean. Not verified against the live API: no request has been sent with a real key, so the row in the request log is unconfirmed.

## Verify
`pnpm test`. After release: send one email through the MCP server with an `env_test_` key and check the request log shows `envello-mcp/<version>`.

## Gotchas
- The API regex only allows lowercase letters in the name part (`envello-[a-z]+`). A name with a digit or a second hyphen would be silently dropped.
