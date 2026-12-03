import Link from "next/link";
import NotificationSettingsView from "@/components/NotificationSettingsView";

export default function CustomerNotificationSettingsPage() {
  return (
    <>
      <Link href="/c/notifications" className="btn btn-sm mb-3 inline-flex min-h-11 items-center">
        ‹ Notifications
      </Link>
      <h1 className="h2 mb-3">Notification settings</h1>
      <NotificationSettingsView />
    </>
  );
}
