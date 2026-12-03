"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteZone, reassignZone, saveZone } from "./actions";

// Leaflet touches `window` when it loads, so it is imported inside an effect
// (client only), never at the top of this module's render path.

type LeafletNS = typeof import("leaflet");
type LeafletMap = import("leaflet").Map;
type LeafletLayerGroup = import("leaflet").LayerGroup;

export type BookOption = {
  id: string;
  name: string;
  owner_name: string;
};

export type ZoneRow = {
  id: string;
  book_id: string;
  label: string;
  points: { lat: number; lng: number }[];
};

type Point = { lat: number; lng: number };

type Message = { kind: "ok" | "error"; text: string };

const CHICAGO: [number, number] = [41.8781, -87.6298];
const TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = "© OpenStreetMap contributors";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default function ZoneMap({
  books,
  zones,
}: {
  books: BookOption[];
  zones: ZoneRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [points, setPoints] = useState<Point[]>([]);
  const [bookId, setBookId] = useState("");
  const [label, setLabel] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [zoneList, setZoneList] = useState<ZoneRow[]>(zones);
  const [listMessage, setListMessage] = useState<string | null>(null);

  // Keep the local list in step with the server whenever router.refresh()
  // brings fresh zones in.
  useEffect(() => {
    setZoneList(zones);
  }, [zones]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<LeafletNS | null>(null);
  const draftLayerRef = useRef<LeafletLayerGroup | null>(null);
  const zoneLayerRef = useRef<LeafletLayerGroup | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  // Create the map once, on the client.
  useEffect(() => {
    let cancelled = false;

    import("leaflet").then((L) => {
      if (cancelled || !containerRef.current) return;

      const map = L.map(containerRef.current, {
        center: CHICAGO,
        zoom: 11,
      });
      L.tileLayer(TILE_URL, {
        maxZoom: 19,
        attribution: ATTRIBUTION,
      }).addTo(map);

      map.on("click", (e) => {
        if (pendingRef.current) return;
        const next: Point = { lat: e.latlng.lat, lng: e.latlng.lng };
        setPoints((prev) => (prev.length >= 4 ? prev : [...prev, next]));
      });

      zoneLayerRef.current = L.layerGroup().addTo(map);
      draftLayerRef.current = L.layerGroup().addTo(map);
      leafletRef.current = L;
      mapRef.current = map;
      setMapReady(true);
    });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      draftLayerRef.current = null;
      zoneLayerRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Draw the draft: numbered pins, then lines, then a closed shape at four.
  useEffect(() => {
    const L = leafletRef.current;
    const group = draftLayerRef.current;
    if (!mapReady || !L || !group) return;

    group.clearLayers();
    points.forEach((p, i) => {
      L.marker([p.lat, p.lng], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          iconSize: [24, 24],
          iconAnchor: [12, 12],
          html: `<span style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:#1d4ed8;color:#fff;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.4);font:600 12px/1 sans-serif">${i + 1}</span>`,
        }),
      }).addTo(group);
    });

    const ring: [number, number][] = points.map((p) => [p.lat, p.lng]);
    if (points.length === 4) {
      L.polygon(ring, {
        color: "#1d4ed8",
        weight: 2,
        fillOpacity: 0.15,
      }).addTo(group);
    } else if (points.length > 1) {
      L.polyline(ring, { color: "#1d4ed8", weight: 2 }).addTo(group);
    }
  }, [points, mapReady]);

  // Draw every saved zone with its label and owner.
  useEffect(() => {
    const L = leafletRef.current;
    const group = zoneLayerRef.current;
    if (!mapReady || !L || !group) return;

    group.clearLayers();
    const ownerByBook = new Map(books.map((b) => [b.id, b.owner_name]));
    zoneList.forEach((z) => {
      const owner = ownerByBook.get(z.book_id) ?? "unknown dispatcher";
      const ring: [number, number][] = z.points.map((p) => [p.lat, p.lng]);
      L.polygon(ring, {
        color: "#047857",
        weight: 2,
        fillOpacity: 0.12,
      })
        .bindTooltip(escapeHtml(z.label), {
          permanent: true,
          direction: "center",
          className: "",
        })
        .bindPopup(
          `<strong>${escapeHtml(z.label)}</strong><br/>${escapeHtml(owner)}`,
        )
        .addTo(group);
    });
  }, [zoneList, books, mapReady]);

  const existingZone = zoneList.find((z) => z.book_id === bookId);
  const canSave =
    !pending &&
    bookId !== "" &&
    label.trim() !== "" &&
    points.length === 4;

  function chooseBook(id: string) {
    setBookId(id);
    setMessage(null);
    const existing = zoneList.find((z) => z.book_id === id);
    setLabel(existing ? existing.label : "");
  }

  function clearPoints() {
    if (pending) return;
    setPoints([]);
  }

  function save() {
    if (!canSave) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await saveZone(bookId, label.trim(), points);
        if (res.error) {
          setMessage({ kind: "error", text: res.error });
          return;
        }
        setMessage({ kind: "ok", text: res.ok ?? "Zone saved." });
        setPoints([]);
        router.refresh();
      } catch (err) {
        setMessage({
          kind: "error",
          text: err instanceof Error ? err.message : "Could not save the zone.",
        });
      }
    });
  }

  function removeZone(id: string) {
    setZoneList((prev) => prev.filter((z) => z.id !== id));
  }

  function moveZone(id: string, bookId: string) {
    setZoneList((prev) =>
      prev.map((z) => (z.id === id ? { ...z, book_id: bookId } : z)),
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-[2fr_1fr]">
        <div className="space-y-2">
          <div
            ref={containerRef}
            className="h-[70vh] w-full overflow-hidden rounded-md border md:h-[60vh]"
          />
          <div className="flex items-center justify-between gap-3">
            <p className="muted text-sm" aria-live="polite">
              {points.length} of 4 points
            </p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={clearPoints}
              disabled={pending || points.length === 0}
            >
              Clear points
            </button>
          </div>
        </div>

        <div className="card card-pad h-fit space-y-3">
          <h2 className="font-heading text-base font-bold">New zone</h2>

          <div>
            <label htmlFor="zone-book" className="label">
              Dispatcher
            </label>
            <select
              id="zone-book"
              className="w-full rounded-md border px-3 py-2 text-sm"
              value={bookId}
              onChange={(e) => chooseBook(e.target.value)}
              disabled={pending}
            >
              <option value="" disabled>
                Choose a dispatcher
              </option>
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  {`${b.name} (${b.owner_name})`}
                </option>
              ))}
            </select>
            {existingZone && (
              <p className="muted mt-1 text-xs">
                Saving replaces this dispatcher&apos;s current zone.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="zone-label" className="label">
              Zone label
            </label>
            <input
              id="zone-label"
              type="text"
              required
              placeholder="e.g. Northside"
              className="w-full rounded-md border px-3 py-2 text-sm"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              disabled={pending}
            />
          </div>

          <button
            type="button"
            className="btn"
            onClick={save}
            disabled={!canSave}
          >
            {pending ? "Saving..." : "Save zone"}
          </button>

          {message && (
            <p
              role={message.kind === "error" ? "alert" : "status"}
              className={
                message.kind === "error"
                  ? "rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-700"
                  : "rounded-md border border-green-300 bg-green-50 p-2 text-sm text-green-700"
              }
            >
              {message.text}
            </p>
          )}
        </div>
      </div>

      <div>
        <h2 className="font-heading text-base font-bold">Saved zones</h2>
        {listMessage && (
          <p
            role="status"
            className="mt-2 rounded-md border border-green-300 bg-green-50 p-2 text-sm text-green-700"
          >
            {listMessage}
          </p>
        )}
        {zoneList.length === 0 ? (
          <p className="muted mt-1 text-sm">No zones drawn yet.</p>
        ) : (
          <div className="mt-2 grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {zoneList.map((z) => (
              <ZoneCard
                key={z.id}
                zone={z}
                books={books}
                onDeleted={removeZone}
                onMoved={moveZone}
                onNotice={setListMessage}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ZoneCard({
  zone,
  books,
  onDeleted,
  onMoved,
  onNotice,
}: {
  zone: ZoneRow;
  books: BookOption[];
  onDeleted: (id: string) => void;
  onMoved: (id: string, bookId: string) => void;
  onNotice: (text: string) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);

  const owner =
    books.find((b) => b.id === zone.book_id)?.owner_name ?? "unknown dispatcher";
  const moveOptions = books.filter((b) => b.id !== zone.book_id);

  function confirmDelete() {
    setError(null);
    startTransition(async () => {
      try {
        const res = await deleteZone(zone.id);
        if (res.error) {
          setError(res.error);
          return;
        }
        onDeleted(zone.id);
        onNotice(res.ok ?? "Zone deleted.");
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not delete the zone.");
      }
    });
  }

  function move() {
    if (pending || target === "") return;
    const bookId = target;
    setError(null);
    startTransition(async () => {
      try {
        const res = await reassignZone(zone.id, bookId);
        if (res.error) {
          setError(res.error);
          return;
        }
        onMoved(zone.id, bookId);
        onNotice(res.ok ?? "Zone moved to the new dispatcher.");
        setTarget("");
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not move the zone.");
      }
    });
  }

  return (
    <div className="card card-pad space-y-2">
      <div className="font-heading text-base font-bold">{zone.label}</div>
      <div className="muted text-sm">{owner}</div>
      <div className="muted text-xs">{zone.points.length} points</div>

      {confirming ? (
        <div className="space-y-2 rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-700">
          <p>
            Delete the {zone.label} zone for {owner}? The area goes back to
            unassigned.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={confirmDelete}
              disabled={pending}
            >
              {pending ? "Deleting..." : "Delete zone"}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setConfirming(false)}
              disabled={pending}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => {
              setError(null);
              setConfirming(true);
            }}
            disabled={pending}
          >
            Delete
          </button>
        </div>
      )}

      {moveOptions.length > 0 ? (
        <div>
          <label htmlFor={`move-${zone.id}`} className="label">
            Move to
          </label>
          <div className="flex flex-wrap gap-2">
            <select
              id={`move-${zone.id}`}
              className="w-full rounded-md border px-3 py-2 text-sm sm:w-auto sm:flex-1"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={pending}
            >
              <option value="" disabled>
                Choose a dispatcher
              </option>
              {moveOptions.map((b) => (
                <option key={b.id} value={b.id}>
                  {`${b.name} (${b.owner_name})`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              onClick={move}
              disabled={pending || target === ""}
            >
              Move
            </button>
          </div>
        </div>
      ) : (
        <p className="muted text-xs">No other dispatcher to move this zone to.</p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-700"
        >
          {error}
        </p>
      )}
    </div>
  );
}
