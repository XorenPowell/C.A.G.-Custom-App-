import { notFound } from "next/navigation";
import SubBar from "../../../SubBar";
import { PAY_KINDS, getMyPayMethods } from "@/lib/worker-money";
import PayMethodForm from "./PayMethodForm";

export default async function WorkerPayMethodPage({ params }: { params: Promise<{ kind: string }> }) {
  const { kind: slug } = await params;
  const k = PAY_KINDS.find((x) => x.slug === slug);
  if (!k) notFound();

  let methods;
  try {
    methods = (await getMyPayMethods()).filter((m) => m.kind === k.kind);
  } catch (e) {
    return (
      <div className="flex flex-col gap-4">
        <SubBar title={k.label} back="/w/profile/pay" backLabel="Back to pay details" />
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load this: {e instanceof Error ? e.message : "try again"}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <SubBar title={k.label} back="/w/profile/pay" backLabel="Back to pay details" />
      {k.kind === "other" ? (
        <>
          {methods.map((m) => (
            <PayMethodForm key={m.id} kind={k.kind} handleLabel={k.handleLabel} method={m} />
          ))}
          <PayMethodForm key="new" kind={k.kind} handleLabel={k.handleLabel} method={null} />
        </>
      ) : (
        <PayMethodForm kind={k.kind} handleLabel={k.handleLabel} method={methods[0] ?? null} />
      )}
    </div>
  );
}
