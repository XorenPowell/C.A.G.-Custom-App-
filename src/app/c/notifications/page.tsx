import NotificationsView from "@/components/NotificationsView";
import BackLink from "@/components/customer/BackLink";

export default function CustomerNotificationsPage() {
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-4">
      <BackLink href="/c">Back</BackLink>
      <h1 className="cust-title">Notifications</h1>
      <NotificationsView settingsHref="/c/notifications/settings" />
    </div>
  );
}
