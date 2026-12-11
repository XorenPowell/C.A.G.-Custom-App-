"use client";

import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import {
  addQuoteLine,
  deleteQuoteLine,
  searchCatalog,
  updateQuoteLine,
  type CatalogHit,
  type LineInput,
  type QuoteLine,
} from "@/app/actions/quote-lines";
import { money } from "@/lib/format";

const cents = (dollars: string) => Math.round((Number(dollars) || 0) * 100);
const dollars = (c: number) => (c / 100).toFixed(2);

function Row({
  line,
  editable,
  busy,
  onSave,
  onRemove,
}: {
  line: QuoteLine;
  editable: boolean;
  busy: boolean;
  onSave: (input: LineInput) => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(line.name);
  const [qty, setQty] = useState(String(line.qty));
  const [price, setPrice] = useState(dollars(line.unit_price_cents));
  const [note, setNote] = useState(line.note ?? "");
  const dirty =
    name !== line.name || Number(qty) !== line.qty || cents(price) !== line.unit_price_cents || note !== (line.note ?? "");

  return (
    <li className="flex flex-col gap-2 border-b border-[var(--c-border)] py-3 last:border-b-0">
      <div className="grid grid-cols-[1fr_72px_96px] gap-2">
        <input className="input" aria-label="Name" value={name} disabled={!editable} onChange={(e) => setName(e.target.value)} />
        <input
          className="input"
          aria-label="Quantity"
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={qty}
          disabled={!editable}
          onChange={(e) => setQty(e.target.value)}
        />
        <input
          className="input"
          aria-label="Unit price"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={price}
          disabled={!editable}
          onChange={(e) => setPrice(e.target.value)}
        />
      </div>
      <input className="input" aria-label="Note" placeholder="Note" value={note} disabled={!editable} onChange={(e) => setNote(e.target.value)} />
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="mono font-semibold">{money((Number(qty) || 0) * cents(price) / 100)}</span>
        {editable && (
          <span className="flex gap-2">
            {dirty && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() =>
                  onSave({ name, qty: Number(qty), unit_price_cents: cents(price), note: note || null })
                }
              >
                Save
              </button>
            )}
            <button type="button" className="btn btn-sm" disabled={busy} onClick={onRemove}>
              Remove
            </button>
          </span>
        )}
      </div>
    </li>
  );
}

export default function QuoteLines({ jobId, lines, editable }: { jobId: string; lines: QuoteLine[]; editable: boolean }) {
  const [pending, start] = useGlobalTransition();
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [custom, setCustom] = useState({ name: "", price: "" });

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Could not save.");
      else after?.();
    });
  }

  async function search(value: string) {
    setQ(value);
    setHits(value.trim() ? await searchCatalog(value) : []);
  }

  const total = lines.reduce((s, l) => s + Math.round(l.qty * l.unit_price_cents), 0);

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}
      {lines.length > 0 && (
        <ul>
          {lines.map((l) => (
            <Row
              key={`${l.id}:${l.name}:${l.qty}:${l.unit_price_cents}:${l.note ?? ""}`}
              line={l}
              editable={editable}
              busy={pending}
              onSave={(input) => run(() => updateQuoteLine(jobId, l.id, input))}
              onRemove={() => run(() => deleteQuoteLine(jobId, l.id))}
            />
          ))}
        </ul>
      )}
      {lines.length > 0 && (
        <div className="flex justify-between text-[15px] font-semibold">
          <span>Lines total</span>
          <span className="mono">{money(total / 100)}</span>
        </div>
      )}
      {editable ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <input
              className="input"
              placeholder="Search the catalog"
              aria-label="Search the catalog"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            {hits.length > 0 && (
              <ul className="flex flex-col">
                {hits.map((h) => (
                  <li key={h.variation_id}>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center justify-between gap-3 border-b border-[var(--c-border)] text-left text-sm"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () =>
                            addQuoteLine(jobId, {
                              name: h.label,
                              qty: 1,
                              unit_price_cents: h.price_cents ?? 0,
                              note: null,
                              catalog_variation_id: h.variation_id,
                            }),
                          () => {
                            setQ("");
                            setHits([]);
                          },
                        )
                      }
                    >
                      <span className="min-w-0">{h.label}</span>
                      <span className="mono shrink-0">{h.price_cents == null ? "Variable" : money(h.price_cents / 100)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid grid-cols-[1fr_96px_auto] gap-2">
            <input
              className="input"
              placeholder="Custom line"
              aria-label="Custom line name"
              value={custom.name}
              onChange={(e) => setCustom({ ...custom, name: e.target.value })}
            />
            <input
              className="input"
              placeholder="Price"
              aria-label="Custom line price"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={custom.price}
              onChange={(e) => setCustom({ ...custom, price: e.target.value })}
            />
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending || !custom.name.trim()}
              onClick={() =>
                run(
                  () => addQuoteLine(jobId, { name: custom.name, qty: 1, unit_price_cents: cents(custom.price), note: null }),
                  () => setCustom({ name: "", price: "" }),
                )
              }
            >
              + Add
            </button>
          </div>
        </div>
      ) : (
        lines.length === 0 && <p className="text-sm text-[var(--c-muted)]">No lines.</p>
      )}
    </div>
  );
}
