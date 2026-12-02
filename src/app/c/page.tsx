import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import Questionnaire, { type QuestionnaireService } from "@/app/request/Questionnaire";

// The customer's Home is the same request form as the website. The layout
// already checks that the signed-in account is a customer.
export default async function CustomerHomePage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("list_items")
    .select("id, name")
    .eq("kind", "service_category")
    .order("sort_order");

  if (error) {
    return (
      <div className="card card-pad border-[var(--color-danger)]">
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          Could not load the request form: {error.message}
        </p>
        <Link href="/c" className="btn btn-primary mt-4 min-h-12 w-full">
          Try again
        </Link>
      </div>
    );
  }

  return <Questionnaire services={(data ?? []) as QuestionnaireService[]} />;
}
