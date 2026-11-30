import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

/**
 * Loads data, reloads when the screen comes back into focus, and optionally
 * polls. A failed load is reported as an error, never as an empty list
 * (canvas 5.4.1).
 */
export function useLive<T>(fn: () => Promise<T>, deps: unknown[], pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async () => {
    try {
      const r = await fnRef.current();
      setData(r);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    reload();
    if (!pollMs) return;
    const t = setInterval(reload, pollMs);
    return () => clearInterval(t);
  }, [reload, pollMs]);

  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  return { data, error, loading, reload };
}

/** Runs an action, then reloads; returns an error message or null. */
export async function act(fn: () => PromiseLike<unknown>, after?: () => unknown): Promise<string | null> {
  try {
    const r = (await fn()) as { error?: { message: string } | null } | undefined;
    if (r && typeof r === 'object' && 'error' in r && r.error) return r.error.message;
    await after?.();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** "15:00:00" → "3:00 PM". */
export function fmtTime(t: string | null | undefined): string {
  if (!t) return '';
  const [hh, mm] = t.split(':');
  const h = Number(hh);
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}
/** Arrival as "3:00 PM" or "3:00–5:00 PM". */
export function fmtArrival(start: string | null | undefined, end?: string | null): string {
  if (!start) return 'Time to confirm';
  if (!end || end === start) return fmtTime(start);
  const a = fmtTime(start), b = fmtTime(end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}
/** "2026-11-24" → "Tue 24 Nov". */
export function fmtDay(d: string | null | undefined): string {
  if (!d) return 'Date to confirm';
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
}
export const clockOf = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
export const money0 = (n: number | null | undefined) => `$${Math.round(Number(n ?? 0)).toLocaleString('en-US')}`;
export const money2 = (n: number | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;
