import { notificationSettings } from "@/lib/notifications";
import NotificationSettings from "@/components/NotificationSettings";

/** The settings body shared by each role's notification settings page. */
export default async function NotificationSettingsView() {
  const { rows, error } = await notificationSettings();
  if (error) {
    return (
      <div className="card card-pad border-[var(--color-danger)]">
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          Could not load your notification settings: {error}
        </p>
      </div>
    );
  }
  return <NotificationSettings settings={rows.filter((r) => r.kind !== "test")} />;
}
