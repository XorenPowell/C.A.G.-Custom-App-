import AccountShell, { ErrorCard } from "@/components/account/AccountShell";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { smsConsentTextFor } from "@/lib/sms-consent";
import { instantDisplay } from "@/lib/format";
import SmsConsentForm from "./SmsConsentForm";

type Consent = { opted_in: boolean; opted_in_at: string | null; opted_out_at: string | null; phone: string | null };

/** Account > Text messages: the clear opt-in carriers require for automated texts. */
export default async function SmsConsentPage() {
  const me = await getMyProfile();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_sms_consent").maybeSingle<Consent>();

  return (
    <AccountShell title="Text messages">
      {error || !data || !me ? (
        <ErrorCard what="your text message settings" message={error?.message ?? "no profile found"} />
      ) : (
        <>
          <section className="card card-pad flex flex-col gap-2">
            <h2 className="font-heading text-lg font-bold">Call A Guy Chicago job updates</h2>
            <p className="text-sm text-[var(--c-muted)]">
              Status:{" "}
              <strong className="text-[var(--c-text)]">
                {data.opted_in ? "On" : "Off"}
              </strong>
              {data.opted_in && data.opted_in_at ? ` since ${instantDisplay(data.opted_in_at)}` : ""}
            </p>
            <p className="text-sm text-[var(--c-muted)]">
              Texts go to {data.phone ? <strong className="text-[var(--c-text)]">{data.phone}</strong> : "the phone number on your account"}.
              You can turn them off here any time, or reply STOP to any message.
            </p>
          </section>
          <section className="card card-pad">
            <SmsConsentForm optedIn={data.opted_in} text={smsConsentTextFor(me.role)} />
          </section>
        </>
      )}
    </AccountShell>
  );
}
