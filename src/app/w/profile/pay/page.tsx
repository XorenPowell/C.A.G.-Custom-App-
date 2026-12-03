import Card from "@/ui/Card";
import SubBar from "../../SubBar";

export default function WorkerProfilePayPage() {
  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Pay details" back="/w/profile" backLabel="Back to profile" />
      <Card className="p-4">
        <p className="muted text-sm">Coming soon</p>
      </Card>
    </div>
  );
}
