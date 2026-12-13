import { createHmac } from "node:crypto";

/*
 * The signed send of a lead to TTR OS (POST /api/site/form; the TTR OS form contract, TTR-4129).
 *
 * Why: TTR OS answers an unsigned send with an empty 204, whether it saved the lead or not (a refusal, a limit or an
 * error look the same as a saved lead), so an unsigned send cannot tell a saved lead from a lost one. A send signed
 * with this site's form secret gets a real answer: JSON { ok, outcome, reason }, and only ok=true means TTR OS kept it.
 *
 * The form secret is TTR_FORM_SECRET (server only, never NEXT_PUBLIC_). It is made in TTR OS (the client's Integrations
 * page, "Form secret") and must be the same in TTR OS and in this site's hosting settings. Until it is set, the send
 * stays unsigned exactly as before, and any 2xx counts as delivered.
 *
 * The signature: x-ttr-signature = lowercase hex HMAC-SHA256 of the exact body sent (utf8), keyed with the secret.
 * The signed body is the usual one plus ttr_ip (the visitor's address, so TTR OS's limits count the visitor and not
 * this server), ttr_ts (now, in ms; TTR OS refuses a send more than 5 minutes off) and ttr_bot=unknown (this site
 * runs no BotID check; TTR OS keeps such a lead and tags it "unverified"). The site's own spam checks stay as they are:
 * no ttr_hp or ttr_ms is sent, so TTR OS does not re-judge the honeypot or the timing.
 *
 * No imports from the app, so `node --test` runs it.
 */

/** The form secret, or "" when it is not set (the send then stays unsigned). */
export function formSecret(env: Record<string, string | undefined> = process.env): string {
  return (env.TTR_FORM_SECRET ?? "").trim();
}

/** The exact string to send and sign: the usual fields plus ttr_bot, ttr_ip and ttr_ts. */
export function signedBody(base: URLSearchParams, visitorIp: string, now: number = Date.now()): string {
  const body = new URLSearchParams(base);
  body.set("ttr_bot", "unknown");
  body.set("ttr_ip", visitorIp.split(",")[0].trim().slice(0, 64));
  body.set("ttr_ts", String(now));
  return body.toString();
}

/** x-ttr-signature: lowercase hex HMAC-SHA256 of the raw body, keyed with the form secret. */
export function signature(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export type Prepared = { body: string | URLSearchParams; headers: Record<string, string>; signed: boolean };

/** What to send: signed when the form secret is set, otherwise the unsigned body and headers unchanged. */
export function prepareSend(
  base: URLSearchParams,
  headers: Record<string, string>,
  visitorIp: string,
  env: Record<string, string | undefined> = process.env,
  now: number = Date.now(),
): Prepared {
  const secret = formSecret(env);
  if (!secret) return { body: base, headers, signed: false };
  const body = signedBody(base, visitorIp, now);
  return { body, headers: { ...headers, "x-ttr-signature": signature(body, secret) }, signed: true };
}

const word = (v: unknown) => (typeof v === "string" && /^[a-z0-9_]{1,40}$/i.test(v) ? v : undefined);

/** delivered: TTR OS kept the lead. retry: worth one more try (5xx, 429). why: TTR OS's outcome and reason words, if any. log: one line for the logs. */
export type Answer = { delivered: boolean; retry: boolean; why?: string; log?: string };

/**
 * What TTR OS's answer means. Signed: only 200 with ok=true (outcome "lead" or "not_customer") is delivered. Unsigned
 * (no form secret yet): any 2xx, as before. A 5xx or 429 may be tried again; a refusal may not. The log line carries
 * the status, outcome and reason only, never the visitor's details.
 */
export function readAnswer(status: number, json: unknown, signed: boolean): Answer {
  const j = json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const delivered = signed ? status === 200 && j.ok === true : status >= 200 && status < 300;
  if (delivered) return { delivered, retry: false };
  const why = [word(j.outcome) && `outcome ${word(j.outcome)}`, word(j.reason) && `reason ${word(j.reason)}`].filter(Boolean).join(", ");
  return {
    delivered,
    retry: status >= 500 || status === 429,
    ...(why ? { why } : {}),
    log: `TTR OS answered ${status}${why ? ` (${why})` : ""}${signed ? "" : " to an unsigned send"}: lead not delivered there`,
  };
}

/** readAnswer for a fetch Response: reads the JSON body only for a signed send. */
export async function answerOf(res: Response, signed: boolean): Promise<Answer> {
  const json = signed ? await res.json().catch(() => null) : null;
  return readAnswer(res.status, json, signed);
}
