import Card from "@/ui/Card";
import SubBar from "../../SubBar";
import { getMyUnavailable } from "@/lib/worker-money";
import AvailabilityForm from "./AvailabilityForm";

export default async function WorkerAvailabilityPage() {
  let blocks;
  try {
    blocks = await getMyUnavailable();
  } catch (e) {
    return (
      <div className="flex flex-col gap-4">
        <SubBar title="Times I can't work" back="/w/profile" backLabel="Back to profile" />
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your times: {e instanceof Error ? e.message : "try again"}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Times I can't work" back="/w/profile" backLabel="Back to profile" />
      <p className="muted text-sm">Anything you don't block out counts as open. Your dispatcher sees these on your profile.</p>
      <Card className="p-4">
        <AvailabilityForm blocks={blocks} />
      </Card>
    </div>
  );
}
