import { createClient } from "@/lib/supabase/server";
import { getTravelRate } from "@/lib/travel";
import TopBar from "@/components/TopBar";
import JobForm from "@/components/JobForm";
import { getLists, getSettings, partnershipReferralId } from "@/lib/data";
import { getEntitiesFull } from "@/lib/entities";
import { getPartnerships } from "@/lib/partnerships";

export default async function NewJobPage() {
  const [lists, entities, partnerships, settings] = await Promise.all([
    getLists(),
    getEntitiesFull(),
    getPartnerships(),
    getSettings(),
  ]);

  return (
    <>
      <TopBar title="New Job" back="/jobs" backLabel="Jobs" />
      <main className="page max-w-3xl">
        <JobForm
          job={null}
          lists={lists}
          entities={entities}
          partnerships={partnerships.map((p) => ({
            id: p.id,
            business_name: p.business_name,
          }))}
          settings={settings}
          partnershipReferralId={partnershipReferralId(lists)}
          travelRate={await getTravelRate(await createClient())}
        />
      </main>
    </>
  );
}
