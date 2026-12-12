import { addressLine, getSavedAddresses } from "@/lib/customer-ticket";
import { deleteSavedAddress } from "@/app/actions/customer-ticket";
import BackLink from "@/components/customer/BackLink";
import CustomerCard from "@/components/customer/CustomerCard";
import Button from "@/ui/Button";
import AddAddressForm from "./AddAddressForm";

// Saved addresses: offered on the request form, so you type them once.
export default async function SavedAddressesPage() {
  const { rows, error } = await getSavedAddresses();
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-4">
      <BackLink href="/c/account">Account</BackLink>
      <h1 className="cust-title">Saved addresses</h1>
      {error ? (
        <p role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">
          Could not load your saved addresses: {error}
        </p>
      ) : rows.length === 0 ? (
        <p className="cust-sub">No saved addresses yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((a) => (
            <li key={a.id}>
              <CustomerCard className="flex-row items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-bold">{a.label}</p>
                  <p className="text-[14px] text-[var(--c-muted)]">{addressLine(a)}</p>
                </div>
                <form action={deleteSavedAddress}>
                  <input type="hidden" name="id" value={a.id} />
                  <Button type="submit" variant="secondary">Remove</Button>
                </form>
              </CustomerCard>
            </li>
          ))}
        </ul>
      )}
      <CustomerCard>
        <h2 className="font-heading text-[18px] font-bold">Add an address</h2>
        <AddAddressForm />
      </CustomerCard>
    </div>
  );
}
