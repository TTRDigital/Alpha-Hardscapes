// Lead form of the ad pages (outdoor. season-end page and go., Kia, Nov 6-8). Sends each request to TTR OS (the client's Leads page) and to the GoHighLevel
// inbound webhook (GHL_SEASON_WEBHOOK_URL in Vercel, set by a person, never in the page), so a lead is never lost to one side being down. The visitor
// gets a thank-you when either side took it. Never blocks on one side failing; each call gives up after 5 seconds.
// With TTR_FORM_SECRET set, TTR OS goes first and answers (TTR-5054): only its clear "not a customer" (a sales pitch) keeps a request from GoHighLevel.
// Anything else goes on: a lead, a refusal, an error, no answer in time. Without the secret TTR OS can't answer, so both are sent at the same moment.
import { createHmac } from "node:crypto";

const SITE_KEY = process.env.NEXT_PUBLIC_TTR_SITE_KEY || "8ntBK6QgvLkKLHNYnBTF8Q";
const OS_URL = process.env.TTR_OS_URL || "https://portal.ttrdigitalmarketing.com";
const ORIGIN = "https://alphahardscapes.com";
type Answer = { kept: boolean; pitch: boolean; wrongSecret: boolean; said: string };

// One send to TTR OS. Signed with the client's form secret (the contract on TTR-4129, checked in TTR OS's lib/connectors/form-guard.ts) it answers JSON
// { ok, outcome, reason }; unsigned it always answers an empty 204, whatever it did with the request. `said` is for the log: never the visitor's details.
async function tellTtrOs(fields: URLSearchParams, headers: Record<string, string>, visitorIp: string, secret = ""): Promise<Answer> {
  const none = { kept: false, pitch: false, wrongSecret: false };
  try {
    const p = new URLSearchParams(fields), signed: Record<string, string> = {};
    if (secret) { p.set("ttr_bot", "unknown"); p.set("ttr_ip", visitorIp); p.set("ttr_ts", String(Date.now())); } // no BotID on these pages
    const body = p.toString();
    if (secret) signed["x-ttr-signature"] = createHmac("sha256", secret).update(body, "utf8").digest("hex");
    const r = await fetch(`${OS_URL}/api/site/form`, { method: "POST", headers: { ...headers, ...signed }, body, signal: AbortSignal.timeout(5000) });
    if (!secret) return { ...none, kept: r.ok, said: `unsigned send, ${r.status}` };
    const j = (await r.json().catch(() => null)) as { ok?: unknown; outcome?: unknown; reason?: unknown } | null;
    const kept = r.status === 200 && j?.ok === true;
    const words = [j?.outcome, j?.reason].filter((w) => typeof w === "string" && /^[a-z_]{1,40}$/.test(w));
    return { kept, pitch: kept && j?.outcome === "not_customer", wrongSecret: r.status === 401, said: [r.status, ...words].join(" ") };
  } catch (e) { return { ...none, said: `no answer (${(e as Error)?.name || "error"})` }; }
}

const clean = (v: FormDataEntryValue | null, n: number) => String(v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, n);

export async function POST(req: Request) {
  let form: FormData;
  try { form = await req.formData(); } catch { return Response.json({ ok: false, error: "Bad request." }, { status: 400 }); }
  if (clean(form.get("website"), 50)) return Response.json({ ok: true }); // honeypot: a person never fills this
  const name = clean(form.get("fullName"), 120), email = clean(form.get("email"), 160), phone = clean(form.get("phone"), 40), address = clean(form.get("projectAddress"), 240);
  const source = clean(form.get("source"), 80) || "Google Ads - Season End 2026";
  const page = clean(form.get("page"), 20) === "go" ? "go" : "outdoor";
  const path = page === "go" ? "/go/" : "/patios-walkways/";
  const campaign = page === "go" ? "go-landing" : "season-end-2026";
  // The visitor's real landing URL (keeps gclid and utm_*), sent by the page. Only the pages' own hosts are accepted.
  let landing = `${ORIGIN}${path}?utm_source=google&utm_medium=cpc&utm_campaign=${campaign}`, lpath = path;
  try {
    const u = new URL(clean(form.get("landingUrl"), 1500));
    if (u.protocol === "https:" && /(^|\.)alphahardscapes\.com$|\.vercel\.app$/.test(u.hostname)) { landing = u.toString(); lpath = u.pathname; }
  } catch { /* keep the default */ }
  const ref = clean(form.get("referrer"), 500) || req.headers.get("referer") || "";
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || digits.length < 10) return Response.json({ ok: false, error: "Please check your name, email and phone." }, { status: 400 });
  const ua = req.headers.get("user-agent") || "", ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  // The label goes in its own field: TTR OS reads f_message to spot pitches, and "Google Ads" there would make a customer look like one.
  const os = new URLSearchParams({ k: SITE_KEY, p: lpath, r: ref, u: landing, f_name: name, f_phone: phone, f_email: email, f_message: `Quote request from the ad page.${address ? ` Project address: ${address}` : ""}`, f_ad_form: source });
  const osHeaders = { "content-type": "application/x-www-form-urlencoded", "user-agent": ua || "Mozilla/5.0 (alphahardscapes.com form)", "x-forwarded-for": ip, origin: ORIGIN };
  const secret = (process.env.TTR_FORM_SECRET || "").trim();
  const answer = secret ? await tellTtrOs(os, osHeaders, ip, secret) : null;
  if (answer?.pitch) {
    console.log(`[season-lead] ${page}: TTR OS: ${answer.said}; kept from GoHighLevel`);
    return Response.json({ ok: true });
  }
  const tasks: Promise<boolean>[] = [];
  const hook = process.env.GHL_SEASON_WEBHOOK_URL;
  if (hook && /^https:\/\//.test(hook)) {
    tasks.push(fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(5000), body: JSON.stringify({ fullName: name, email, phone, projectAddress: address, source, page }) }).then((r) => r.ok).catch(() => false));
  }
  const hooked = tasks.length > 0;
  // No secret, or one TTR OS doesn't know (it kept nothing then): the plain send, so the request is on the Leads page too.
  const plain = !answer || answer.wrongSecret ? tellTtrOs(os, osHeaders, ip) : null;
  if (plain) tasks.push(plain.then((a) => a.kept));
  const done = await Promise.all(tasks);
  const taken = !!answer?.kept || done.some(Boolean);
  const said = [answer?.said, (await plain)?.said].filter(Boolean).join(", then ");
  const line = `[season-lead] ${page}: TTR OS: ${said}; GoHighLevel: ${!hooked ? "not set" : done[0] ? "sent" : "failed"}`;
  if (done.every(Boolean) && hooked && (!answer || answer.kept)) console.log(line); else console.error(line);
  if (!taken) return Response.json({ ok: false, error: "We could not send that. Please call (472) 203-3284." }, { status: 502 });
  return Response.json({ ok: true });
}
