// Local AI base: the only client for the local model. It talks to Ollama on this machine and nowhere else, so it is
// not a call to the outside and src/outbound.ts has no entry for it. Every answer is held to a JSON schema (Ollama's
// structured outputs) and checked again with zod before anyone saves it.
import { z } from "zod";
import { DEFAULT_LOCAL_AI_URL } from "./config.js";

export type Fetch = (input: URL | string, init?: RequestInit) => Promise<Response>;

export type LocalAiErrorCode = "NOT_LOCAL" | "HTTP" | "BAD_JSON" | "SCHEMA";

export class LocalAiError extends Error {
  constructor(
    readonly code: LocalAiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LocalAiError";
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The URL, parsed, when it names this machine over http(s); a LocalAiError NOT_LOCAL otherwise. */
export function assertLocalUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new LocalAiError("NOT_LOCAL", `not a URL: ${raw}`);
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || !LOCAL_HOSTS.has(url.hostname.toLowerCase())) {
    throw new LocalAiError("NOT_LOCAL", `the local model must be on this machine (localhost), not ${url.host || raw}`);
  }
  return url;
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type ChatJsonOptions<T> = {
  model: string;
  messages: ChatMessage[];
  schema: z.ZodType<T>;
  url?: string;
  fetch?: Fetch;
  /** The whole call, model load included. Default 5 minutes: a cold 9B load plus a short answer. */
  timeoutMs?: number;
};

/** The request body Ollama's /api/chat gets: one answer, no stream, unload 2 minutes after, no sampling noise. */
export function chatBody(model: string, messages: ChatMessage[], schema: z.ZodType): Record<string, unknown> {
  return { model, messages, stream: false, keep_alive: "2m", options: { temperature: 0 }, format: z.toJSONSchema(schema) };
}

/** The base the local-AI jobs (night summary, idea tags, release notes) call; none uses it yet. @public */
export async function chatJson<T>(opts: ChatJsonOptions<T>): Promise<T> {
  const base = assertLocalUrl(opts.url ?? DEFAULT_LOCAL_AI_URL);
  const doFetch = opts.fetch ?? fetch;
  const res = await doFetch(new URL("/api/chat", base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(chatBody(opts.model, opts.messages, opts.schema)),
    // A redirect could send the request off the machine: refuse it instead of following.
    redirect: "error",
    signal: AbortSignal.timeout(opts.timeoutMs ?? 5 * 60_000),
  });
  if (!res.ok) throw new LocalAiError("HTTP", `the local model answered ${res.status}`);
  const body = (await res.json().catch(() => null)) as { message?: { content?: unknown } } | null;
  const content = body?.message?.content;
  if (typeof content !== "string") throw new LocalAiError("BAD_JSON", "the local model's answer has no message content");
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new LocalAiError("BAD_JSON", "the local model's answer is not JSON");
  }
  const checked = opts.schema.safeParse(parsed);
  if (!checked.success) throw new LocalAiError("SCHEMA", `the local model's answer does not fit the schema: ${checked.error.message}`);
  return checked.data;
}
