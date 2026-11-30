"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  createPreset,
  deletePreset,
  setRolePreset,
  updatePreset,
  type ActionResult,
} from "./actions";

export type ModuleRow = { key: string; label: string };
export type PresetRow = {
  id: string;
  name: string;
  description: string | null;
  moduleKeys: string[];
};
export type RoleRow = { role: string; preset_id: string | null };

// Local Admin is not listed: it always has every module.
const ROLES = [
  { key: "customer", label: "Customer" },
  { key: "worker", label: "Worker" },
  { key: "dispatcher", label: "Dispatcher" },
] as const;

type Editor = { mode: "new" } | { mode: "edit"; presetId: string };

function byName(a: PresetRow, b: PresetRow) {
  return a.name.localeCompare(b.name);
}

export default function PresetsBrowser({
  modules,
  presets,
  rolePresets,
}: {
  modules: ModuleRow[];
  presets: PresetRow[];
  rolePresets: RoleRow[];
}) {
  const router = useRouter();

  // Local copies of the server data, so changes show without a reload.
  const [list, setList] = useState<PresetRow[]>(presets);
  const [seenPresets, setSeenPresets] = useState(presets);
  if (presets !== seenPresets) {
    // Fresh server data arrived (after a create and router.refresh): take it.
    setSeenPresets(presets);
    setList(presets);
  }
  const [roles, setRoles] = useState<RoleRow[]>(rolePresets);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editorMessage, setEditorMessage] = useState<ActionResult | null>(null);
  const [listMessage, setListMessage] = useState<string | null>(null);
  const [roleMessages, setRoleMessages] = useState<Record<string, ActionResult>>({});
  const [editorPending, startEditorTransition] = useTransition();
  const [rolePending, startRoleTransition] = useTransition();

  function openNew() {
    setEditor({ mode: "new" });
    setName("");
    setDescription("");
    setSelected([]);
    setConfirmingDelete(false);
    setEditorMessage(null);
    setListMessage(null);
  }

  function openPreset(p: PresetRow) {
    setEditor({ mode: "edit", presetId: p.id });
    setName(p.name);
    setDescription(p.description ?? "");
    setSelected(p.moduleKeys);
    setConfirmingDelete(false);
    setEditorMessage(null);
    setListMessage(null);
  }

  function closeEditor() {
    setEditor(null);
    setConfirmingDelete(false);
    setEditorMessage(null);
  }

  function toggleModule(key: string) {
    setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  function save() {
    if (!editor) return;
    const target = editor;
    const nextName = name;
    const nextDescription = description;
    const keys = selected;
    setEditorMessage(null);

    startEditorTransition(async () => {
      if (target.mode === "new") {
        const result = await createPreset(nextName, nextDescription, keys);
        if (result.error) {
          setEditorMessage(result);
          return;
        }
        // The create action does not return the new id, so re-read the page data.
        setEditor(null);
        setConfirmingDelete(false);
        setListMessage(result.ok ?? null);
        router.refresh();
        return;
      }

      const result = await updatePreset(target.presetId, nextName, nextDescription, keys);
      if (result.error) {
        setEditorMessage(result);
        return;
      }
      const trimmedName = nextName.trim();
      const trimmedDescription = nextDescription.trim() || null;
      setList((prev) =>
        prev
          .map((p) =>
            p.id === target.presetId
              ? { ...p, name: trimmedName, description: trimmedDescription, moduleKeys: keys }
              : p,
          )
          .sort(byName),
      );
      setEditorMessage(result);
    });
  }

  function confirmDelete() {
    if (!editor || editor.mode !== "edit") return;
    const presetId = editor.presetId;
    setEditorMessage(null);

    startEditorTransition(async () => {
      const result = await deletePreset(presetId);
      if (result.error) {
        setEditorMessage(result);
        setConfirmingDelete(false);
        return;
      }
      setList((prev) => prev.filter((p) => p.id !== presetId));
      // The database clears role links to a deleted preset; mirror that here.
      setRoles((prev) =>
        prev.map((r) => (r.preset_id === presetId ? { ...r, preset_id: null } : r)),
      );
      setEditor(null);
      setConfirmingDelete(false);
      setListMessage(result.ok ?? null);
    });
  }

  function changeRole(role: string, value: string) {
    const presetId = value === "" ? null : value;
    startRoleTransition(async () => {
      const result = await setRolePreset(role, presetId);
      setRoleMessages((prev) => ({ ...prev, [role]: result }));
      if (!result.error) {
        setRoles((prev) => prev.map((r) => (r.role === role ? { ...r, preset_id: presetId } : r)));
      }
    });
  }

  const editing =
    editor?.mode === "edit" ? (list.find((p) => p.id === editor.presetId) ?? null) : null;

  return (
    <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
      <div className="card card-pad">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-heading text-base font-bold">Presets</h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
            New preset
          </button>
        </div>

        {listMessage && <p className="mb-2 text-sm text-[var(--color-good)]">{listMessage}</p>}

        {list.length === 0 ? (
          <p className="muted text-sm">No presets yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((p) => {
              const active = editor?.mode === "edit" && editor.presetId === p.id;
              const labels = modules.filter((m) => p.moduleKeys.includes(m.key));
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => openPreset(p)}
                    className={`block w-full rounded-[var(--radius-btn)] border p-3 text-left ${
                      active
                        ? "border-[var(--pill-active-border)] bg-[var(--pill-active-bg)]"
                        : "border-[var(--pill-border)] bg-[var(--pill-bg)] hover:bg-[var(--pill-active-bg)]"
                    }`}
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{p.name}</span>
                      <span className="muted text-xs">
                        {labels.length} {labels.length === 1 ? "module" : "modules"}
                      </span>
                    </span>
                    {labels.length > 0 && (
                      <span className="mt-2 flex gap-1.5 overflow-x-auto whitespace-nowrap pb-0.5">
                        {labels.map((m) => (
                          <span key={m.key} className="pill shrink-0">
                            {m.label}
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {editor && (
          <div className="mt-4 border-t border-[var(--color-line)] pt-4">
            <h3 className="font-heading mb-3 text-sm font-bold">
              {editing ? `Edit ${editing.name}` : "New preset"}
            </h3>

            <div className="flex flex-col gap-3">
              <div className="field">
                <label className="label" htmlFor="preset-name">
                  Name
                </label>
                <input
                  id="preset-name"
                  type="text"
                  required
                  value={name}
                  disabled={editorPending}
                  onChange={(e) => setName(e.target.value)}
                  className="input"
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="preset-description">
                  Description (optional)
                </label>
                <input
                  id="preset-description"
                  type="text"
                  value={description}
                  disabled={editorPending}
                  onChange={(e) => setDescription(e.target.value)}
                  className="input"
                />
              </div>

              <fieldset className="field">
                <legend className="label">Modules</legend>
                <div className="grid grid-cols-1 gap-2">
                  {modules.map((m) => (
                    <label key={m.key} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.includes(m.key)}
                        disabled={editorPending}
                        onChange={() => toggleModule(m.key)}
                      />
                      {m.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            {editorMessage?.error && (
              <p className="mt-3 text-sm text-[var(--color-danger)]">{editorMessage.error}</p>
            )}
            {editorMessage?.ok && (
              <p className="mt-3 text-sm text-[var(--color-good)]">{editorMessage.ok}</p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={save}
                disabled={editorPending}
              >
                Save
              </button>

              {editing && !confirmingDelete && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={editorPending}
                >
                  Delete
                </button>
              )}

              <button
                type="button"
                className="btn btn-sm"
                onClick={closeEditor}
                disabled={editorPending}
              >
                Close
              </button>
            </div>

            {editing && confirmingDelete && (
              <div className="mt-3 rounded-[var(--radius-btn)] border border-[var(--color-danger)] p-3">
                <p className="text-sm">
                  Delete {editing.name}? Roles that use it will lose their modules.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={confirmDelete}
                    disabled={editorPending}
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setConfirmingDelete(false)}
                    disabled={editorPending}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card card-pad">
        <h2 className="font-heading mb-3 text-base font-bold">Roles</h2>
        <ul className="flex flex-col divide-y divide-[var(--color-line)]">
          {ROLES.map((r) => {
            const row = roles.find((x) => x.role === r.key);
            const message = roleMessages[r.key];
            return (
              <li key={r.key} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor={`role-${r.key}`} className="font-semibold">
                    {r.label}
                  </label>
                  <select
                    id={`role-${r.key}`}
                    className="select text-sm"
                    value={row?.preset_id ?? ""}
                    disabled={rolePending}
                    onChange={(e) => changeRole(r.key, e.target.value)}
                  >
                    <option value="">No modules</option>
                    {list.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {message?.error && (
                  <p className="mt-1 text-sm text-[var(--color-danger)]">{message.error}</p>
                )}
                {message?.ok && !message.error && (
                  <p className="mt-1 text-sm text-[var(--color-good)]">{message.ok}</p>
                )}
              </li>
            );
          })}

          <li className="py-3 last:pb-0">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold">Local Admin</span>
              <span className="muted text-sm">Every module, always</span>
            </div>
          </li>
        </ul>
      </div>
    </div>
  );
}
