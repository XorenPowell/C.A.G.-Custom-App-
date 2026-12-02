import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";

const KIND_LABELS: Record<string, string> = {
  before: "Before",
  stop: "Stop",
  after: "After",
  damage: "Damage",
  other: "Other",
};

/** The photos on one job, newest first. Links expire after an hour. */
export default async function JobPhotoGallery({ jobId }: { jobId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_photos")
    .select("id, kind, storage_path, taken_at")
    .eq("job_id", jobId)
    .order("taken_at", { ascending: false });

  if (error) {
    return (
      <p role="alert" className="text-sm text-[var(--color-danger)]">
        Could not load photos: {error.message}
      </p>
    );
  }

  const photos = data ?? [];
  if (photos.length === 0) {
    return <p className="muted text-sm">No photos yet.</p>;
  }

  const urls = await Promise.all(
    photos.map(async (p) => {
      const { data: signed, error: signError } = await supabase.storage
        .from("job-photos")
        .createSignedUrl(p.storage_path, 3600);
      return { ...p, url: signed?.signedUrl ?? null, signError: signError?.message ?? null };
    }),
  );

  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {urls.map((p) => (
        <li key={p.id} className="flex flex-col gap-1">
          {p.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={p.url}
              alt={`${KIND_LABELS[p.kind] ?? p.kind} photo`}
              className="aspect-square w-full rounded-md object-cover"
            />
          ) : (
            <div role="alert" className="text-xs text-[var(--color-danger)]">
              Photo could not be shown: {p.signError ?? "no link"}
            </div>
          )}
          <span className="text-xs text-[var(--text-faint)]">
            {KIND_LABELS[p.kind] ?? p.kind} · {instantDisplay(p.taken_at)}
          </span>
        </li>
      ))}
    </ul>
  );
}
