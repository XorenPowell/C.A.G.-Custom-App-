"use client";

import { useEffect, useRef, useState } from "react";
import { searchCatalog, type CatalogHit } from "@/app/actions/catalog";
import { money } from "@/lib/format";

/** Type-to-search combobox over the Square catalog. Selecting is the only way to set the item. */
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
  const [hits, setHits] = useState<CatalogHit[] | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const t = setTimeout(async () => {
      const res = await searchCatalog(q);
      if (stale) return;
      setHits(res);
      setActive(0);
    }, q ? 200 : 0);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q, open]);

  // Close on an outside tap. Typed text that was not selected is dropped.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      setOpen(false);
      setQ("");
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function choose(h: CatalogHit) {
    onPick(h);
    setChanging(false);
    setOpen(false);
    setQ("");
  }

  function onKey(e: React.KeyboardEvent) {
    const n = hits?.length ?? 0;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      if (n) setActive((a) => (a + 1) % n);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (n) setActive((a) => (a - 1 + n) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && hits?.[active]) choose(hits[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQ("");
    }
  }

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
    <div className="field relative" ref={box}>
      <label className="label">Item</label>
      <input
        className="input"
        placeholder="Search items"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        autoComplete="off"
        value={q}
        autoFocus={changing}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKey}
      />
      {open && hits && (
        <ul
          role="listbox"
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-auto border border-[var(--color-line)] bg-[var(--color-surface)] shadow-lg"
        >
          {hits.length === 0 ? (
            <li className="px-3 py-3 text-sm text-[var(--color-muted)]">
              {q.trim()
                ? "No items match."
                : "No catalog items yet. A Local Admin can press Sync now in Admin > Catalog."}
            </li>
          ) : (
            hits.map((h, i) => (
              <li key={h.variation_id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  className={`flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${
                    i === active ? "bg-[var(--color-line)]" : ""
                  }`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(h)}
                >
                  <span className="min-w-0">
                    <span className="block font-semibold">{h.item}</span>
                    {h.variation && <span className="block text-xs text-[var(--color-muted)]">{h.variation}</span>}
                  </span>
                  <span className="mono shrink-0 text-right">
                    {money(h.price_cents / 100)}{h.hourly ? "/hr" : ""}
                    <span className="block text-xs text-[var(--color-muted)]">{h.hourly ? "Hourly" : "Flat"}</span>
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
