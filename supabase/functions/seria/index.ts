// Edge Function: seria — zdania do trybu „Seria" (fiszki × struktura gramatyczna).
//
//  items  {lang, point, level, cards:[{w,t}]}  → gotowe zdania; brakujące układa AI, sprawdza kod i drugi model,
//                                               zapis w seria_items (wspólny dla wszystkich, klucz = słowo × struktura)
//  check  {lang, point, words, text}           → ocena wolnej odpowiedzi w scence końcowej
//  report {lang, point, w, t, kind, answer, round} → „bad": zdanie znika i powstanie nowe; „alt": AI sprawdza,
//                                               czy odpowiedź ucznia też jest poprawna, i dopisuje ją do zdania
//
// Prompty są tylko tutaj, żeby nikt z zewnątrz nie mógł zapisać czegokolwiek do wspólnych zdań.
// Autoryzacja: zalogowany użytkownik (JWT) albo x-job-token = admin_jobs.seria_token (audyt, przygotowanie na zapas).
// Deploy: verify_jwt=false (funkcja sprawdza token sama).
import { check, items, report } from "./core.ts"
import { CORS, credits, json, rest, userOf } from "./net.ts"

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS })
  try {
    const auth = req.headers.get("Authorization") || ""
    let job = false
    const tok = req.headers.get("x-job-token")
    if (tok) {
      const t = await rest("admin_jobs?select=value&key=eq.seria_token")
      job = !!t?.[0]?.value && t[0].value === tok
      if (!job) return json({ error: "forbidden" }, 403)
    }
    const uid = job ? null : await userOf(auth)
    if (!job && !uid) return json({ error: "no_auth" }, 401)
    const b = await req.json().catch(() => ({}))
    if (job && b.action === "credits") return json(await credits())
    if (b.action === "check") return await check(b, auth, job)
    if (b.action === "report") return await report(b, uid, auth)
    return await items(b, auth, job)
  } catch (e) {
    console.error("[seria]", String(e))
    return json({ error: /nieznana struktura/.test(String(e)) ? "bad_request" : "server" }, /nieznana struktura/.test(String(e)) ? 400 : 500)
  }
})
