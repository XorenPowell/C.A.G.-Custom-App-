import TopBar from "@/components/TopBar";
import { getSettings } from "@/lib/data";
import { sanitizeThemeOverrides } from "@/lib/theme";
import AppearanceEditor from "./AppearanceEditor";

export default async function AppearancePage() {
  const settings = await getSettings();
  return (
    <>
      <TopBar title="Appearance" back="/settings" backLabel="Settings" />
      <main className="page max-w-2xl">
        <AppearanceEditor overrides={sanitizeThemeOverrides(settings.theme_overrides ?? {})} />
      </main>
    </>
  );
}
