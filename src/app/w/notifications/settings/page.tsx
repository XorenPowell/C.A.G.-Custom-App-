import SubBar from "../../SubBar";
import NotificationSettingsView from "@/components/NotificationSettingsView";

export default function WorkerNotificationSettingsPage() {
  return (
    <>
      <SubBar title="Notification settings" back="/w/notifications" backLabel="Notifications" />
      <div className="pt-4">
        <NotificationSettingsView />
      </div>
    </>
  );
}
