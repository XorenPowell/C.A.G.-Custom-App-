import { listNotifications } from "@/lib/notifications";
import NotificationInbox from "@/components/NotificationInbox";

/** The inbox body shared by /notifications, /c/notifications and /w/notifications. */
export default async function NotificationsView({ settingsHref }: { settingsHref: string }) {
  const { rows, error } = await listNotifications();
  if (error) {
    return (
      <div className="card card-pad border-[var(--color-danger)]">
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          Could not load your notifications: {error}
        </p>
      </div>
    );
  }
  return <NotificationInbox rows={rows} settingsHref={settingsHref} />;
}
