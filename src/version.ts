import { createRequire } from "node:module";

// Read from package.json so scripts/release.sh's version bump is the only place a version changes.
const packageJson: unknown = createRequire(import.meta.url)("../package.json");

export const PACKAGE_VERSION: string =
  typeof packageJson === "object" && packageJson !== null && "version" in packageJson && typeof packageJson.version === "string"
    ? packageJson.version
    : "0.0.0";

/** Sent on every API request so Envello can tell MCP traffic from SDK and curl traffic. */
export const USER_AGENT = `envello-mcp/${PACKAGE_VERSION}`;
