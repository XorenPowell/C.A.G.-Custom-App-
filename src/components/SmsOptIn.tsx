import Link from "next/link";

/**
 * The text-message opt-in: the box, the exact words the customer agrees to,
 * and the Terms and Privacy links directly under it. Unchecked unless the
 * caller says it was already agreed.
 */
export default function SmsOptIn({
  title,
  text,
  checked,
  onChange,
  name,
}: {
  title: string;
  /** The words shown and recorded, from src/lib/sms-consent.ts. */
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          name={name}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 size-6 flex-none accent-[var(--c-brand)]"
        />
        <span className="min-w-0 text-sm leading-relaxed text-[var(--c-muted)]">
          <strong className="mb-1 block text-[15px] text-[var(--c-text)]">{title}</strong>
          {text.replace(" See our Terms and Privacy Policy.", "")}
        </span>
      </label>
      <p className="pl-9 text-sm text-[var(--c-muted)]">
        See our{" "}
        <Link href="/terms#text-messages" className="font-semibold text-[var(--c-text)] underline">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy#text-messages" className="font-semibold text-[var(--c-text)] underline">
          Privacy Policy
        </Link>
        .
      </p>
    </div>
  );
}
