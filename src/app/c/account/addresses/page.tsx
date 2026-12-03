import Link from "next/link";
import { ErrorCard } from "@/components/account/AccountShell";
import { addressLine, getSavedAddresses } from "@/lib/customer-ticket";
import { deleteSavedAddress } from "@/app/actions/customer-ticket";
import Button from "@/ui/Button";
import AddAddressForm from "./AddAddressForm";

// Saved addresses: offered on the request form, so you type them once.
export default async function SavedAddressesPage() {
  const { rows, error } = await getSavedAddresses();
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Link href="/c/account" className="flex min-h-11 items-center text-[15px] font-semibold text-[var(--c-muted)]">
        ‹ My account
      </Link>
      <h1 className="font-heading text-2xl font-bold">Saved addresses</h1>
      {error ? (
        <ErrorCard what="your saved addresses" message={error} />
      ) : rows.length === 0 ? (
        <p className="text-[15px] text-[var(--c-muted)]">No saved addresses yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((a) => (
            <li key={a.id} className="card card-pad flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-[16px] font-semibold text-[var(--c-text)]">{a.label}</p>
                <p className="text-[14px] text-[var(--c-muted)]">{addressLine(a)}</p>
              </div>
              <form action={deleteSavedAddress}>
                <input type="hidden" name="id" value={a.id} />
                <Button type="submit" variant="secondary">Remove</Button>
              </form>
            </li>
          ))}
        </ul>
      )}
      <section className="card card-pad flex flex-col gap-3">
        <h2 className="font-heading text-[18px] font-bold text-[var(--c-text)]">Add an address</h2>
        <AddAddressForm />
      </section>
    </div>
  );
}
