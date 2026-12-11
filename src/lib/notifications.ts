import "server-only";
import { createClient } from "@/lib/supabase/server";

export type NotificationRow = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  job_id: string | null;
  link: string | null;
  created_at: string;
  read_at: string | null;
};

export type NotificationSetting = {
  kind: string;
  label: string;
  description: string | null;
  in_app: boolean;
  send_text: boolean;
  send_email: boolean;
  send_push: boolean;
  locked: boolean;
};

export async function listNotifications(limit = 50): Promise<{ rows: NotificationRow[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, title, body, job_id, link, created_at, read_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as NotificationRow[], error: null };
}

export async function unreadCount(): Promise<number> {
  const supabase = await createClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);
  return count ?? 0;
}

export async function notificationSettings(): Promise<{ rows: NotificationSetting[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_notification_settings");
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as NotificationSetting[], error: null };
}
