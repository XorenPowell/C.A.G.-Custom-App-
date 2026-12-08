# Shared brief for every build agent (2026-12-03)

You are adding features to the CAG App: the jobs and dispatch app for Call A Guy Chicago (moving, assembly, junk haul, cleaning). It's Next.js 16 + React 19 + Tailwind 4 on Supabase, phone-first. Roles: customer (`/c`), worker (`/w`), dispatcher and Local Admin (staff, `/` and `/admin`). Later a thin Expo shell wraps the site in a web view and adds push, location and battery.

The product owner's decisions are in `C:\Users\owner\Documents\CAGC -  V2 APP\Xoren Files\CAG APP - what's missing.md` under "Your answers". Read the part for your task.

## Hard rules
1. **Read first.** `AGENTS.md` says this Next.js has breaking changes. Before writing route handlers, server actions, `proxy.ts` or layouts, read the matching guide in `node_modules/next/dist/docs/`. Read every file fresh before editing it.
2. **Additive only.**
   - Never edit or delete an existing migration file. Never drop or rename a column, table or function the app uses.
   - `create or replace function` is fine when you keep the old behaviour and add to it.
   - Don't delete existing UI. Add to it, or link to new screens.
3. **Your migration number is fixed** (see your task). The file is `supabase/migrations/<NNN>_<name>.sql`.
   - Start it with the same header comment style as `074_alerts.sql` (what it adds, and "Safe to re-run").
   - It must be safe to re-run: `if not exists`, `create or replace`, `drop policy if exists` before `create policy`, `on conflict do nothing` for seed rows.
4. **Do NOT run SQL against the database.** Don't run any `supabase` CLI command that changes anything. The lead applies migrations after review. You can't test against the live DB, so read the existing migrations carefully: table and column names must match what's there (`schema.sql` may be stale; the migrations are the truth).
5. **Logic lives in the database** (RLS, `security definer` functions with `set search_path = public`, views).
   - Every new table gets RLS enabled and explicit policies. Customers see only their own rows; workers see only rows for jobs they are on or were offered; staff see operational rows.
   - Check role with the same helpers the existing migrations use (look in 034, 046, 048, 050 for `is_staff()`, `is_local_admin()`, `my_entity_id()` or similar). Don't invent new ones if old ones exist.
   - Money and permission checks never live only in the client.
6. **App code conventions.**
   - Server actions go in `src/app/actions/<area>.ts` (or the area's own `actions.ts`).
   - Data reads go in `src/lib/<area>.ts`. Dates use `src/lib/dates.ts` (America/Chicago; never derive a date from UTC).
   - UI uses the existing kit and classes: look at `src/ui/`, `globals.css` (`--c-*` / `--color-*` variables) and existing screens such as `src/app/w/profile/page.tsx` and `src/app/w/jobs/[id]/page.tsx`, and copy their patterns.
   - 44px tap targets, native form controls, no hover-only UI, every colour from CSS variables.
   - Motion: none, apart from what's already there.
   - Sub-pages of `/w` use `SubBar` (back arrow + title). Sub-page prefixes are listed in `src/ui/nav.ts`.
7. **A failed load says it failed.** It never shows as an empty list (copy the error card pattern in `src/app/c/page.tsx`).
8. **Wording:** short and plain, in the owner's voice. "Your quote", "Does this new time work for you?" No jargon.
9. **Don't touch:** `mobile/`, `.env*`, `.claude/`, `supabase/.temp/`, existing migrations, other agents' files (listed in your task).
10. **Before you finish,** run `npm run typecheck`. Fix errors in your own files. If errors are in files you don't own (another agent is working in parallel), list them and leave them alone. **Do not commit. Do not run the dev server.**
11. **Report back** in under 400 words:
    - every file added or changed;
    - what the migration adds (tables, columns, functions, policies);
    - anything you guessed or couldn't verify;
    - anything the lead must set up (env vars, storage buckets, Vault secrets).

## Shared pieces other agents build (use them; don't rebuild them)
- **Notifications (079, agent A1):** SQL function `notify(p_profile uuid, p_kind text, p_title text, p_body text, p_job uuid default null, p_link text default null)`. It writes the in-app notification and queues text and email according to the person's settings. Also `notify_job_crew(p_job uuid, p_kind text, p_title text, p_body text)` (every active worker on the job) and `notify_job_dispatcher(p_job uuid, ...)`. Call these from your SQL functions. New notification kinds are seeded into `notification_kinds` (kind, label, description, default channels) with `on conflict do nothing`. If A1's migration isn't in the tree yet, write your calls exactly to these signatures anyway.
- **Soft alert (A1):** `src/ui/SoftAlert.tsx`. Props: `{ open, title, message, actionLabel?, actionHref?, onClose }`. Use it when someone can't do something yet. Always say how to fix it ("Sign the customer agreement first: Account → Agreements").
- **Change history (080, agent A2):** a trigger logs job edits to `job_changes`. You don't need to log job field edits yourself.
- **Next actions (081, A2):** `scheduled_actions` gains `importance` ('normal' | 'urgent') and the kind `quote_change`.
