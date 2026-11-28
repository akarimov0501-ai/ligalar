# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Ligalar.uz — amateur football league/tournament management. Next.js 16 (App Router) + React 19 + TypeScript, Supabase (Auth, Postgres with RLS, Storage, Realtime, `pg_cron`). Deployed on Vercel. All UI text, error messages and README are in **Uzbek (Latin)** — keep new user-facing strings in Uzbek.

## Commands

```bash
npm run dev          # local dev server (http://localhost:3000)
npm run verify       # typecheck + lint + test + build — what CI (.github/workflows/verify.yml) runs
npm run typecheck    # tsc --noEmit
npm run lint         # eslint . (next core-web-vitals + typescript)
npm test             # node --test tests/*.test.mts
node --test tests/standings.test.mts                          # single test file
node --test --test-name-pattern="getRoundLabel" tests/*.test.mts   # single test by name
npm run test:e2e     # Playwright E2E — needs the local Supabase stack, see tests/e2e/README.md
```

Unit tests use the built-in `node:test` runner (no test framework installed) and import `lib/*.ts` directly with relative `.ts` paths — only pure `lib/` logic is unit-tested; there are no component tests. `tests/e2e/` holds the Playwright E2E test of the organizer's main path (create → teams → draw → results → playoff → champion); CI's `e2e` job runs it against a local Supabase stack (`supabase start` from `supabase/migrations`, fixtures in `tests/e2e/seed.sql`, password-login organizer). When a UI label on that path changes, update the spec.

`tests/*-regression.sql` are database regression scripts: run them against a Supabase database (SQL editor, `psql` against the local stack, or the Supabase MCP `execute_sql`) as `postgres`. They wrap everything in `begin; … rollback`, so they leave no data behind.

## Architecture

**Request flow.** `proxy.ts` (Next 16's replacement for `middleware.ts`) refreshes the Supabase session cookie, redirects unauthenticated users on `protectedRoutePrefixes` (`lib/redirects.ts`) to `/login?next=…`, and enforces MFA (aal1→aal2 redirects to `/mfa`). Always use `getSafeNextPath` for any `next` redirect param.

**Data access.** Pages under `app/` are server components (`dynamic = "force-dynamic"`) that load data with `createSupabaseServerClient()` (`lib/supabase/server.ts`) and pass it to a `"use client"` view (e.g. `dashboard-view.tsx`, `schedule-view.tsx`, `components/tournament-manager.tsx`, whose cards and modals live in `components/manager/` while the state and save handlers stay in the manager; its sections are tabs kept in `?tab=`, see `lib/manage-tabs.ts`). Because an organization can run several tournaments, `/dashboard`, `/manage` and `/schedule` take `?tournament=`, and links between them keep it via `withTournament` (`lib/tournament-link.ts`). Full-page setup, access and error screens go through `components/state-screen.tsx`: `SupabaseConfigState`/`LoadErrorState` (`components/page-states.tsx`) in server pages, and `RouteErrorState` in `error.tsx` boundaries. Client components mutate via `createSupabaseBrowserClient()` (`lib/supabase/client.ts`) — direct table writes or `.rpc(...)` calls. There is no custom API layer; authorization is entirely Postgres RLS + `security definer` RPCs. Never use a service-role key.

- `lib/tournament-data.ts` — `getOrganizationContext` / `getTournamentWorkspace`: the central loaders (org membership, role, tournaments, teams, matches, standings) used by `/manage` and `/schedule`.
- `lib/dashboard.ts` — dashboard snapshot (and preview snapshot); dashboard is the only page with realtime subscriptions.
- Pure domain logic lives in `lib/` and is unit-tested: `standings.ts`, `bracket.ts` (playoff seeding from the group tables, passed in bracket order to `create_tournament_bracket`; knockout rounds use reserved round numbers ≥ 90), `draw.ts`, `roster.ts`, `scorers.ts`, `tournament-outcome.ts`, `tournament-archive.ts`, `date.ts` (all dates are Asia/Tashkent), `xlsx.ts`/`tournament-export.ts`/`payments-report.ts` (hand-rolled .xlsx export, no dependency; the monthly payments report in `/admin` reads `admin_payments_report`).
- `lib/supabase/types.ts` — hand-maintained `Database` types. Update them when the schema or an RPC signature changes.

**Domain model.** Organization → members (roles `admin` | `captain` | `viewer`; the enum still has `referee`, but check constraints keep it off every membership and seat since `20261017153501_no_referee_role`; status `invited` | `active` | `suspended`) → tournaments (`draft` | `active` | `completed`; several can be active at once — the plan caps how many are open, see the access model; `team_entry_mode` `organizer` | `captain`) → teams (with crests in Storage, rosters/players) → matches (+ match events/protocol) and bracket nodes for knockout.

**Access model** (`20261004135913_invite_codes_and_subscriptions`). The organizer signs in with Google; everyone else enters with a code on an anonymous Supabase session (`/join`, `redeem_invite`). `public.invites` holds captain codes (one per team, or unbound slots when captains enter teams) and staff seats (admin) and viewer seats; entering a code on another device moves the seat. Memberships are created only by `create_organization` and invites (no direct table writes). `public.subscriptions` gates writes via `private.guard_subscription_write` triggers: `full` while running, `read_only` for 2 days after, then `none`; limits come from the plan (`team_limit`, `staff_invite_limit`, `tournament_limit`). Every tournament an organizer creates is charged to a running subscription (`private.tournament_charges`): amateur plans are sold by days and cap tournaments open at once (a finished one frees the slot), stadium packages count every tournament created (`private.subscription_tournaments_used`). Only a non-anonymous admin without a staff seat creates tournaments. Captains use `/captain` (`get_captain_seats`, `save_captain_team`). Completed tournaments are archived (by the organizer, or automatically when the next tournament is created on an amateur plan) and purged 2 days later by a `pg_cron` job (`purge-archived-tournaments`). Payment orders (`payment_orders`, confirmed in `/admin`) hold their promo use while open; one never marked as paid expires after 72 hours (`expire-stale-payment-orders`, `PAYMENT_ORDER_TTL_HOURS` in `lib/payment.ts`). Prices live only in `public.pricing_plans`: `/pricing` reads them through `list_pricing_plans` (callable by anon, cached 5 minutes; `lib/pricing-plans-server.ts`), so a price change needs no code change. Promo codes are created and switched on/off in `/admin` → Promokodlar (`admin_create_promo_code`, `admin_set_promo_code_active`) and checked only through `check_promo_code` (Google accounts, 10 failed checks per 15 minutes; `get_pricing_quote` is not exposed to API roles). Anonymous users without a seat or membership are deleted a week after their last sign-in (`purge-orphan-anonymous-users`). Much integrity logic (match validation, roster locks, bracket advancement) lives in Postgres triggers/functions, not in TS — check the migrations before changing behavior.

**Internal preview mode.** When `NEXT_PUBLIC_INTERNAL_PREVIEW=true` (dev) or `INTERNAL_PREVIEW_ENABLED=true` on a Vercel preview, `proxy.ts` skips auth and `dashboard`/`manage`/`schedule` pages render static preview data instead of querying Supabase (`lib/preview.ts`). Keep both code paths working when editing those pages.

**Styling.** Plain global CSS in `app/styles/*.css`, all imported in order from `app/layout.tsx` (later files such as `layout-fixes.css` override earlier ones); icons from `lucide-react`. No Tailwind or CSS-in-JS (except one CSS module for the pricing calculator).

**Security headers / CSP** are set in `next.config.ts`; Supabase origins must be allowed there in `connect-src`/`img-src`.

**Region.** `vercel.json` pins Vercel functions (including `proxy.ts`) to `bom1` (Mumbai), meant to sit next to a Supabase project in `ap-south-1`; a deployment whose Supabase project is elsewhere should change it to the nearest Vercel region. Pages make several sequential Supabase calls, so a cross-region hop multiplies latency. Server code reads the user with `getClaims()` (local JWT verification, ES256 keys) instead of `getUser()`.

## Database migrations

- Files are `supabase/migrations/<timestamp>_<name>.sql`, applied in timestamp order. A fresh project gets all of them (`supabase db push`, or the SQL editor in order). If your tooling records a different version when it applies a migration (e.g. Supabase MCP `apply_migration`), rename the local file to that version so the repository matches the database.
- Never edit or re-apply a migration that is already applied; add a new migration for every schema change.
- `supabase/config.toml` exists only for the local E2E stack in CI; it is not linked to any hosted project. A new migration must also apply cleanly from scratch, or the `e2e` job fails.
- `/match-center` and `/statistics` intentionally return 404 (post-MVP). The `/security` page was removed temporarily, but the MFA enforcement in the DB and `/mfa` remain.
