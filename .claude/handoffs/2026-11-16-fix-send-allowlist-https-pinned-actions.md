# fix/send-allowlist-https-pinned-actions

## Goal
Close T17 (`send_email` had no sender or recipient allowlist, so prompt-injected content could make an agent mail anyone from a verified domain on a live key), T18 (plain-http base URL accepted with the API key attached) and T19 (unpinned actions and `npm@latest` in a publish job with `id-token: write`).

## What changed
- `src/allowlist.ts` (new): address extraction, `@domain`/exact matching, `checkSendAllowed()`. Pure, no I/O.
- `src/config.ts`: parses `ENVELLO_ALLOWED_FROM` and `ENVELLO_ALLOWED_RECIPIENTS`, validates entries at startup; `normalizeBaseUrl()` enforces https (http only on loopback).
- `src/server.ts`: `send_email` checks the allowlist before `client.sendEmail`; `createServer` takes an optional third `allowlist` arg.
- `src/index.ts`: passes `config.allowlist` through.
- `src/allowlist.test.ts` (new), `src/server.test.ts`: matching, bypass attempts, wiring (no API call on refusal), URL rule, config parsing.
- `README.md`: documents both vars, the https rule, and recommends a `sending_access` key.
- `.github/workflows/publish.yml`: actions pinned to commit SHAs, npm `11.21.1`.

## Decisions
- `from` checks `ENVELLO_ALLOWED_FROM`; `to`/`cc`/`bcc` check `ENVELLO_ALLOWED_RECIPIENTS`; `reply_to` must be on either list once any list is set. Checking `reply_to` against only one list would leave it open in a single-list config, and it is a phishing vector.
- Address parsing fails closed: one bare address, or `Name <addr>` with no `@` in the name. Commas, extra brackets, whitespace and multiple `@` are refused, so `a@ok.com, evil@bad.com` and `ok@ok.com <evil@bad.com>` can't slip through if the API parses more leniently.
- `@domain` is an exact domain match, no subdomains. Bad entries (`example.com`, `Name <a@b>`) throw `ConfigError` at startup instead of silently matching nothing.
- Base URL keeps its path (requests are `${baseUrl}${path}`), drops query, hash and userinfo.
- `pnpm/action-setup` pinned to v4.3.0 (`b906aff`), what `@v4` resolved to on 2026-11-16. npm `11.21.1` is the newest 11.x older than two weeks.

## State
Done and committed locally. Not pushed: `Bergblumestudio/envello-mcp` doesn't exist on GitHub, so there is no PR. Not released.

## Verify
`pnpm install --frozen-lockfile && pnpm test && pnpm typecheck && pnpm build`. Expect 64 tests passing. Manual: start with `ENVELLO_ALLOWED_RECIPIENTS=@yourdomain.com` and ask the agent to mail an outside address; the tool returns "Send refused by this server's allowlist" and nothing hits the API.

## Gotchas
- A display name containing `@` (`"support@acme" <a@acme.com>`) is refused on purpose.
- Breaking for anyone with a non-loopback `http://` `ENVELLO_BASE_URL`.
- Still floating in the workflow, out of scope: `pnpm version: 10`, `node-version: 22`.
- The allowlist only guards this MCP server. The key itself can still send anywhere if it leaks; use a sending-only key and scope it.
