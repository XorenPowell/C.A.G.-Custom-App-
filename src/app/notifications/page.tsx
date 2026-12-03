import TopBar from "@/components/TopBar";
import NotificationsView from "@/components/NotificationsView";

export default function NotificationsPage() {
  return (
    <>
      <TopBar title="Notifications" back={null} />
      <div className="mx-auto w-full max-w-2xl px-3 py-3 md:px-6">
        <NotificationsView settingsHref="/notifications/settings" />
      </div>
    </>
  );
}
