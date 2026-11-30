import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import ZoneMap, { type BookOption, type ZoneRow } from "./ZoneMap";

export default async function ZonesPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  const supabase = await createClient();

  const [booksRes, zonesRes] = await Promise.all([
    supabase.from("dispatch_books").select("id, name, owner_id"),
    supabase.from("dispatch_zones").select("id, book_id, label, points"),
  ]);

  const failure = booksRes.error ?? zonesRes.error;

  let books: BookOption[] = [];
  if (!failure) {
    const rawBooks = (booksRes.data ?? []) as {
      id: string;
      name: string;
      owner_id: string;
    }[];
    const ownerIds = [...new Set(rawBooks.map((b) => b.owner_id))];

    const ownersRes =
      ownerIds.length > 0
        ? await supabase
            .from("profiles")
            .select("id, email, full_name")
            .in("id", ownerIds)
        : { data: [], error: null };

    if (ownersRes.error) {
      return <LoadError message={ownersRes.error.message} />;
    }

    const owners = new Map(
      ((ownersRes.data ?? []) as {
        id: string;
        email: string | null;
        full_name: string | null;
      }[]).map((o) => [o.id, o]),
    );

    books = rawBooks.map((b) => {
      const o = owners.get(b.owner_id);
      return {
        id: b.id,
        name: b.name,
        owner_name: o?.full_name || o?.email || "no owner name",
      };
    });
  }

  if (failure) return <LoadError message={failure.message} />;

  const zones = (zonesRes.data ?? []) as ZoneRow[];

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">Zones</h1>
        <Link href="/admin" className="btn btn-sm">
          Back to Admin
        </Link>
      </div>
      <p className="muted mt-1 text-sm">
        One labelled area per dispatcher. An address that falls in a zone goes
        to that dispatcher. Addresses outside every zone wait for you.
      </p>

      <div className="mt-4">
        <ZoneMap books={books} zones={zones} />
      </div>
    </section>
  );
}

function LoadError({ message }: { message: string }) {
  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">Zones</h1>
        <Link href="/admin" className="btn btn-sm">
          Back to Admin
        </Link>
      </div>
      <div
        role="alert"
        className="card card-pad mt-4 border border-red-300 bg-red-50 text-sm text-red-700"
      >
        <p>Could not load zones: {message}</p>
        <Link href="/admin/zones" className="btn btn-sm mt-3 inline-flex">
          Try again
        </Link>
      </div>
    </section>
  );
}
