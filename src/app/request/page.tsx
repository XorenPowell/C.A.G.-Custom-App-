import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import Questionnaire, { type QuestionnaireService } from "@/app/request/Questionnaire";

// The public job questionnaire. Open to anyone, signed in or not, and shown
// on the Wix site in an iframe.
export default async function GuestRequestPage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("list_items")
    .select("id, name")
    .eq("kind", "service_category")
    .order("sort_order");

  if (error) {
    return (
      <main style={{ padding: 16 }}>
        <div className="card card-pad border-[var(--color-danger)]">
          <p role="alert" className="font-semibold text-[var(--color-danger)]">
            Could not load the request form: {error.message}
          </p>
          <Link href="/request" className="btn btn-primary mt-4 min-h-12 w-full">
            Try again
          </Link>
        </div>
      </main>
    );
  }

  return <Questionnaire services={(data ?? []) as QuestionnaireService[]} />;
}
