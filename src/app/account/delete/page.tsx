import AccountShell from "@/components/account/AccountShell";
import { DeleteAccountForm } from "@/components/account/AccountForms";

export default function AccountDeletePage() {
  return (
    <AccountShell title="Delete my account">
      <section className="card card-pad space-y-3 text-[15px]">
        <p className="font-semibold">This turns off your login. You cannot undo it yourself.</p>
        <p>
          We keep the records we have to: your jobs, payments and tax paperwork. The law and our accounting need them.
          We stop using your details to contact you.
        </p>
        <p>If you only want fewer messages, change them in Notification settings instead.</p>
      </section>
      <section className="card card-pad">
        <DeleteAccountForm />
      </section>
    </AccountShell>
  );
}
