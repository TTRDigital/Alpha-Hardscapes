// The two texting boxes: optional, never ticked beforehand, and each lead says truthfully which were ticked. Nothing is sent: fetch is a stand-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { render } from "../scripts/render.mjs";
import { SMS_CONSENT, SMS_MARKETING_CONSENT } from "../scripts/texting.mjs";
import { POST } from "../api/season-lead.ts";

const HOOK = "https://hooks.example/alpha";
const content = (slug) => JSON.parse(readFileSync(new URL(`../content/${slug}.json`, import.meta.url), "utf8"));

for (const slug of ["outdoor", "go"]) test(`${slug}: both boxes are on the form after the button, empty and optional, with the links beside the words`, () => {
  const html = render(content(slug), { css: "", icons: "", script: "" });
  const form = html.match(/<form id="lead-form"[\s\S]*?<\/form>/)[0];
  const boxes = form.match(/<label class="sms">[\s\S]*?<\/label>/g);
  assert.equal(boxes.length, 2);
  for (const [i, name, words] of [[0, "sms_consent", SMS_CONSENT], [1, "sms_marketing_consent", SMS_MARKETING_CONSENT]]) {
    assert.ok(boxes[i].includes(`<input type="checkbox" name="${name}">`), "no checked, no required");
    assert.ok(boxes[i].includes(words));
    assert.match(boxes[i], /alphahardscapes\.com\/privacy-policy\/"[^>]*>Privacy Policy<\/a> and <a href="https:\/\/alphahardscapes\.com\/terms-and-conditions\/"/);
  }
  assert.ok(form.indexOf("</button>") < form.indexOf('class="sms"'), "the way to the button stays as short as before");
  assert.ok(!/agree to be contacted/.test(form), "sending the form agrees to calls and email, never to texts");
});

async function lead(extra) {
  const calls = {}, real = globalThis.fetch;
  process.env.GHL_SEASON_WEBHOOK_URL = HOOK; delete process.env.TTR_FORM_SECRET;
  globalThis.fetch = async (url, init) => { calls[String(url) === HOOK ? "ghl" : "os"] = String(init.body); return new Response(null, { status: 204 }); };
  try {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ fullName: "Karen Doyle", email: "karen.doyle@example.com", phone: "(203) 555-0142", projectAddress: "14 Elm St", website: "", source: "Google Ads - Season End 2026", page: "outdoor", landingUrl: "https://outdoor.alphahardscapes.com/?gclid=Test_Click_123", ...extra })) fd.append(k, v);
    const r = await POST(new Request("https://outdoor.alphahardscapes.com/api/season-lead", { method: "POST", body: fd }));
    return { status: r.status, ghl: JSON.parse(calls.ghl), os: Object.fromEntries(new URLSearchParams(calls.os)) };
  } finally { globalThis.fetch = real; }
}

test("every lead is sent, whichever boxes are ticked, and says yes only for the ticked ones", async () => {
  for (const [sent, texts, offers] of [[{}, "no", "no"], [{ sms_consent: "on" }, "yes", "no"], [{ sms_marketing_consent: "on" }, "no", "yes"], [{ sms_consent: "on", sms_marketing_consent: "on" }, "yes", "yes"], [{ sms_consent: "off", sms_marketing_consent: "" }, "no", "no"]]) {
    const { status, ghl, os } = await lead(sent);
    assert.equal(status, 200);
    assert.deepEqual([ghl.sms_consent, ghl.sms_marketing_consent, os.f_sms_consent, os.f_sms_marketing_consent], [texts, offers, texts, offers]);
    assert.equal(ghl.phone, "(203) 555-0142"); assert.equal(ghl.gclid, "Test_Click_123"); assert.equal(os.f_phone, "(203) 555-0142");
  }
});
