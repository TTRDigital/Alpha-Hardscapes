/**
 * The conversion events (lib/site/conversions.ts), run in a fake page.
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { CONVERSION_SCRIPT, GA4_ID } from "../lib/site/conversions.ts";

function page() {
  const clicks: ((e: unknown) => void)[] = [];
  const success: ((this: unknown) => void)[] = [];
  let tick: (() => void) | null = null;
  const win: Record<string, unknown> = {
    location: { pathname: "/contact-us/" },
    document: { addEventListener: (_t: string, fn: (e: unknown) => void) => clicks.push(fn) },
    setInterval: (fn: () => void) => ((tick = fn), 1),
    clearInterval: () => (tick = null),
  };
  win.window = win;
  vm.runInNewContext(CONVERSION_SCRIPT.replace(/^<script>|<\/script>$/g, ""), win);
  const click = (href: string) => clicks.forEach((fn) => fn({ target: { closest: (s: string) => (href.startsWith("tel:") && s.includes("tel:") ? { href } : null) } }));
  const jqueryLoads = () => {
    win.jQuery = () => ({ on: (ev: string, sel: string, fn: (this: unknown) => void) => { assert.equal(ev, "submit_success"); assert.equal(sel, ".elementor-form"); success.push(fn); } });
    tick?.();
  };
  const formAccepted = () => success.forEach((fn) => fn.call({ getAttribute: () => "Free Quote" }));
  // gtag commands are Arguments objects in dataLayer: read them as plain arrays.
  const events = () => JSON.parse(JSON.stringify(Array.from((win.dataLayer as ArrayLike<unknown>[] | undefined) ?? [], (a) => Array.from(a))));
  return { click, jqueryLoads, formAccepted, events };
}

test("a normal link sends nothing", () => {
  const p = page();
  p.click("/patios-walkways/");
  assert.deepEqual(p.events(), []);
});

test("the first phone tap sends one phone_call_click to Alpha's GA4, with no number", () => {
  const p = page();
  p.click("tel:4752276896");
  p.click("tel:4752276896");
  assert.deepEqual(p.events(), [["event", "phone_call_click", { page_path: "/contact-us/", send_to: GA4_ID }]]);
});

test("one accepted form sends one generate_lead; nothing before Elementor says success", () => {
  const p = page();
  p.jqueryLoads();
  assert.deepEqual(p.events(), []);
  p.formAccepted();
  assert.deepEqual(p.events(), [["event", "generate_lead", { form_name: "Free Quote", page_path: "/contact-us/", send_to: GA4_ID }]]);
});
