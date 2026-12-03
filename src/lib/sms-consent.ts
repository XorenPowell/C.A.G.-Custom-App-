// The words shown next to the text-message opt-in. Changing them means a new
// version: every opt-in records the exact text and version it was given.
export const SMS_CONSENT_VERSION = "sms-v1-2026-12-03";

export const SMS_CONSENT_TEXT_WORKER =
  "I agree to receive automated text messages from Call A Guy Chicago at the phone number on my account, " +
  "about job offers, schedule changes, job updates and my account. Consent is not a condition of working with us. " +
  "Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time, or HELP for help. " +
  "See our Terms and Privacy Policy.";

export const SMS_CONSENT_TEXT_CUSTOMER =
  "I agree to receive automated text messages from Call A Guy Chicago at the phone number on my account, " +
  "about my requests, quotes, scheduling, crew arrival and job updates. Consent is not a condition of purchase. " +
  "Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time, or HELP for help. " +
  "See our Terms and Privacy Policy.";

export const SMS_CONSENT_TEXT_STAFF =
  "I agree to receive automated text messages from Call A Guy Chicago at the phone number on my account, " +
  "about new requests, alerts and jobs I dispatch. Message frequency varies. Message and data rates may apply. " +
  "Reply STOP to opt out at any time, or HELP for help. See our Terms and Privacy Policy.";

export function smsConsentTextFor(role: string): string {
  if (role === "worker") return SMS_CONSENT_TEXT_WORKER;
  if (role === "customer") return SMS_CONSENT_TEXT_CUSTOMER;
  return SMS_CONSENT_TEXT_STAFF;
}
