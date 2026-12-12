import Link from "next/link";

/** The "‹ Back" link at the top of a customer screen, in white over the photo. */
export default function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-11 items-center self-start text-[14px] font-medium text-white/85">
      ‹ {children}
    </Link>
  );
}
