import AccountShell, { ErrorCard } from "@/components/account/AccountShell";
import { AddressForm } from "@/components/account/AccountForms";
import { getAccount } from "@/lib/account";

export default async function AccountAddressPage() {
  const { account, error } = await getAccount();
  return (
    <AccountShell title="Home address">
      {error || !account ? (
        <ErrorCard what="your address" message={error ?? "no profile found"} />
      ) : (
        <section className="card card-pad">
          <AddressForm
            line1={account.home_line1}
            line2={account.home_line2}
            city={account.home_city}
            state={account.home_state}
            zip={account.home_zip}
          />
        </section>
      )}
    </AccountShell>
  );
}
