import NotificationsView from "@/components/NotificationsView";

export default function CustomerNotificationsPage() {
  return (
    <>
      <h1 className="h2 mb-3">Notifications</h1>
      <NotificationsView settingsHref="/c/notifications/settings" />
    </>
  );
}
