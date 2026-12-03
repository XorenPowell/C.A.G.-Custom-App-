import ProfileTasks from "@/components/ProfileTasks";
import SubBar from "../../SubBar";

// Paperwork sent to the worker that is not signed yet. Same component and reads as the customer account page.
export default function WorkerTasksPage() {
  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Tasks" back="/w/profile" backLabel="Back to profile" />
      <ProfileTasks />
    </div>
  );
}
