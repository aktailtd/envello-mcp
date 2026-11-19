import { ALLOWED_FROM_ENV, ALLOWED_RECIPIENTS_ENV, type SendAllowlist } from "./allowlist.js";
import { type KeyMode, parseKeyMode } from "./client.js";

export const API_KEY_ENV = "ENVELLO_API_KEY";
export const BASE_URL_ENV = "ENVELLO_BASE_URL";
export const DEFAULT_BASE_URL = "https://api.envello.dev";

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const ALLOWLIST_ADDRESS_ENTRY = /^[^@\s,;<>"]+@[^@\s,;<>"]+$/;
const ALLOWLIST_DOMAIN_ENTRY = /^@[^@\s,;<>"]+$/;

export interface Config {
  apiKey: string;
  baseUrl: string;
  mode: KeyMode;
  allowlist: SendAllowlist;
}

export class ConfigError extends Error {}

/**
 * Every request carries the API key as a bearer token, so plain http is only
 * accepted on a loopback host for local dev. Same rule as envello-cli, except
 * the path is kept because requests are built as `${baseUrl}${path}`.
 */
export function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${BASE_URL_ENV} is not a valid URL: ${raw}`);
  }
  const isLoopback = LOOPBACK_HOSTS.includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw new ConfigError(`${BASE_URL_ENV} must use https (http is only allowed for localhost, 127.0.0.1 and [::1]).`);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** Unset or blank means no restriction. A set value with a bad entry fails startup rather than matching nothing. */
function parseAllowlist(envName: string, raw: string | undefined): string[] | undefined {
  if (!raw?.trim()) return undefined;
  const entries = raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new ConfigError(`${envName} has no entries. Unset it, or list addresses or @domains separated by commas.`);
  }
  for (const entry of entries) {
    if (!ALLOWLIST_ADDRESS_ENTRY.test(entry) && !ALLOWLIST_DOMAIN_ENTRY.test(entry)) {
      throw new ConfigError(`${envName} entry "${entry}" must be an address (a@example.com) or a domain (@example.com).`);
    }
  }
  return entries;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const apiKey = env[API_KEY_ENV]?.trim();
  if (!apiKey) {
    throw new ConfigError(
      `${API_KEY_ENV} is not set. Create an API key in the Envello dashboard and pass it in the MCP server's env. Start with an env_test_ key.`,
    );
  }
  const baseUrl = normalizeBaseUrl(env[BASE_URL_ENV]?.trim() || DEFAULT_BASE_URL);
  const allowlist: SendAllowlist = {
    from: parseAllowlist(ALLOWED_FROM_ENV, env[ALLOWED_FROM_ENV]),
    recipients: parseAllowlist(ALLOWED_RECIPIENTS_ENV, env[ALLOWED_RECIPIENTS_ENV]),
  };
  return { apiKey, baseUrl, mode: parseKeyMode(apiKey), allowlist };
}
