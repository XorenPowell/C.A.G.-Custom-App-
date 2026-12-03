import Card from "@/ui/Card";
import ListRow from "@/ui/ListRow";
import SubBar from "../../SubBar";
import { PAY_KINDS, getMyPayMethods, maskedLine } from "@/lib/worker-money";

// How the worker gets paid: a menu of methods, each on its own page.
export default async function WorkerProfilePayPage() {
  let methods;
  try {
    methods = await getMyPayMethods();
  } catch (e) {
    return (
      <div className="flex flex-col gap-4">
        <SubBar title="Pay details" back="/w/profile" backLabel="Back to profile" />
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your pay details: {e instanceof Error ? e.message : "try again"}
        </p>
      </div>
    );
  }
  const preferred = methods.find((m) => m.is_preferred);
  const rows = PAY_KINDS.map((k) => ({ ...k, saved: methods.filter((m) => m.kind === k.kind) }));

  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Pay details" back="/w/profile" backLabel="Back to profile" />
      <Card className="px-4">
        <ListRow last>
          <span className="text-[16px] font-semibold">Preferred method</span>
          <span className="muted ml-auto min-w-0 truncate text-sm">
            {preferred ? `${PAY_KINDS.find((k) => k.kind === preferred.kind)?.label} · ${maskedLine(preferred)}` : "Not set"}
          </span>
        </ListRow>
      </Card>
      <Card className="px-4">
        <ul>
          {rows.map((r, i) => (
            <ListRow key={r.slug} as="li" href={`/w/profile/pay/${r.slug}`} last={i === rows.length - 1}>
              <span className="text-[16px] font-semibold">{r.label}</span>
              <span className="muted ml-auto min-w-0 truncate text-sm">
                {r.saved.length ? (r.saved.some((m) => m.is_preferred) ? "Preferred" : "Added") : "Add"}
              </span>
            </ListRow>
          ))}
        </ul>
      </Card>
      <p className="muted text-sm">Bank numbers are stored safely. You only ever see the last 4 digits.</p>
    </div>
  );
}
