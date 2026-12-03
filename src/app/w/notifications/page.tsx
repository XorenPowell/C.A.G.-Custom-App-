import SubBar from "../SubBar";
import NotificationsView from "@/components/NotificationsView";

export default function WorkerNotificationsPage() {
  return (
    <>
      <SubBar title="Notifications" back="/w" backLabel="Jobs" />
      <div className="pt-4">
        <NotificationsView settingsHref="/w/notifications/settings" />
      </div>
    </>
  );
}
