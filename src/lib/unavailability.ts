import { dateLongDisplay, timeDisplay } from "@/lib/format";

/** One "can't work" block a worker set (entity_unavailability). */
export type UnavailableBlock = {
  id: string;
  on_date: string | null;
  end_date: string | null;
  weekday: number | null;
  start_time: string | null;
  end_time: string | null;
  label: string | null;
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Every Monday · 9:00 AM to 1:00 PM", "Fri, Dec 5 · All day". */
export function describeUnavailable(b: UnavailableBlock): string {
  const when =
    b.weekday !== null
      ? `Every ${DAYS[b.weekday]}`
      : b.end_date && b.end_date !== b.on_date
        ? `${dateLongDisplay(b.on_date)} to ${dateLongDisplay(b.end_date)}`
        : dateLongDisplay(b.on_date);
  const time = b.start_time && b.end_time ? `${timeDisplay(b.start_time)} to ${timeDisplay(b.end_time)}` : "All day";
  return `${when} · ${time}`;
}
