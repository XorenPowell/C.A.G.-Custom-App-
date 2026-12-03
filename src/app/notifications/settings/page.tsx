import TopBar from "@/components/TopBar";
import NotificationSettingsView from "@/components/NotificationSettingsView";

export default function NotificationSettingsPage() {
  return (
    <>
      <TopBar title="Notification settings" back="/notifications" backLabel="Inbox" />
      <div className="mx-auto w-full max-w-2xl px-3 py-3 md:px-6">
        <NotificationSettingsView />
      </div>
    </>
  );
}
