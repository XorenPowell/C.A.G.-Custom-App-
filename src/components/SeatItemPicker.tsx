"use client";

import { useEffect, useState } from "react";
import { searchCatalog, type CatalogHit } from "@/app/actions/catalog";
import { money } from "@/lib/format";

/** Type-to-search over the Square catalog. Choosing an item hands it up; the seat's pay follows from it. */
export default function SeatItemPicker({
  name,
  price,
  hourly,
  onPick,
}: {
  /** The chosen item's name, or "" when none. */
  name: string;
  price: number | null;
  hourly: boolean;
  onPick: (hit: CatalogHit) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CatalogHit[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(async () => {
      const res = await searchCatalog(q);
      if (!stale) setHits(res);
    }, 200);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, open]);

  if (name && !changing) {
    return (
      <div className="field flex items-center justify-between gap-2">
        <span className="min-w-0 text-sm">
          <span className="font-semibold">{name}</span>
          {price !== null && (
            <span className="mono ml-2">
              {money(price)}
              {hourly ? "/hr" : ""}
            </span>
          )}
        </span>
        <button type="button" className="btn btn-sm shrink-0" onClick={() => setChanging(true)}>
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="field relative">
      <label className="label">Item</label>
      <input
        className="input"
        placeholder="Search items"
        value={q}
        autoFocus={changing}
        onFocus={() => setOpen(true)}
        onChange={(e) => setQ(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && hits.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-10 max-h-64 overflow-auto border border-[var(--color-line)] bg-[var(--color-surface)]">
          {hits.map((h) => (
            <li key={h.variation_id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 px-2 py-2 text-left text-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(h);
                  setChanging(false);
                  setOpen(false);
                  setQ("");
                }}
              >
                <span className="min-w-0">{h.name}</span>
                <span className="mono shrink-0">
                  {money(h.price_cents / 100)}
                  {h.hourly ? "/hr" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
