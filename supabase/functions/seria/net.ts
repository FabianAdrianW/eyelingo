// Połączenia Serii: baza, model językowy, limity, analityka.
import { loose } from "./lib.ts"
const SB = Deno.env.get("SUPABASE_URL")!
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || ""
const KEY = Deno.env.get("OPENROUTER_KEY") || ""

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-job-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}
export const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } })

const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" }
export async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers || {}) } })
  if (!r.ok) throw new Error(`rest ${path.split("?")[0]} ${r.status} ${(await r.text()).slice(0, 200)}`)
  const t = await r.text()
  return t ? JSON.parse(t) : null
}

// ── Model ──
// Rola "make" układa zdania (ai_models: seria), "read" je sprawdza i ocenia ucznia (ai_models: seria_check).
type Role = "make" | "read"
const picked = new Map<Role, { at: number; v: string[] }>()
async function models(role: Role): Promise<string[]> {
  const c = picked.get(role)
  if (c && Date.now() - c.at < 60_000) return c.v
  let v = role === "make" ? ["google/gemini-3.7-flash", "google/gemini-3.5-flash"] : ["google/gemini-3.7-flash", "google/gemini-3.5-flash-lite"]
  try {
    const a = await rest(`ai_models?select=primary_model,fallback_model&function_key=eq.${role === "make" ? "seria" : "seria_check"}`)
    if (a?.[0]) v = [a[0].primary_model, a[0].fallback_model].filter(Boolean)
  } catch (_e) { /* zostają modele z kodu */ }
  picked.set(role, { at: Date.now(), v })
  return v
}
export async function credits(): Promise<unknown> {
  const r = await fetch("https://openrouter.ai/api/v1/credits", { headers: { Authorization: `Bearer ${KEY}` } })
  return await r.json()
}
export type Use = { cost: number; calls: number; model: string; err?: string; http?: number; tok?: number[]; only?: { make?: string; read?: string; effort?: Partial<Record<Role, string>> } }
export async function llm(role: Role, system: string, user: string, max: number, use: Use): Promise<any> {
  let last = ""
  for (const model of use.only?.[role] ? [use.only[role]!] : await models(role)) {
    use.calls++
    try {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", "HTTP-Referer": "https://eyelingo.app", "X-Title": "Eyelingo Seria" },
        body: JSON.stringify({
          model, temperature: role === "make" ? 0.4 : 0, max_tokens: max, response_format: { type: "json_object" }, reasoning: { effort: use.only?.effort?.[role] || "low" },
          messages: [{ role: "system", content: system }, { role: "user", content: user }], usage: { include: true },
        }),
        signal: AbortSignal.timeout(60_000),
      })
      const j = await r.json()
      use.model = model; use.http = r.status
      if (typeof j?.usage?.cost === "number") use.cost += j.usage.cost
      use.tok = [(use.tok?.[0] || 0) + (j?.usage?.prompt_tokens || 0), (use.tok?.[1] || 0) + (j?.usage?.completion_tokens || 0)]
      const txt = j?.choices?.[0]?.message?.content
      if (txt) return loose(String(txt))
      last = `${r.status} ${String(j?.error?.message || "pusta odpowiedź").slice(0, 160)}`
      if (r.status === 401 || r.status === 402) break // konto, nie model
    } catch (e) { last = String(e).slice(0, 160) }
  }
  use.err = last
  throw new Error("llm: " + last)
}

export async function userOf(auth: string): Promise<string | null> {
  if (!auth) return null
  const r = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } })
  if (!r.ok) return null
  return (await r.json())?.id || null
}
export async function quota(kind: string, auth: string): Promise<boolean> {
  try {
    const r = await fetch(`${SB}/rest/v1/rpc/consume_quota`, { method: "POST", headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify({ p_kind: kind }) })
    if (!r.ok) return false
    return (await r.json())?.allowed === true
  } catch (_e) { return false }
}
export function later(p: Promise<unknown>) {
  const q = p.catch((e) => console.error("[seria]", String(e)))
  // @ts-ignore EdgeRuntime istnieje w Supabase
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(q)
}
export function track(auth: string, surface: string, use: Use, kind: string, t0: number, extra: Record<string, unknown> = {}) {
  const props = { kind, model: use.model, status: use.err ? "error" : "ok", http: use.err ? use.http : null, cost_usd: use.cost || null, calls: use.calls, latency_ms: Date.now() - t0, ...extra }
  later(fetch(`${SB}/rest/v1/rpc/track_events`, { method: "POST", headers: { apikey: ANON, Authorization: auth || `Bearer ${ANON}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_batch: [{ event: "ai_call", surface, props }] }) }))
}
