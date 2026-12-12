import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { addressLine, getSavedAddresses } from "@/lib/customer-ticket";
import Questionnaire, { type QuestionnaireService, type QuestionnairePrefill } from "@/app/request/Questionnaire";

// Request a job. The layout already checks that the signed-in account is a customer.
// /c/request?again=<job> is "Book again": the form opens with that job's service and addresses.
export default async function CustomerRequestPage({
  searchParams,
}: {
  searchParams: Promise<{ again?: string; text?: string }>;
}) {
  const { again, text } = await searchParams;
  const supabase = await createClient();
  const me = await getMyProfile();
  const [services, saved, profile, consent] = await Promise.all([
    supabase.from("list_items").select("id, name").eq("kind", "service_category").order("sort_order"),
    getSavedAddresses(),
    supabase.from("profiles").select("full_name, phone").eq("id", me?.id ?? "").maybeSingle(),
    supabase.rpc("my_sms_consent").maybeSingle<{ opted_in: boolean }>(),
  ]);

  const failure = services.error?.message ?? saved.error;
  if (failure) {
    return (
      <div className="cust-card">
        <p role="alert" className="font-semibold text-[var(--c-danger)]">
          Could not load the request form: {failure}
        </p>
        <Link href="/c/request" className="btn btn-primary ui-btn-md mt-4 w-full">
          Try again
        </Link>
      </div>
    );
  }

  const options = (services.data ?? []) as QuestionnaireService[];

  let prefill: QuestionnairePrefill | undefined;
  if (again && /^[0-9a-f-]{36}$/i.test(again)) {
    const { data: past } = await supabase
      .from("v_customer_jobs")
      .select("service, stop_addresses")
      .eq("job_id", again)
      .maybeSingle();
    if (past) {
      const p = past as { service: string | null; stop_addresses: string[] | null };
      prefill = {
        serviceId: options.find((s) => s.name === p.service)?.id ?? null,
        stops: (p.stop_addresses ?? []).filter(Boolean),
      };
    }
  }

  // Home's "describe the job" card arrives here with its text as the description.
  const typed = text?.trim().slice(0, 1000);
  if (typed) prefill = { serviceId: prefill?.serviceId ?? null, stops: prefill?.stops ?? [], description: typed };

  return (
    <Questionnaire
      key={again ?? "new"}
      services={options}
      prefill={prefill}
      contact={{
        name: profile.data?.full_name ?? "",
        phone: profile.data?.phone ?? "",
        smsOptedIn: consent.data?.opted_in ?? false,
      }}
      savedAddresses={saved.rows.map((a) => ({ id: a.id, label: a.label, address: addressLine(a) }))}
    />
  );
}
