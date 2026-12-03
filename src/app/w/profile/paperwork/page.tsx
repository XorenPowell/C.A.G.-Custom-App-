import ProfilePaperwork from "@/components/ProfilePaperwork";
import SubBar from "../../SubBar";

// Paperwork the worker has already signed. Same component and reads as the customer account page.
export default function WorkerPaperworkPage() {
  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Paperwork" back="/w/profile" backLabel="Back to profile" />
      <ProfilePaperwork />
    </div>
  );
}
