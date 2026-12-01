import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { parseRequestForm, type RequestForm } from "@/lib/request-form";
import RequestFormEditor from "./RequestFormEditor";

export default async function RequestFormPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_request_form");
  if (error) {
    return (
      <section className="mx-auto max-w-3xl px-4 pt-5">
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          Could not load the request form: {error.message}
        </p>
      </section>
    );
  }

  const form: RequestForm = parseRequestForm(data);

  return (
    <section className="mx-auto max-w-3xl px-4 pt-5">
      <Link href="/admin" className="link text-sm">
        ← Admin
      </Link>
      <h1 className="font-heading mt-2 text-2xl font-bold md:text-3xl">Request form</h1>
      <p className="muted mt-1 text-sm">
        The questions on the website&apos;s job form. Changes show on the site the next time someone opens it.
      </p>
      <div className="mt-4">
        <RequestFormEditor initial={form} />
      </div>
    </section>
  );
}
