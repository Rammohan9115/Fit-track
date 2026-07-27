# CLAUDE.md

Fitness tracking app: GPS run tracking + strength workout logging. iOS + Android. Solo developer.

Full technical spec: `docs/SPEC.md`. Product and gamification decisions: `docs/PRODUCT.md`. Read those before proposing architecture changes.

---

## Stack

- **Expo** (React Native) with **dev client** — never Expo Go
- **TypeScript**, strict mode
- **Expo Router** for navigation
- **expo-sqlite + Drizzle ORM** for local storage
- **Supabase** (Postgres + PostGIS + Auth + Storage) for backend
- **TanStack Query** for server state, **Zustand** for active-session state only
- **Mapbox** (`@rnmapbox/maps`) for maps
- **Sentry** for errors

Use current stable versions. Check the installed version before writing code against an API — do not assume versions from memory.

## Commands

```bash
npm start                 # dev server
npm run ios / android     # run on device/simulator
npm run typecheck         # tsc --noEmit
npm run lint
npm test
npm run db:generate       # drizzle-kit generate (local migrations)
npx supabase migration new <name>
npx supabase db push
eas build --profile development --platform ios|android
```

## Layout

```
/app                  Expo Router routes
/src/features/*       feature modules (workouts, activities, social, profile)
/src/db               Drizzle schema, migrations, sync queue
/src/location         GPS filter pipeline, background task, metrics
/src/api              Supabase client + typed queries
/src/ui               design system primitives
/supabase/migrations  SQL, version controlled
/docs                 SPEC.md, PRODUCT.md, DECISIONS.md
```

---

## Hard rules

**Local-first. Always.**
Every user action writes to local SQLite first, then enqueues a sync job. The server is never the source of truth for an in-progress workout or run. If a feature can't work fully offline, it's designed wrong — say so instead of building it.

**Never store raw GPS points in Postgres.**
Summary metrics + a simplified polyline (`geography(LineString)`) go in Postgres. The full point stream goes to object storage as a gzipped blob, referenced by key. A 60-minute run is ~3,600 points; relational storage does not survive scale.

**Never sum raw haversine distances.**
All distance/pace/elevation math goes through `src/location/filter.ts`. Raw summation over-reports by 5–15%. The pipeline is: accuracy gate → speed sanity check → Kalman smoothing → minimum-displacement gate. Track moving time and elapsed time separately.

**RLS on every table, in the same migration that creates the table.**
Not "later." A missing policy leaks users' home addresses via run start points. Every table gets policies plus a test that an anonymous client is denied.

**Migrations are files in git.**
Never change schema through the Supabase dashboard. Never edit an already-applied migration — write a new one.

**Ask before adding a dependency.**
Every native module is a build risk and a maintenance cost. Propose it, say why nothing existing works, wait for a yes.

## Conventions

- No `any`. No `@ts-ignore` without a comment explaining why.
- Store weights in **kg** and distances in **metres** internally, always. Convert at the display layer only.
- All timestamps stored UTC ISO 8601.
- Money-typed or measurement-typed numbers get branded types, not bare `number`.
- Feature modules own their components, hooks, queries, and types. Cross-feature imports go through a feature's `index.ts`.
- No business logic in components.
- Errors surface to the user with an action, never a raw message.

## Testing

- `src/location/*` requires unit tests with recorded GPX fixtures. This is non-negotiable — a bug here is invisible until a user reports their 10k measured 11.2k. Assert against known-distance tracks.
- Sync queue: test the offline → reconnect → conflict path.
- RLS: test denial, not just access.
- UI: smoke tests only. Don't over-invest here.

## Working style

- **Vertical slices, not layers.** "Log a set end-to-end: schema → local write → sync → server → UI" beats "all the screens, then all the API."
- Small commits, conventional commit messages.
- Run `npm run typecheck` before declaring anything done.
- When a decision has real tradeoffs, write it into `docs/DECISIONS.md` as a short ADR.
- If a request conflicts with the rules above, push back rather than complying.

## Don't

- Don't add features not in the current phase. Scope creep is the main risk on this project.
- Don't design the XP/scoring economy yet — see `docs/PRODUCT.md`. Keep schema forward-compatible, invent nothing.
- Don't build social, segments, wearables, or watch apps yet.
- Don't hand-roll auth, IAP, or push notification infrastructure.
- Don't commit secrets. Supabase keys go in EAS secrets and `.env.local` (gitignored).
