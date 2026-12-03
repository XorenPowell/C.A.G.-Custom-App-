import { redirect } from "next/navigation";

// The Local Admin's job list is the Jobs page, with the dispatcher column and
// filter switched on. This old address still works.
export default function AdminJobsPage() {
  redirect("/jobs");
}
