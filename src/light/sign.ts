// Plania Light: how a sync is signed. Light's POST /api/sync checks x-plania-timestamp (13-digit milliseconds, within
// 5 minutes, newer than the last one it accepted) and x-plania-signature, the hex HMAC-SHA256 of
// `${timestamp}.${rawBody}` with PLANIA_LIGHT_SECRET. The secret is Light's own: never another of Plania's.
import { createHmac } from "node:crypto";

const TIMESTAMP_HEADER = "x-plania-timestamp";
const SIGNATURE_HEADER = "x-plania-signature";

export function signBody(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

/** The headers of one signed POST. The timestamp is this process's clock: Light compares it with its own. */
export function signedHeaders(secret: string, rawBody: string, at: Date): Record<string, string> {
  const timestamp = String(at.getTime()).padStart(13, "0");
  return {
    "content-type": "application/json",
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: signBody(secret, timestamp, rawBody),
  };
}

export type LightConfig = { url: string; secret: string };

/**
 * PLANIA_LIGHT_URL and PLANIA_LIGHT_SECRET, or null (light-sync off). The URL must be https (http only for a
 * localhost Light under development); the secret at least 32 characters, and not one Plania uses for anything else.
 */
export function lightConfig(env: NodeJS.ProcessEnv = process.env): LightConfig | { error: string } | null {
  const url = env.PLANIA_LIGHT_URL?.trim() ?? "";
  const secret = env.PLANIA_LIGHT_SECRET?.trim() ?? "";
  if (!url && !secret) return null;
  if (!url || !secret) return { error: "PLANIA_LIGHT_URL and PLANIA_LIGHT_SECRET are both needed" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { error: "PLANIA_LIGHT_URL is not a URL" };
  }
  const local = /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(parsed.hostname);
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) return { error: "PLANIA_LIGHT_URL must be https" };
  if (secret.length < 32) return { error: "PLANIA_LIGHT_SECRET must be at least 32 characters" };
  const reused = ["SESSION_SECRET", "MCP_BEARER_TOKEN", "MCP_READ_TOKEN", "PLANIA_CI_TOKEN", "PLANIA_RUNNER_TOKEN", "PLANIA_BRIEF_TOKEN", "GITHUB_TOKEN", "VERCEL_TOKEN", "PLANIA_VAPID_PRIVATE"].find((k) => env[k]?.trim() === secret);
  if (reused) return { error: `PLANIA_LIGHT_SECRET is the same value as ${reused}: give Light a secret of its own` };
  return { url: url.replace(/\/+$/, ""), secret };
}

export const isLightConfig = (c: ReturnType<typeof lightConfig>): c is LightConfig => !!c && !("error" in c);
