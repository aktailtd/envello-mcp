# Handoff: repository URL points at aktailtd/envello-mcp

## Goal
Dee created the GitHub repo as `aktailtd/envello-mcp` and chose to keep it there (not `Bergblumestudio`, where the SDKs live). Make the package metadata match.

## What changed
- `package.json`: `repository.url` now `git+https://github.com/aktailtd/envello-mcp.git`.

## Decisions
- Org is `aktailtd`, decided by Dee on 2026-11-19. The older handoff (2026-11-16) names `Bergblumestudio`; it is left as written.
- Local `origin` was re-pointed to `git@github-aktai:aktailtd/envello-mcp.git`. `master` and the allowlist branch were pushed as new branches. Nothing was force-pushed.

## State
Done. Not released. Remaining before 0.1.0:
1. Merge PR 1 (send allowlists, https base URL, pinned actions).
2. Dee: set the default branch to `master` and delete `main` (it only holds GitHub's auto README).
3. Dee: make the repo public before registry listings. npm provenance and registry listings need a public source repo (not checked per registry).
4. Add a `User-Agent` header in `src/client.ts` so agent traffic can be counted.
5. One real send with an `env_test_` key through Claude Code.
6. Dee: npm trusted publisher for `@envello/mcp` naming `aktailtd/envello-mcp` and `publish.yml`, then `scripts/release.sh 0.1.0`.

## Verify
`node -p "require('./package.json').repository.url"` prints the aktailtd URL. `pnpm test` was not re-run for this change (metadata only).

## Gotchas
- npm trusted publishing matches on org and repo name. A publisher set up for `Bergblumestudio/envello-mcp` will not work.
