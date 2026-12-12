# Handoff: CAG App, next chat

You are picking up the CAG App, the jobs and dispatch app for Call A Guy Chicago (moving, assembly, junk haul, cleaning and more). We compete with Lugg and TaskRabbit, so every role (dispatcher, Local Admin, worker, customer) should feel like a polished consumer app: DoorDash, Uber, Lugg.

## The app
- Next.js 16 + React 19 + Tailwind 4 on Supabase, deployed by Vercel from `main` to app.callaguychicago.com. This Next.js has breaking changes: read `AGENTS.md` and `node_modules/next/dist/docs/` before writing code.
- Roles: dispatcher and Local Admin (staff, `/`), worker (`/w`), customer (`/c`). Login is `/login` (phone, or email for staff).
- Phone-first web app. Later it gets wrapped as a thin Expo/EAS shell (`mobile/`, don't touch) that loads the site in a web view and adds location, battery and push. So: 44px tap targets, safe areas, `100dvh`, native form controls, no hover-only UI, every colour/radius/font from CSS variables.

## Where things stand
- Design phase (paused): the "Bright" theme is built. Figma: https://www.figma.com/design/9YriQjzcKpyGKCCjIjJvu6 (Bright = middle row). Tokens are in `src/app/globals.css` (`--c-*`), the kit is in `src/ui/`, nav config is in `src/ui/nav.ts`, and Settings → Appearance edits the Bright tokens.
- Local commits `78bb796..4ba8b3f` (backup branch `backup/bright-redesign-2026-12-03`). Check whether I've pushed.
- Logic backlog, waiting for a logic chat:
  1. Adding a worker in Roster creates their login account (LA only).
  2. Individual / Crew toggle per worker on the roster record (LA only). `entities.entity_kind` exists, but nothing sets it.
  3. Worker Profile data: photo upload, home address, rates & skills. Pay is "coming soon". The `/w/profile` pages already have placeholders.
  4. Forced password change on first sign-in for every user (new password typed twice). `profiles.must_change_password` is set but never enforced.
  5. Check that a worker can read their own `entities` row (RLS), or the My crew button on Profile stays hidden.
- Open design questions: should the background glow follow the Appearance settings (my recommendation) or stay fixed at muted colours? Should booked customer jobs still show the estimate?

## How I like to work
- Speak plainly, in my words. Short answers, one screen or one thing at a time, clickable file links.
- Design is only what the data looks like. What users can do, modules, permissions and data are logic. Keep the two separate. A design chat never changes logic, and a logic chat doesn't restyle.
- In a design/front-end chat: no edits to `src/app/actions/*`, `src/app/w/actions.ts`, `src/app/admin/*/actions.ts`, `src/lib/*` data and calculation code, `src/proxy.ts`, `supabase/`. No SQL. If a design needs data a screen lacks, stop and tell me.
- Nothing may be overwritten or lost: only add commits, never reset, rebase, amend or force, and read files fresh before editing.
- Git: commit locally when `npm run typecheck` passes, adding specific files. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.env*`, `.claude/launch.json`, `supabase/.temp/`. Leave `docs/` untracked. I push to `main` myself.
- Never type passwords. I sign in myself in the browser pane.
- I often rapid-fire fixes with screenshots from my iPhone. I like a Haiku subagent doing the hands-on work with a strict brief, while you check its work (typecheck, git diff, browser at 375px) before telling me it's done. Never say something works without checking it.
- Watch for the classic mobile bugs: content past the right edge, the whole page scrolling or rubber-banding instead of the content area, two stacked headers, bars covering content.
- Approved motion only: quick fades between screens, the blue press fill on buttons (press, never hover), the slow muted background blob, and the pulsing "Booked today" dot. Respect reduced motion.
- I'm usage-conscious: keep token use lean.

- Customer native feel (2026-12-12): Home v2 describe-the-job card, talking ticket headline with a draggable Pay sheet (src/ui/BottomSheet.tsx), spring screen slides with swipe-back (src/app/template.tsx). Not yet checked signed in at 390px. Worker side was done by another thread.
