import { type KeyMode, parseKeyMode } from "./client.js";

export const API_KEY_ENV = "ENVELLO_API_KEY";
export const BASE_URL_ENV = "ENVELLO_BASE_URL";
export const DEFAULT_BASE_URL = "https://api.envello.dev";

export interface Config {
  apiKey: string;
  baseUrl: string;
  mode: KeyMode;
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const apiKey = env[API_KEY_ENV]?.trim();
  if (!apiKey) {
    throw new ConfigError(
      `${API_KEY_ENV} is not set. Create an API key in the Envello dashboard and pass it in the MCP server's env. Start with an env_test_ key.`,
    );
  }
  const baseUrl = (env[BASE_URL_ENV]?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return { apiKey, baseUrl, mode: parseKeyMode(apiKey) };
}
