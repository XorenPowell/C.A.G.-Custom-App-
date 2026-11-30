import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import RequestForm, {
  type RequestQuestion,
  type RequestService,
} from "@/app/request/RequestForm";

export default async function GuestRequestPage() {
  const supabase = await createClient();
  const [services, questions] = await Promise.all([
    supabase
      .from("list_items")
      .select("id, name")
      .eq("kind", "service_category")
      .order("sort_order"),
    supabase
      .from("category_questions")
      .select("id, service_category_id, label, answer_type, choices, required, sort_order")
      .eq("archived", false)
      .order("sort_order"),
  ]);

  const failure = services.error ?? questions.error;

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-6 md:py-10">
      <h1 className="font-heading mb-4 text-2xl font-bold">Request a job</h1>
      {failure ? (
        <div className="card card-pad border-[var(--color-danger)]">
          <p role="alert" className="font-semibold text-[var(--color-danger)]">
            Could not load the request form: {failure.message}
          </p>
          <Link href="/request" className="btn btn-primary mt-4 min-h-12 w-full">
            Try again
          </Link>
        </div>
      ) : (
        <RequestForm
          services={(services.data ?? []) as RequestService[]}
          questions={(questions.data ?? []) as RequestQuestion[]}
          isCustomer={false}
        />
      )}
    </main>
  );
}
