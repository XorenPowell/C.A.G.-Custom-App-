import Link from "next/link";
import TopBar from "@/ui/TopBar";

/**
 * Top bar for a worker sub-page: a back arrow to the page above, and the
 * page title. Takes the main column's padding back so the bar runs full width.
 */
export default function SubBar({ title, back, backLabel }: { title: string; back: string; backLabel: string }) {
  return (
    <div className="-mx-4 -mt-4">
      <TopBar
        title={title}
        left={
          <Link
            href={back}
            aria-label={backLabel}
            className="flex h-11 w-11 items-center justify-center text-[24px] leading-none text-[var(--c-text)]"
          >
            ‹
          </Link>
        }
      />
    </div>
  );
}
