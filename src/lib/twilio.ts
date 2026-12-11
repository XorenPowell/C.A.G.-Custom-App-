import "server-only";

/**
 * Texts through Twilio (a Messaging Service, so STOP/HELP are handled by
 * Twilio). Every automated text names the business and says how to stop,
 * as the A2P 10DLC campaign's sample messages promise carriers.
 */

export const SMS_BRAND = "Call A Guy Chicago";
export const SMS_STOP_LINE = "Reply STOP to opt out.";

/** Sent once, right after someone opts in (on the website form or in their account). */
export const SMS_OPT_IN_CONFIRMATION =
  `${SMS_BRAND}: You're signed up for job update texts. Msg frequency varies. ` +
  "Msg & data rates may apply. Reply HELP for help, STOP to opt out.";

export function toE164(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return "+" + digits;
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return "+" + digits;
}

/** "Call A Guy Chicago: <title>\n<body>\n<link>\nReply STOP to opt out." */
export function brandedText(title: string, body: string | null, url: string | null): string {
  return [`${SMS_BRAND}: ${title}`, body, url, SMS_STOP_LINE].filter(Boolean).join("\n");
}

export type SmsResult = { ok: true } | { skip: string } | { error: string };

/** Sends one text as written. Skips quietly when Twilio is not set up. */
export async function sendSms(to: string, message: string): Promise<SmsResult> {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!sid || !token || !service) return { skip: "Text is not set up (Twilio keys missing)." };
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: toE164(to), MessagingServiceSid: service, Body: message }),
  });
  if (!res.ok) return { error: `Twilio ${res.status}: ${(await res.text()).slice(0, 300)}` };
  return { ok: true };
}
