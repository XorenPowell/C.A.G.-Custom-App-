# Handoff: CAG App front end (Figma → styles)

You are picking up the CAG App, the jobs and dispatch app for Call A Guy Chicago. The logic and data are finished and live. This chat is **only the front end**: how every screen looks. It is the last step before the app is wrapped for the app stores.

## The goal, in order

We work in five phases. Finish one and get my OK before starting the next.

1. **Templates (Figma).** Design 2–3 visual directions (templates) in Figma: colour, type, spacing, cards, buttons, inputs, pills, tables, badges. Show each one on the same 3 sample screens, so they can be compared side by side:
   - the dispatcher's job ticket (`/jobs/[id]`);
   - the worker's job page (`/w/jobs/[id]`, on a phone);
   - the customer's My jobs (`/c/jobs`, on a phone).
2. **Work on the templates.** I pick one, and we refine it together in Figma until it's right.
3. **Mockups (Figma).** Apply the chosen template to every screen (list below). **Everything is phone-first, staff screens too.** Design the phone layout first, then how it widens on a desktop.
4. **Styles in code.** Implement the mockups as styles only: design tokens in `src/app/globals.css`, the shared component classes (`card`, `btn`, `input`, `select`, `label`, `badge`, …) and layout/markup in the page and component files. Screen by screen, typecheck after each, and I check each one before the next.
5. **Details on the live site.** Small polish once it's live: spacing, empty states, wording, icons.

## Hard rules

- **No edits to logic or data.** No changes to server actions (`src/app/actions/*`, `src/app/w/actions.ts`, `src/app/admin/*/actions.ts`), `src/lib/*` data and calculation code, `src/proxy.ts`, or anything in `supabase/`. No new migrations, and no SQL at all. If a design needs data a screen doesn't have, stop and tell me; don't add a query.
- Markup and classes may change. Props, data fetching, form field `name`s, server action calls, status rules and permission checks must not.
- This Next.js has breaking changes from what you know. Read `AGENTS.md` and the relevant guide in `node_modules/next/dist/docs/` before writing code.
- `design/mockup/` is the old agreed layout (two-column grids, header actions, column sets, pill rows). Use it as the starting structure for the templates unless I say otherwise.
- **Design rules from AGENTS.md:**
  - Layout and density are the product: this is a daily-use sales tool.
  - Pair related panels side by side on desktop.
  - Filters apply as you type.
  - Mobile is not a fallback: pill rows scroll sideways, and wide tables become cards under `md`.
  - No animation and no decoration that carries no information. The one exception: keep the pulsing dot on the dispatcher's "Booked today" card.
- No new dependencies without asking (Tailwind 4 is already in).
- **Git:** commit locally when `npm run typecheck` passes, adding specific files. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never commit `.env*`, `.claude/launch.json` or `supabase/.temp/`. Leave `docs/` untracked. I push to main myself, and Vercel deploys it.
- **Sign-in:** never type passwords into sign-in pages. I sign in myself in the browser pane, and you never repeat passwords in chat.
- Speak plainly, in my words. Do one screen at a time, and give clickable file links.

## Must stay easy to wrap for the app stores

The plan: the whole app reaches its final form in the phone browser first. Then it is wrapped as a thin native shell, an Expo app built with EAS whose main screen is a web view of `app.callaguychicago.com`. The shell adds native location tracking, the battery check and push notifications. So the web styles are the app's styles, and they must not need rewriting when it's wrapped:
- Phone-first everywhere, for every role.
- Every tap target is at least 44×44 px. Nothing works only on hover.
- Respect safe areas: `env(safe-area-inset-*)` on sticky headers and bottom bars. Use `100dvh`, not `100vh`.
- Keep native form controls. The worker's photo steps use `<input type="file" accept="image/*" capture>`, which must keep working inside a wrapper.
- All colour, type, radius and spacing come from CSS variables in `globals.css`. That way a native shell, or dark/light mode, can re-theme in one place.
- No layout that depends on a desktop browser (fixed widths, hover menus, right-click).
- The `mobile/` folder (Expo) is where the shell will live later. Don't touch it in this chat.
- The shell is React Native, so it runs only inside the phone app, never in the browser. The website stays plain React (Next.js). Later, the site will check whether it is inside the shell (a `window.ReactNativeWebView` object exists) and, if so, ask the shell for location, battery and so on. If not, it behaves like a normal website. Nothing for this is built in this chat. Just don't design anything that only works one way.
- **Later, only if needed:** if one side needs a truly native feel after launch (most likely the worker side, `/w/*`), those screens alone may be rebuilt in React Native. They would run against the same Supabase database and call the same database functions; staff and customers stay on the web. So keep each worker screen's look simple and well defined in the mockups: one clear layout per screen, components that map to native ones (lists, cards, buttons, sheets), and no web-only tricks. That way the mockups can serve a native rebuild too.

## What exists today (styles)

- Dark theme. The tokens are in `src/app/globals.css`:
  - colours: `--bg`, `--panel`, `--panel-raised`, `--border`, `--text`, `--text-muted`, `--text-faint`, the pill colours, `--live`, `--color-accent`, `--color-danger`, `--color-warn`, `--color-good`;
  - radii: `--radius-card`, `--radius-btn` and the rest;
  - fonts: Inter for text, Oswald for headings.
- Shared form pieces are in `src/components/Form.tsx` (Section, TextInput, Select, MoneyInput…). The top bar is `TopBar.tsx`, and the staff nav is `AppHeader.tsx` / `AppNav.tsx`.

## Screens to cover

- **Everyone:** Login (`/login`), Paperwork to sign (`/paperwork/[id]`).
- **Dispatcher (staff):**
  - Home (`/`): alerts, new requests, Booked today, work queue.
  - Jobs list (`/jobs`) and New job (`/jobs/new`).
  - **Job ticket (`/jobs/[id]`):** the Now card with End job and Override menus, the Crew panel with seats and the offer list, Contact and follow-up, Photos, then the form sections (Customer, Details, Classification, Scheduling, Seats, Other job costs, Money, Financial summary, Notes).
  - Roster and roster entity, Partnerships, Contacts, Visits, Campaigns (SAFC), Cards, Face to face, Time clock, Reports, Settings.
- **Local Admin:** Admin home (`/admin`), Accounts, Presets, Zones (map), Dispatch (offer timing, commission per dispatcher), Request form, Paperwork. The Jobs list also has a Dispatcher column for the Local Admin.
- **Worker (phone):**
  - Home (`/w`): paperwork tasks, offers with a countdown, the open board, my jobs.
  - Job page (`/w/jobs/[id]`): the offer with Take / Need time / Pass, the "When are you available?" and pick-a-seat pop-up, and the step checklist. The steps are On the way → Arrived + arrival photo → After photo per stop → Complete. Also "Your crew on this job".
  - My crew (`/w/crew`).
- **Customer (phone):** Home / request form (`/c`), My jobs (`/c/jobs`, quote, Accept), My account (`/c/account`: photo, tasks, paperwork, sign out).

## How to start

1. Read `AGENTS.md`, `src/app/globals.css`, `design/mockup/` and the three sample screens' files.
2. Use the Figma tools to create the file and the first templates. Tell me where to look.

There is a test job, JOB-0156 ("TEST – delete me"), on the live site (`app.callaguychicago.com`) for seeing a real ticket. I'll sign in for you when needed.
