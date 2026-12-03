import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { addressLine, getSavedAddresses } from "@/lib/customer-ticket";
import Questionnaire, { type QuestionnaireService, type QuestionnairePrefill } from "@/app/request/Questionnaire";

// The customer's Home is the same request form as the website. The layout
// already checks that the signed-in account is a customer.
// /c?again=<job> is "Book again": the form opens with that job's service and addresses.
export default async function CustomerHomePage({
  searchParams,
}: {
  searchParams: Promise<{ again?: string }>;
}) {
  const { again } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("list_items")
    .select("id, name")
    .eq("kind", "service_category")
    .order("sort_order");
  const saved = await getSavedAddresses();

  if (error || saved.error) {
    return (
      <div className="card card-pad border-[var(--color-danger)]">
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          Could not load the request form: {error?.message ?? saved.error}
        </p>
        <Link href="/c" className="btn btn-primary mt-4 min-h-12 w-full">
          Try again
        </Link>
      </div>
    );
  }

  const services = (data ?? []) as QuestionnaireService[];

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
        serviceId: services.find((s) => s.name === p.service)?.id ?? null,
        stops: (p.stop_addresses ?? []).filter(Boolean),
      };
    }
  }

  return (
    <Questionnaire
      key={again ?? "new"}
      services={services}
      prefill={prefill}
      savedAddresses={saved.rows.map((a) => ({ id: a.id, label: a.label, address: addressLine(a) }))}
    />
  );
}
