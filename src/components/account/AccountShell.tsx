import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/ui/TopBar";
import { getMyProfile } from "@/lib/profile";
import { accountHomeFor } from "@/lib/account";

/** A sub-page of Account for any signed-in role: top bar with a back arrow, then the content. */
export default async function AccountShell({
  title,
  back,
  children,
}: {
  title: string;
  /** Where the arrow goes. Defaults to this role's account page. */
  back?: string;
  children: ReactNode;
}) {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  // Staff pages already have the app header (with its own back arrow), so a
  // second bar would stack two headers. Staff get a plain page title instead.
  if (me.role === "dispatcher" || me.role === "local_admin") {
    return (
      <main className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-4 pb-12">
        <div className="flex items-center gap-1">
          <Link
            href={back ?? accountHomeFor(me.role)}
            aria-label="Back"
            className="-ml-3 flex h-11 w-11 items-center justify-center text-[24px] leading-none text-[var(--c-text)]"
          >
            ‹
          </Link>
          <h1 className="font-heading text-xl font-bold">{title}</h1>
        </div>
        {children}
      </main>
    );
  }
  return (
    <>
      <TopBar
        title={title}
        left={
          <Link
            href={back ?? accountHomeFor(me.role)}
            aria-label="Back"
            className="flex h-11 w-11 items-center justify-center text-[24px] leading-none text-[var(--c-text)]"
          >
            ‹
          </Link>
        }
      />
      <main className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-4 px-4 pb-12 pt-4">{children}</main>
    </>
  );
}

export function ErrorCard({ what, message }: { what: string; message: string }) {
  return (
    <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
      Could not load {what}: {message}
    </p>
  );
}
