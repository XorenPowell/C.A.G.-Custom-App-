import NotificationSettingsView from "@/components/NotificationSettingsView";
import BackLink from "@/components/customer/BackLink";

export default function CustomerNotificationSettingsPage() {
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-4">
      <BackLink href="/c/notifications">Notifications</BackLink>
      <h1 className="cust-title">Notification settings</h1>
      <NotificationSettingsView />
    </div>
  );
}
