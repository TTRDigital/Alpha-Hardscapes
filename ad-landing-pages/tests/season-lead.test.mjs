// The ad pages' lead form: TTR OS answers first, and only its clear "not a customer" keeps a request from GoHighLevel (TTR-5054).
// Nothing is sent: fetch is replaced by a stand-in for both sides. The TTR OS one follows its own rules (lib/connectors/http.ts and form-guard.ts).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { POST } from "../api/season-lead.ts";

const SECRET = "a".repeat(64), HOOK = "https://hooks.example/alpha";
const real = { fetch: globalThis.fetch, timeout: AbortSignal.timeout, log: console.log, error: console.error };
let calls, logs, waits, osAnswer, ghlAnswer, gate;

/** A side that never answers: it ends only when the form gives up. */
const silent = (init) => new Promise((_, no) => {
  const gone = () => no(new DOMException("timed out", "TimeoutError"));
  if (init.signal.aborted) gone(); else init.signal.addEventListener("abort", gone);
});
/** TTR OS: a signed send is checked (exact body, within 5 minutes) and answered in JSON; an unsigned one gets an empty 204 whatever happened. */
function ttrOs(init, verdict) {
  const sig = init.headers["x-ttr-signature"], body = String(init.body), p = new URLSearchParams(body);
  if (!sig) return new Response(null, { status: 204 });
  const good = sig === createHmac("sha256", SECRET).update(body, "utf8").digest("hex") && Math.abs(Date.now() - Number(p.get("ttr_ts"))) < 300_000;
  return good ? Response.json(verdict) : Response.json({ ok: false, outcome: "refused", reason: "signature" }, { status: 401 });
}
const LEAD = { ok: true, outcome: "lead", reason: null }, PITCH = { ok: true, outcome: "not_customer", reason: null };

beforeEach(() => {
  calls = []; logs = []; waits = []; gate = null;
  osAnswer = (init) => ttrOs(init, LEAD);
  ghlAnswer = () => new Response("{}", { status: 200 });
  process.env.TTR_FORM_SECRET = SECRET; process.env.GHL_SEASON_WEBHOOK_URL = HOOK;
  AbortSignal.timeout = (ms) => { waits.push(ms); const c = new AbortController(); setTimeout(() => c.abort(), 30); return c.signal; };
  console.log = (m) => logs.push(["log", m]); console.error = (m) => logs.push(["error", m]);
  globalThis.fetch = async (url, init) => {
    const to = String(url) === HOOK ? "ghl" : "os";
    calls.push({ to, url: String(url), headers: init.headers, body: String(init.body), signed: !!init.headers["x-ttr-signature"] });
    if (to === "os" && gate) await gate;
    return to === "ghl" ? ghlAnswer(init) : osAnswer(init);
  };
});
afterEach(() => { globalThis.fetch = real.fetch; AbortSignal.timeout = real.timeout; console.log = real.log; console.error = real.error; });

const VISITOR = { fullName: "Karen Doyle", email: "karen.doyle@example.com", phone: "(203) 555-0142", projectAddress: "14 Elm St, Hamden" };
async function send(over = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...VISITOR, website: "", source: "Google Ads - Season End 2026", page: "outdoor", landingUrl: "https://outdoor.alphahardscapes.com/?gclid=Test_Click_123", referrer: "", ...over })) fd.append(k, v);
  const r = await POST(new Request("https://outdoor.alphahardscapes.com/api/season-lead", { method: "POST", body: fd, headers: { "user-agent": "Mozilla/5.0 (test)", "x-forwarded-for": "203.0.113.9, 10.0.0.1" } }));
  return { status: r.status, json: await r.json() };
}
const sentTo = () => calls.map((c) => (c.to === "ghl" ? "ghl" : c.signed ? "os signed" : "os plain"));
const THANKS = { status: 200, json: { ok: true } };
/** One line in the log for each request, and never the visitor's details, the secret or the webhook's address. */
function logged(level, words) {
  assert.equal(logs.length, 1, "one line"); assert.equal(logs[0][0], level); assert.match(logs[0][1], words);
  for (const v of ["Karen", "karen.doyle", "555", "Elm", "203.0.113.9", "Test_Click", SECRET, "hooks.example"]) assert.ok(!logs[0][1].includes(v), `the log holds ${v}`);
}

test("a customer: TTR OS is asked first, signed, and GoHighLevel gets the request after its answer", async () => {
  let open; gate = new Promise((r) => { open = r; });
  const going = send(); await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(sentTo(), ["os signed"], "GoHighLevel waits for the answer");
  open(); assert.deepEqual(await going, THANKS);
  assert.deepEqual(sentTo(), ["os signed", "ghl"]);
  const p = new URLSearchParams(calls[0].body);
  assert.equal(p.get("ttr_ip"), "203.0.113.9"); assert.equal(p.get("ttr_bot"), "unknown");
  assert.equal(p.get("f_name"), VISITOR.fullName); assert.equal(p.get("f_email"), VISITOR.email); assert.equal(p.get("f_phone"), VISITOR.phone);
  assert.equal(p.get("u"), "https://outdoor.alphahardscapes.com/?gclid=Test_Click_123");
  const g = JSON.parse(calls[1].body);
  for (const k of ["fullName", "email", "phone", "projectAddress"]) assert.equal(g[k], VISITOR[k]);
  assert.equal(g.source, "Google Ads - Season End 2026"); assert.equal(g.page, "outdoor");
  logged("log", /outdoor: TTR OS: 200 lead; GoHighLevel: sent/);
});

test("the words TTR OS reads for pitches never name Google Ads themselves, with or without an address", async () => {
  await send(); await send({ projectAddress: "" });
  const [a, b] = calls.filter((c) => c.to === "os").map((c) => new URLSearchParams(c.body));
  assert.equal(a.get("f_message"), "Quote request from the ad page. Project address: 14 Elm St, Hamden");
  assert.equal(b.get("f_message"), "Quote request from the ad page.");
  assert.equal(b.get("f_ad_form"), "Google Ads - Season End 2026", "the label is still on the lead");
});

test("a pitch: it never reaches GoHighLevel, and the sender sees the usual thank-you", async () => {
  osAnswer = (init) => ttrOs(init, PITCH);
  assert.deepEqual(await send(), THANKS);
  assert.deepEqual(sentTo(), ["os signed"]);
  logged("log", /200 not_customer; kept from GoHighLevel/);
});

test("only a clear 'not a customer' stops a request: every other answer goes on to GoHighLevel", async () => {
  const J = (b, status = 200) => () => Response.json(b, { status });
  for (const [what, answer] of [
    ["a limit was hit", J({ ok: false, outcome: "refused", reason: "rate_limit" })], ["an unknown site key", J({ ok: false, outcome: "refused", reason: "unknown_key" })],
    ["an error", J({ ok: false, outcome: "error" }, 500)], ["an error that says not_customer", J({ ok: true, outcome: "not_customer" }, 500)],
    ["not_customer without ok", J({ ok: false, outcome: "not_customer" })], ["ok as text", J({ ok: "true", outcome: "not_customer" })], ["null", J(null)],
    ["a new word", J({ ok: true, outcome: "something_new" })], ["an empty 204", () => new Response(null, { status: 204 })], ["a web page", () => new Response("<html>not_customer</html>", { status: 200 })],
    ["no connection", () => Promise.reject(new TypeError("fetch failed"))],
  ]) {
    calls = []; osAnswer = answer;
    assert.deepEqual(await send(), THANKS, what); assert.deepEqual(sentTo(), ["os signed", "ghl"], what);
  }
});

test("a slow TTR OS: the form gives up after 5 seconds and sends the request on", async () => {
  osAnswer = silent;
  assert.deepEqual(await send(), THANKS);
  assert.deepEqual(sentTo(), ["os signed", "ghl"], "and TTR OS isn't asked twice: it may have kept the first one");
  assert.deepEqual(waits, [5000, 5000]);
  logged("error", /no answer \(TimeoutError\); GoHighLevel: sent/);
});

test("a wrong secret: GoHighLevel gets the request, and TTR OS gets it again unsigned, as before", async () => {
  process.env.TTR_FORM_SECRET = "b".repeat(64);
  assert.deepEqual(await send(), THANKS);
  assert.deepEqual(sentTo(), ["os signed", "ghl", "os plain"]);
  assert.ok(!/ttr_/.test(calls[2].body), "the plain send carries nothing of the signed one");
  logged("error", /401 refused signature, then unsigned send, 204; GoHighLevel: sent/);
});

test("no secret: both sides at the same moment, unsigned, as before", async () => {
  for (const none of [undefined, "", "  "]) {
    calls = []; logs = [];
    if (none === undefined) delete process.env.TTR_FORM_SECRET; else process.env.TTR_FORM_SECRET = none;
    let open; gate = new Promise((r) => { open = r; });
    const going = send(); await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(sentTo().sort(), ["ghl", "os plain"], "GoHighLevel doesn't wait");
    open(); assert.deepEqual(await going, THANKS);
    logged("log", /unsigned send, 204; GoHighLevel: sent/);
  }
});

test("one side down: the other has the request, so the visitor is thanked", async () => {
  ghlAnswer = () => new Response("no", { status: 500 });
  assert.deepEqual(await send(), THANKS, "TTR OS kept it"); logged("error", /200 lead; GoHighLevel: failed/);
  delete process.env.GHL_SEASON_WEBHOOK_URL; calls = []; logs = [];
  assert.deepEqual(await send(), THANKS, "no webhook set"); assert.deepEqual(sentTo(), ["os signed"]); logged("error", /GoHighLevel: not set/);
});

test("both sides down: the visitor is told to call, never thanked for a lost request", async () => {
  for (const secret of [SECRET, ""]) for (const [os, ghl] of [
    [() => new Response("", { status: 503 }), () => new Response("", { status: 503 })], [silent, silent],
    [() => Promise.reject(new TypeError("fetch failed")), () => Promise.reject(new TypeError("fetch failed"))],
  ]) {
    process.env.TTR_FORM_SECRET = secret; osAnswer = os; ghlAnswer = ghl; logs = [];
    const r = await send();
    assert.equal(r.status, 502); assert.equal(r.json.ok, false); assert.match(r.json.error, /Please call \(472\) 203-3284/);
    logged("error", /GoHighLevel: failed/);
  }
});

test("a wrong secret or a refusal while GoHighLevel is down: thanked only if TTR OS took the plain send", async () => {
  ghlAnswer = () => new Response("", { status: 503 });
  process.env.TTR_FORM_SECRET = "b".repeat(64);
  assert.deepEqual(await send(), THANKS); assert.deepEqual(sentTo(), ["os signed", "ghl", "os plain"]);
  osAnswer = (init) => (init.headers["x-ttr-signature"] ? ttrOs(init, LEAD) : new Response("", { status: 503 })); calls = [];
  assert.equal((await send()).status, 502, "the plain send failed too"); assert.deepEqual(sentTo(), ["os signed", "ghl", "os plain"]);
  process.env.TTR_FORM_SECRET = SECRET; osAnswer = (init) => ttrOs(init, { ok: false, outcome: "refused", reason: "rate_limit" }); calls = [];
  assert.equal((await send()).status, 502, "TTR OS refused it"); assert.deepEqual(sentTo(), ["os signed", "ghl"]);
});

test("the form's own checks come first: the hidden field and missing details send nothing", async () => {
  assert.deepEqual(await send({ website: "http://spam.example" }), THANKS);
  assert.equal((await send({ phone: "555" })).status, 400);
  assert.deepEqual(calls, []);
});
