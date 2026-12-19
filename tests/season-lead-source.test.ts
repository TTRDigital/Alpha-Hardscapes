/**
 * The season-end ad page's form (public/patios-walkways/, app/api/season-lead/route.ts): the visit's real landing address and referrer
 * reach TTR OS, which reads the lead's source from them, and no made-up Google Ads codes are ever added.
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { POST } from "../app/api/season-lead/route.ts";

const realFetch = globalThis.fetch;
let toOs: URLSearchParams | null = null;

beforeEach(() => {
  toOs = null;
  delete process.env.GHL_SEASON_WEBHOOK_URL;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).endsWith("/api/site/form")) toOs = new URLSearchParams(String(init.body));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A send from the page, as its script posts it: the form's fields, plus landingUrl and referrer when given. */
async function send(extra: Record<string, string>, headers: Record<string, string> = { referer: "https://alphahardscapes.com/patios-walkways/" }) {
  const fd = new FormData();
  fd.set("fullName", "Pat Example");
  fd.set("email", "pat@example.com");
  fd.set("phone", "(555) 010-0199");
  fd.set("source", "Google Ads - Season End 2026");
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  const res = await POST(new Request("https://alphahardscapes.com/api/season-lead/", { method: "POST", body: fd, headers }));
  assert.equal(res.status, 200);
  assert.ok(toOs, "nothing was sent to TTR OS");
  return { u: toOs.get("u"), r: toOs.get("r"), p: toOs.get("p") };
}

test("a visit with no codes reaches TTR OS with no codes (TTR OS: direct), never a made-up utm_medium=cpc", async () => {
  const os = await send({ landingUrl: "https://alphahardscapes.com/patios-walkways/", referrer: "" });
  assert.equal(os.u, "https://alphahardscapes.com/patios-walkways/");
  assert.equal(os.p, "/patios-walkways/");
  assert.doesNotMatch(os.u!, /utm_|gclid/);
});

test("a visit from Google search keeps its referrer (TTR OS: search, not Google Ads)", async () => {
  const os = await send({ landingUrl: "https://alphahardscapes.com/patios-walkways/", referrer: "https://www.google.com/" });
  assert.equal(os.u, "https://alphahardscapes.com/patios-walkways/");
  assert.equal(os.r, "https://www.google.com/");
});

test("an ad visit's utm codes are passed on as they were (TTR OS: Google Ads)", async () => {
  const landing = "https://alphahardscapes.com/patios-walkways/?utm_source=google&utm_medium=cpc&utm_campaign=season-end-2026";
  const os = await send({ landingUrl: landing, referrer: "https://www.google.com/" });
  assert.equal(os.u, landing);
});

test("an ad click's gclid is passed on (TTR OS: Google Ads)", async () => {
  const landing = "https://alphahardscapes.com/patios-walkways/?gclid=Cj0KCQiA-test_123";
  const os = await send({ landingUrl: landing, referrer: "" });
  assert.equal(os.u, landing);
});

test("no landingUrl (an old copy of the page, no JavaScript): the bare page address and the request's referer, no codes", async () => {
  const os = await send({});
  assert.equal(os.u, "https://alphahardscapes.com/patios-walkways/");
  assert.equal(os.r, "https://alphahardscapes.com/patios-walkways/");
});

test("a landingUrl on another host, or not https, is not passed on", async () => {
  for (const bad of ["https://evil.example/?gclid=x", "http://alphahardscapes.com/patios-walkways/?gclid=x", "https://notalphahardscapes.com/?gclid=x", "not a url"]) {
    const os = await send({ landingUrl: bad });
    assert.equal(os.u, "https://alphahardscapes.com/patios-walkways/", bad);
  }
});

test("the page posts its real address and referrer with the form", () => {
  const html = readFileSync(new URL("../public/patios-walkways/index.html", import.meta.url), "utf8");
  assert.match(html, /fd\.append\('landingUrl',location\.href\)/);
  assert.match(html, /fd\.append\('referrer',document\.referrer\|\|''\)/);
  assert.match(html, /fetch\(f\.action,\{method:'POST',body:fd\}\)/);
});
