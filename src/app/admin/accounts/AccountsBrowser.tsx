"use client";

import { useActionState, useState, useTransition } from "react";
import { changeLoginContacts, createAccount, deleteAccount, linkAccountData, setRole, setStatus, type ActionResult } from "./actions";

type Profile = {
  id: string;
  role: string;
  status: string;
  full_name: string;
  email: string | null;
  phone?: string | null;
  created_at: string;
};

const ROLE_OPTIONS = [
  { value: "customer", label: "Customer" },
  { value: "worker", label: "Worker" },
  { value: "dispatcher", label: "Dispatcher" },
  { value: "local_admin", label: "Local Admin" },
];

const ROLE_FILTERS = [{ value: "all", label: "All" }, ...ROLE_OPTIONS];

export default function AccountsBrowser({
  profiles,
  meId,
}: {
  profiles: Profile[];
  meId: string;
}) {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  // Only one account can have its delete confirm panel open at a time.
  const [openDeleteId, setOpenDeleteId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const visible = profiles.filter((p) => {
    if (roleFilter !== "all" && p.role !== roleFilter) return false;
    if (!q) return true;
    return (
      p.full_name.toLowerCase().includes(q) ||
      (p.email ?? "").toLowerCase().includes(q) ||
      (p.phone ?? "").replace(/\D/g, "").includes(q.replace(/\D/g, "") || "\u0000")
    );
  });

  return (
    <div className="space-y-4">
      <NewAccountCard />

      <section className="card">
        <div className="section-title">Accounts</div>
        <div className="card-pad">
          <input
            type="search"
            aria-label="Search name or email"
            placeholder="Search name or email"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="input"
          />

          <div className="mt-2 flex gap-1.5 overflow-x-auto whitespace-nowrap pb-1">
            {ROLE_FILTERS.map((r) => {
              const active = roleFilter === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRoleFilter(r.value)}
                  className={`pill shrink-0 ${active ? "pill-active" : ""}`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          {visible.length === 0 ? (
            <p className="muted mt-3 text-sm">No accounts match.</p>
          ) : (
            <>
              <div className="mt-3 hidden overflow-x-auto md:block">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((p) => (
                      <AccountEntry
                        key={p.id}
                        profile={p}
                        isMe={p.id === meId}
                        variant="row"
                        openDeleteId={openDeleteId}
                        onDeleteOpen={setOpenDeleteId}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 space-y-2 md:hidden">
                {visible.map((p) => (
                  <AccountEntry
                    key={p.id}
                    profile={p}
                    isMe={p.id === meId}
                    variant="card"
                    openDeleteId={openDeleteId}
                    onDeleteOpen={setOpenDeleteId}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function NewAccountCard() {
  const initial: ActionResult = { error: null };
  const [state, formAction, pending] = useActionState(createAccount, initial);

  return (
    <details className="card group">
      <summary className="section-title flex cursor-pointer list-none items-center justify-between gap-2">
        <span>New account</span>
        <span aria-hidden="true" className="text-[var(--text-faint)] group-open:rotate-180">▾</span>
      </summary>
      <form action={formAction} className="card-pad">
        <div className="field">
          <label className="label" htmlFor="acc-email">
            Email
          </label>
          <input id="acc-email" name="email" type="email" className="input" />
        </div>

        <div className="field mt-2">
          <label className="label" htmlFor="acc-phone">
            Phone
          </label>
          <input id="acc-phone" name="phone" type="tel" inputMode="tel" className="input" />
          <p className="muted mt-1 text-xs">Email, phone, or both. They sign in with either.</p>
        </div>

        <div className="field mt-2">
          <label className="label" htmlFor="acc-name">
            Full name
          </label>
          <input id="acc-name" name="full_name" type="text" required className="input" />
        </div>

        <div className="field mt-2">
          <label className="label" htmlFor="acc-role">
            Role
          </label>
          <select id="acc-role" name="role" defaultValue="customer" className="select">
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="field mt-2">
          <label className="label" htmlFor="acc-password">
            Temporary password (optional)
          </label>
          <input
            id="acc-password"
            name="password"
            type="password"
            minLength={8}
            autoComplete="new-password"
            className="input"
          />
          <p className="muted mt-1 text-xs">
            Leave blank and they verify their email or phone by code and choose their own password.
          </p>
        </div>

        {state.error && (
          <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">
            {state.error}
          </p>
        )}
        {state.ok && <p className="mt-3 text-sm text-[var(--color-good)]">{state.ok}</p>}

        <button type="submit" className="btn btn-primary btn-sm mt-3" disabled={pending}>
          Create account
        </button>
      </form>
    </details>
  );
}

function AccountEntry({
  profile,
  isMe,
  variant,
  openDeleteId,
  onDeleteOpen,
}: {
  profile: Profile;
  isMe: boolean;
  variant: "row" | "card";
  openDeleteId: string | null;
  onDeleteOpen: (id: string | null) => void;
}) {
  const [role, setLocalRole] = useState(profile.role);
  const [status, setLocalStatus] = useState(profile.status);
  const [message, setMessage] = useState<ActionResult | null>(null);
  const [typed, setTyped] = useState("");
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();

  const deactivated = status === "deactivated";
  const nextStatus = deactivated ? "active" : "deactivated";
  const blockedSelf = isMe && !deactivated;

  function changeRole(next: string) {
    const previous = role;
    setLocalRole(next);
    setMessage(null);
    startTransition(async () => {
      const result = await setRole(profile.id, next);
      if (result.error) setLocalRole(previous);
      setMessage(result);
    });
  }

  function changeStatus() {
    const previous = status;
    setLocalStatus(nextStatus);
    setMessage(null);
    startTransition(async () => {
      const result = await setStatus(profile.id, nextStatus);
      if (result.error) setLocalStatus(previous);
      setMessage(result);
    });
  }

  // If the stored role is not one of the known options, add it so the select can still show it.
  const roleChoices = ROLE_OPTIONS.some((r) => r.value === role)
    ? ROLE_OPTIONS
    : [...ROLE_OPTIONS, { value: role, label: role }];

  const roleSelect = (
    <select
      aria-label={`Role for ${profile.full_name}`}
      value={role}
      disabled={pending}
      onChange={(e) => changeRole(e.target.value)}
      className="select min-w-[9rem] text-sm"
    >
      {roleChoices.map((r) => (
        <option key={r.value} value={r.value}>
          {r.label}
        </option>
      ))}
    </select>
  );

  const statusPill = deactivated ? (
    <span className="badge muted">Deactivated</span>
  ) : (
    <span className="badge">Active</span>
  );

  const statusButton = (
    <button
      type="button"
      onClick={changeStatus}
      disabled={pending || blockedSelf}
      title={blockedSelf ? "You cannot deactivate your own account." : undefined}
      className="btn btn-sm"
    >
      {deactivated ? "Reactivate" : "Deactivate"}
    </button>
  );

  function linkData() {
    setMessage(null);
    startTransition(async () => {
      setMessage(await linkAccountData(profile.id));
    });
  }

  const linkButton = (
    <button type="button" onClick={linkData} disabled={pending} className="btn btn-sm">
      Link data
    </button>
  );

  const messageLine = message && (
    <p
      role={message.error ? "alert" : undefined}
      className={`text-xs ${message.error ? "text-[var(--color-danger)]" : "text-[var(--color-good)]"}`}
    >
      {message.error ?? message.ok}
    </p>
  );

  const email = profile.email ?? profile.phone ?? "";
  const confirming = openDeleteId === profile.id;
  const typedMatches = email !== "" && typed.trim().toLowerCase() === email.trim().toLowerCase();
  const confirmInputId = `delete-confirm-${profile.id}`;

  function openDelete() {
    setTyped("");
    setMessage(null);
    onDeleteOpen(profile.id);
  }

  function cancelDelete() {
    setTyped("");
    setMessage(null);
    onDeleteOpen(null);
  }

  function confirmDelete() {
    setMessage(null);
    startTransition(async () => {
      const result = await deleteAccount(profile.id, typed);
      setMessage(result);
      if (!result.error) {
        setTyped("");
        onDeleteOpen(null);
      }
    });
  }

  function saveContacts(formData: FormData) {
    setMessage(null);
    startTransition(async () => {
      const result = await changeLoginContacts(
        profile.id,
        String(formData.get("phone") ?? ""),
        String(formData.get("email") ?? ""),
      );
      setMessage(result);
      if (!result.error) setEditing(false);
    });
  }

  const contactButton = (
    <button type="button" onClick={() => setEditing((v) => !v)} disabled={pending} className="btn btn-sm">
      Contact
    </button>
  );

  const contactPanel = editing && (
    <form action={saveContacts} className="card card-pad mt-2 flex flex-col gap-2">
      <p className="muted text-xs">Their sign-in phone and email. Leave a field blank to keep it.</p>
      <input name="phone" type="tel" defaultValue={profile.phone ?? ""} placeholder="Phone" className="input" />
      <input name="email" type="email" defaultValue={profile.email ?? ""} placeholder="Email" className="input" />
      <button type="submit" disabled={pending} className="btn btn-sm self-start">
        Save
      </button>
    </form>
  );

  const deleteButton = (
    <button
      type="button"
      onClick={openDelete}
      disabled={pending || isMe}
      title={isMe ? "You cannot delete your own account." : undefined}
      className="btn btn-sm btn-danger"
    >
      Delete
    </button>
  );

  const confirmPanel = (
    <div className="card card-pad mt-2 space-y-2">
      <p className="text-sm">
        This deletes the login for {profile.full_name} ({email}) and cannot be undone. Their jobs and
        worker records stay, but lose the link to this login.
      </p>
      <div className="field">
        <label className="label" htmlFor={confirmInputId}>
          Type {email} to confirm
        </label>
        <input
          id={confirmInputId}
          type="text"
          autoComplete="off"
          value={typed}
          disabled={pending}
          onChange={(e) => setTyped(e.target.value)}
          className="input"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={confirmDelete}
          disabled={pending || !typedMatches}
          className="btn btn-sm btn-danger"
        >
          Delete permanently
        </button>
        <button type="button" onClick={cancelDelete} disabled={pending} className="btn btn-sm">
          Cancel
        </button>
      </div>
    </div>
  );

  if (variant === "row") {
    return (
      <>
        <tr>
          <td>{profile.full_name}</td>
          <td className="max-w-[24rem]">
            <div className="truncate whitespace-nowrap" title={profile.email ?? profile.phone ?? undefined}>
              {profile.email ?? profile.phone ?? "-"}
            </div>
          </td>
          <td>{roleSelect}</td>
          <td>{statusPill}</td>
          <td>
            <div className="flex flex-col items-start gap-1">
              <div className="flex flex-wrap gap-1">
                {linkButton}
                {contactButton}
                {statusButton}
                {deleteButton}
              </div>
              {messageLine}
            </div>
          </td>
        </tr>
        {editing && (
          <tr>
            <td colSpan={5}>{contactPanel}</td>
          </tr>
        )}
        {confirming && (
          <tr>
            <td colSpan={5}>{confirmPanel}</td>
          </tr>
        )}
      </>
    );
  }

  return (
    <div className="row-repeat">
      <div className="font-bold">{profile.full_name}</div>
      <div className="muted truncate text-xs" title={profile.email ?? profile.phone ?? undefined}>
        {profile.email ?? profile.phone ?? "-"}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {roleSelect}
        {statusPill}
      </div>
      <div className="mt-2 flex flex-col items-start gap-1">
        <div className="flex flex-wrap gap-1">
          {linkButton}
          {contactButton}
          {statusButton}
          {deleteButton}
        </div>
        {messageLine}
      </div>
      {contactPanel}
      {confirming && confirmPanel}
    </div>
  );
}
