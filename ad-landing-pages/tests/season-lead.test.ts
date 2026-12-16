// Run from ad-landing-pages: node --experimental-strip-types --no-warnings --test tests/*.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../api/season-lead.ts";

/** Sends the ad page's form with the given landingUrl; returns the landing address TTR OS was given (its "u"). */
async function landingSent(landingUrl: string | null, page = "outdoor"): Promise<string | null> {
  const env = { ...process.env };
  delete process.env.GHL_SEASON_WEBHOOK_URL;
  const realFetch = globalThis.fetch;
  let u: string | null = null;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    u = new URLSearchParams(String(init?.body ?? "")).get("u");
    return new Response("{}", { status: 204 });
  }) as typeof fetch;
  try {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ fullName: "Jane Testerson", email: "jane.t@example.com", phone: "(203) 555-0147", page })) fd.set(k, v);
    if (landingUrl !== null) fd.set("landingUrl", landingUrl);
    await POST(new Request("https://outdoor.alphahardscapes.com/api/season-lead", { method: "POST", body: fd }));
    return u;
  } finally {
    globalThis.fetch = realFetch; process.env = env;
  }
}

test("no usable landing address: TTR OS gets the bare page address, never made-up Google Ads codes", async () => {
  assert.equal(await landingSent(null), "https://alphahardscapes.com/patios-walkways/");
  assert.equal(await landingSent("not a url"), "https://alphahardscapes.com/patios-walkways/");
  assert.equal(await landingSent("https://evil.example/?gclid=x", "go"), "https://alphahardscapes.com/go/");
});

test("the visitor's real landing address is passed on as it came", async () => {
  assert.equal(await landingSent("https://outdoor.alphahardscapes.com/?gclid=abc&utm_source=google&utm_medium=cpc"),
    "https://outdoor.alphahardscapes.com/?gclid=abc&utm_source=google&utm_medium=cpc");
  assert.equal(await landingSent("https://outdoor.alphahardscapes.com/"), "https://outdoor.alphahardscapes.com/");
});
