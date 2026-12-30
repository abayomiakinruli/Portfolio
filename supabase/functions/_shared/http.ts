// Shared by all functions: origins, input checks, request limits, database calls.

import { DEFAULT_ORIGINS, DEFAULT_SITE_URL } from "./site.ts"; // written from config.js

export const SITE_URL = (Deno.env.get("SITE_URL") || DEFAULT_SITE_URL).replace(/\/*$/, "/");
const allowedOrigins = new Set(
  (Deno.env.get("ALLOWED_ORIGINS") || DEFAULT_ORIGINS).split(",").map((o) => o.trim()).filter(Boolean),
);

// An error whose code is safe to show to the visitor's browser
export class PublicError extends Error {
  constructor(public status: number, public code: string, public fields?: Record<string, string>) {
    super(code);
  }
}

function headers(origin: string | null): HeadersInit {
  return {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    ...(origin && allowedOrigins.has(origin)
      ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "content-type, apikey, authorization",
        "Access-Control-Max-Age": "86400",
      }
      : {}),
  };
}

// Wraps a function: CORS, POST only, a size limit, JSON in and out, and errors
// that never reveal internal details.
export function serve(maxBytes: number, handle: (body: Record<string, unknown>, req: Request) => Promise<unknown>) {
  Deno.serve(async (req) => {
    const origin = req.headers.get("origin");
    const reply = (status: number, data: unknown) =>
      new Response(status === 204 ? null : JSON.stringify(data), { status, headers: headers(origin) });
    try {
      if (!origin || !allowedOrigins.has(origin)) return reply(403, { error: "origin_not_allowed" });
      if (req.method === "OPTIONS") return reply(204, null);
      if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
      return reply(200, await handle(await readJson(req, maxBytes), req));
    } catch (e) {
      if (e instanceof PublicError) return reply(e.status, { error: e.code, fields: e.fields });
      console.error(e instanceof Error ? `${e.name}: ${e.message}` : "Unknown error");
      return reply(500, { error: "server_error" });
    }
  });
}

async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req.body ?? []) {
    size += chunk.length;
    if (size > maxBytes) throw new PublicError(413, "too_large");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(await new Blob(chunks as BlobPart[]).text());
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch { /* falls through */ }
  throw new PublicError(400, "bad_request");
}

// Plain text only: trims it and removes control characters (keeps line breaks)
export function text(value: unknown): string {
  // deno-lint-ignore no-control-regex
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim() : "";
}

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// "+234 801 234 5678" -> "+2348012345678". Compare with PHONE afterwards.
export const phone = (value: unknown) => text(value).replace(/[\s().-]/g, "");
export const PHONE = /^\+?\d{7,15}$/;

// "example.com" -> "https://example.com"; anything that isn't a web address -> ""
export function webAddress(value: string): string {
  if (!value || /\s/.test(value)) return "";
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[^/]+\.[^/]+:\d/.test(value) ? value : `https://${value}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") && url.href.length <= 300 ? url.href : "";
  } catch {
    return "";
  }
}

// ---------- Database ----------
function secretKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (keys) {
    const parsed = JSON.parse(keys) as Record<string, string>;
    const key = parsed.default ?? Object.values(parsed)[0];
    if (key) return key;
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"); // projects still on the older keys
  if (legacy) return legacy;
  throw new Error("No Supabase secret key is available");
}

export async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const key = secretKey();
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: key,
      ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}), // older keys are JWTs
    },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.text();
  if (!res.ok) {
    const code = (() => { try { return JSON.parse(body).code; } catch { return ""; } })();
    if (code === "42501" && /does not match/.test(body)) throw new PublicError(403, "conversation_not_found");
    throw new Error(`Database call ${name} failed (${res.status} ${code})`);
  }
  return (body ? JSON.parse(body) : null) as T;
}

// ---------- Hashes and limits ----------
const encode = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

// A keyed hash, so stored values can't be turned back into an address by guessing
async function keyedHash(value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encode(`lazybox:${secretKey()}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, encode(value))).slice(0, 32);
}
export const sha256 = async (value: string) => hex(await crypto.subtle.digest("SHA-256", encode(value)));

function clientAddress(req: Request): string {
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
}

// Same visitor, same month -> same value. A new month gives a new value.
export function visitorHash(req: Request): Promise<string> {
  const month = new Date().toISOString().slice(0, 7);
  return keyedHash(`visitor|${month}|${clientAddress(req)}|${req.headers.get("user-agent") ?? ""}`);
}

// The secret in a visitor's private meeting link. Worked out from the server's key, so it
// isn't stored anywhere and later emails can still include it. The version goes up when the
// meeting is moved, cancelled or declined, which ends the links that were sent before.
export const meetingToken = (m: { id: string; link_version: number }) => keyedHash(`meeting|${m.id}|${m.link_version}`);
export function sameText(a: string, b: string): boolean { // takes equally long for any wrong value
  let difference = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) difference |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return difference === 0;
}

// rules: [requests allowed, window in seconds]
export async function limit(req: Request, name: string, rules: [number, number][]): Promise<void> {
  const who = await keyedHash(`limit|${clientAddress(req)}`);
  for (const [max, seconds] of rules) {
    const ok = await rpc<boolean>("within_limit", { p_key: `${name}:${seconds}:${who}`, p_limit: max, p_window_seconds: seconds });
    if (!ok) throw new PublicError(429, "too_many_requests");
  }
}

export async function limitWholeSite(name: string, max: number, code = "assistant_unavailable"): Promise<void> {
  if (!(await rpc<boolean>("within_limit", { p_key: `${name}:site`, p_limit: max, p_window_seconds: 86400 }))) {
    throw new PublicError(503, code);
  }
}
