import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import CrewMembers, { type CrewMember } from "./CrewMembers";

// My crew: the people a crew account has on file. When the crew takes a job
// with several seats, it names which of them are coming.
export default async function MyCrewPage() {
  const supabase = await createClient();
  const [kindRes, membersRes] = await Promise.all([
    supabase.rpc("my_entity_kind"),
    supabase.from("crew_members").select("id, name, phone, active").order("active", { ascending: false }).order("name"),
  ]);
  const error = kindRes.error ?? membersRes.error;

  return (
    <div className="space-y-4">
      <Link href="/w" className="text-sm underline">
        ← My jobs
      </Link>
      <h1 className="font-heading text-2xl font-bold">My crew</h1>
      {error ? (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your crew: {error.message}
        </p>
      ) : (
        <>
          <p className="muted text-sm">
            {kindRes.data === "individual"
              ? "Your account is set up as an individual, so you take one seat per job. Ask your dispatcher to set it up as a crew if you bring people with you."
              : "The people who work with you. When you take a job with several seats, you pick who is coming."}
          </p>
          <CrewMembers members={(membersRes.data ?? []) as CrewMember[]} />
        </>
      )}
    </div>
  );
}
