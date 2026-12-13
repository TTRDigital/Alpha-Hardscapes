import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, timingSafeEqual } from "node:crypto";
import { answerOf, formSecret, MAX_BODY, prepareSend, readAnswer, signature, signedBody } from "../lib/ttr-os-signed.ts";

/*
 * The signed send to TTR OS (TTR-4129): with the form secret, a lead counts as delivered only when TTR OS says it kept it;
 * without it, the send is unchanged.
 */

const SECRET = "a".repeat(64);
const BASE = () => new URLSearchParams({ k: "SITEKEY", p: "/contact/", r: "", u: "https://example.com/?utm_source=google", f_name: "Pat Example", f_email: "pat@example.com" });
const HEADERS = { "content-type": "application/x-www-form-urlencoded", origin: "https://example.com" };

/** TTR OS's own check (ttr-portal lib/connectors/form-guard.ts signatureOk), copied so a change on either side shows here. */
function ttrOsAccepts(raw: string, sig: string | undefined, secret: string, ts: string | null, now: number): boolean {
  if (!sig || !secret || !/^[a-f0-9]{64}$/i.test(sig)) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(now - t) > 5 * 60_000) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(raw, "utf8").digest("hex"), "hex"), got = Buffer.from(sig.toLowerCase(), "hex");
  return want.length === got.length && timingSafeEqual(want, got);
}

test("no form secret: the send is exactly as before (same body, no signature header)", () => {
  const base = BASE();
  const s = prepareSend(base, HEADERS, "203.0.113.7", {});
  assert.equal(s.signed, false);
  assert.equal(s.body, base);
  assert.deepEqual(s.headers, HEADERS);
  assert.equal(formSecret({ TTR_FORM_SECRET: "   " }), "");
});

test("with the form secret: the body carries ttr_bot, ttr_ip and ttr_ts, and TTR OS's own check accepts the signature", () => {
  const now = 1_765_000_000_000;
  const s = prepareSend(BASE(), HEADERS, "203.0.113.7, 10.0.0.1", { TTR_FORM_SECRET: ` ${SECRET} ` }, now);
  assert.equal(s.signed, true);
  assert.equal(typeof s.body, "string");
  const p = new URLSearchParams(s.body as string);
  assert.equal(p.get("k"), "SITEKEY");
  assert.equal(p.get("f_email"), "pat@example.com");
  assert.equal(p.get("ttr_bot"), "unknown");
  assert.equal(p.get("ttr_ip"), "203.0.113.7");
  assert.equal(p.get("ttr_ts"), String(now));
  assert.equal(p.get("ttr_hp"), null, "the site's own honeypot check stands");
  assert.equal(p.get("ttr_ms"), null, "the site's own timing check stands");
  assert.equal(s.headers.origin, "https://example.com");
  assert.ok(ttrOsAccepts(s.body as string, s.headers["x-ttr-signature"], SECRET, p.get("ttr_ts"), now + 1000));
  assert.ok(!ttrOsAccepts(s.body as string, s.headers["x-ttr-signature"], "b".repeat(64), p.get("ttr_ts"), now), "another secret fails");
  assert.ok(!ttrOsAccepts(`${s.body}&f_x=1`, s.headers["x-ttr-signature"], SECRET, p.get("ttr_ts"), now), "a changed body fails");
  assert.equal(signature(signedBody(BASE(), "1.2.3.4", now), SECRET), signature(signedBody(BASE(), "1.2.3.4", now), SECRET));
});

test("a very long message still fits what TTR OS reads, so the signature holds; ordinary fields are untouched", () => {
  const now = Date.now();
  for (const long of ["x".repeat(30_000), "\u6f22".repeat(20_000)]) {
    const base = BASE();
    base.set("f_message", long);
    base.set("f_other", long);
    const raw = signedBody(base, "203.0.113.7", now);
    assert.ok(raw.length <= MAX_BODY, `body is ${raw.length} characters`);
    const p = new URLSearchParams(raw);
    assert.ok((p.get("f_message") ?? "").length > 0);
    assert.equal(p.get("f_email"), "pat@example.com");
    assert.equal(p.get("ttr_ts"), String(now));
    const s = prepareSend(base, HEADERS, "203.0.113.7", { TTR_FORM_SECRET: SECRET }, now);
    assert.ok(ttrOsAccepts((s.body as string).slice(0, MAX_BODY), s.headers["x-ttr-signature"], SECRET, String(now), now));
  }
  assert.equal(new URLSearchParams(signedBody(BASE(), "1.1.1.1", now)).get("f_name"), "Pat Example");
});

test("unsigned: any 2xx counts, as before (TTR OS's 204 can't say more)", () => {
  assert.equal(readAnswer(204, null, false).delivered, true);
  assert.equal(readAnswer(200, null, false).delivered, true);
  const down = readAnswer(503, null, false);
  assert.equal(down.delivered, false);
  assert.equal(down.retry, true);
});

test("signed: only ok=true is delivered; a refusal, a bad signature or an empty 204 is not", () => {
  assert.deepEqual(readAnswer(200, { ok: true, outcome: "lead", reason: null }, true), { delivered: true, retry: false });
  assert.equal(readAnswer(200, { ok: true, outcome: "not_customer", reason: null }, true).delivered, true);
  const refused = readAnswer(200, { ok: false, outcome: "refused", reason: "rate_limit" }, true);
  assert.equal(refused.delivered, false);
  assert.equal(refused.retry, false);
  assert.match(refused.log ?? "", /200 \(outcome refused, reason rate_limit\)/);
  const badSig = readAnswer(401, { ok: false, outcome: "refused", reason: "signature" }, true);
  assert.equal(badSig.delivered, false);
  assert.equal(badSig.retry, false);
  assert.match(badSig.log ?? "", /reason signature/);
  assert.equal(readAnswer(204, null, true).delivered, false);
  const err = readAnswer(500, { ok: false, outcome: "error" }, true);
  assert.equal(err.delivered, false);
  assert.equal(err.retry, true);
});

test("the log line never carries the visitor's details, even if TTR OS echoed them", () => {
  const a = readAnswer(200, { ok: false, outcome: "refused", reason: "pat@example.com" }, true);
  assert.doesNotMatch(a.log ?? "", /pat|example|@/);
});

test("answerOf reads the JSON body of a signed send only", async () => {
  const signedOk = await answerOf(new Response(JSON.stringify({ ok: true, outcome: "lead" }), { status: 200 }), true);
  assert.equal(signedOk.delivered, true);
  const signedNotJson = await answerOf(new Response("oops", { status: 200 }), true);
  assert.equal(signedNotJson.delivered, false);
  const unsigned = await answerOf(new Response(null, { status: 204 }), false);
  assert.equal(unsigned.delivered, true);
});
