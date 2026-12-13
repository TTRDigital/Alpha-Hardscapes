/**
 * The season-end ad page's form route (app/api/season-lead/route.ts): what counts as sent.
 *   npm test
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { signature } from "../lib/ttr-os-signed.ts";
import { POST } from "../app/api/season-lead/route.ts";

const realFetch = globalThis.fetch;
const realError = console.error;
const SECRET = "e".repeat(64);
let sent: { url: string; init: RequestInit }[] = [];
let logs: string[] = [];

/** Each destination answers with `answers[url part]`: a status, [status, json], or "net" for a network error. */
function destinations(answers: Record<string, number | "net" | [number, Record<string, unknown>]>) {
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), init });
    const key = Object.keys(answers).find((k) => String(url).includes(k));
    const a = key ? answers[key] : 404;
    if (a === "net") throw new TypeError("fetch failed");
    if (Array.isArray(a)) return new Response(JSON.stringify(a[1]), { status: a[0] });
    return new Response(null, { status: a });
  }) as typeof fetch;
}

function request() {
  const fd = new FormData();
  fd.set("fullName", "Pat Example");
  fd.set("email", "pat@example.com");
  fd.set("phone", "(555) 010-0199");
  fd.set("projectAddress", "1 Example St");
  return new Request("https://alphahardscapes.com/api/season-lead", { method: "POST", body: fd, headers: { "x-forwarded-for": "203.0.113.5", "user-agent": "Mozilla/5.0 test" } });
}

beforeEach(() => {
  sent = [];
  logs = [];
  console.error = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  delete process.env.GHL_SEASON_WEBHOOK_URL;
  delete process.env.TTR_FORM_SECRET;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  delete process.env.GHL_SEASON_WEBHOOK_URL;
  delete process.env.TTR_FORM_SECRET;
});

test("no form secret, TTR OS only: its 204 counts as sent, as before, and the send is unsigned", async () => {
  destinations({ "/api/site/form": 204 });
  const res = await POST(request());
  assert.equal(res.status, 200);
  assert.equal((sent[0].init.headers as Record<string, string>)["x-ttr-signature"], undefined);
});

test("no form secret: a 4xx from TTR OS no longer counts as sent", async () => {
  destinations({ "/api/site/form": 422 });
  const res = await POST(request());
  assert.equal(res.status, 502);
  assert.match(logs.join("\n"), /TTR OS answered 422/);
});

test("with the form secret: signed, and a lead TTR OS refused shows 'please call' when it is the only destination", async () => {
  process.env.TTR_FORM_SECRET = SECRET;
  destinations({ "/api/site/form": [200, { ok: false, outcome: "refused", reason: "rate_limit" }] });
  const res = await POST(request());
  assert.equal(res.status, 502);
  const raw = String(sent[0].init.body);
  assert.equal((sent[0].init.headers as Record<string, string>)["x-ttr-signature"], signature(raw, SECRET));
  assert.equal(new URLSearchParams(raw).get("ttr_ip"), "203.0.113.5");
  const log = logs.join("\n");
  assert.match(log, /reason rate_limit/);
  assert.doesNotMatch(log, /Pat|pat@example|0199|Example St/, "no visitor details in the log");
});

test("with the form secret: TTR OS's ok=true is sent; an empty 204 is not", async () => {
  process.env.TTR_FORM_SECRET = SECRET;
  destinations({ "/api/site/form": [200, { ok: true, outcome: "lead", reason: null }] });
  assert.equal((await POST(request())).status, 200);
  sent = [];
  destinations({ "/api/site/form": 204 });
  assert.equal((await POST(request())).status, 502);
});

test("the GoHighLevel copy still makes it sent when TTR OS refuses", async () => {
  process.env.TTR_FORM_SECRET = SECRET;
  process.env.GHL_SEASON_WEBHOOK_URL = "https://ghl.invalid/test";
  destinations({ "ghl.invalid": 200, "/api/site/form": [401, { ok: false, outcome: "refused", reason: "signature" }] });
  assert.equal((await POST(request())).status, 200);
  assert.match(logs.join("\n"), /401 \(outcome refused, reason signature\)/);
});
