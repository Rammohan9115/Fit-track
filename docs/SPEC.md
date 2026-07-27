# Fitness Tracking App — Build Spec

**Product:** GPS run tracking (Strava-style) + strength workout logging (Hevy-style), iOS + Android, production quality.
**Constraints assumed:** solo developer, React/Node background, bootstrapped budget, no existing mobile codebase.

---

## 1. The one thing to understand before you start

Two halves of this app have wildly different difficulty:

| Half | Difficulty | Why |
|---|---|---|
| **Workout logging (Hevy)** | Easy–Medium | It's CRUD + local DB + sync + charts. You already have the skills. |
| **GPS run tracking (Strava)** | **Hard** | Continuous background location for 60+ min with the screen off, without the OS killing your process, without draining 40% battery, and with distance math that isn't 10% wrong. |

Almost every indie fitness app dies on the second one. Budget your time accordingly: the run tracker is ~60% of the engineering effort even though it's ~30% of the screens.

**Strategic recommendation:** ship the strength logger first. It's a complete, useful product on its own, it teaches you the whole pipeline (Expo → EAS → TestFlight → App Store review), and it gets you a live app before you fight the GPS battle.

---

## 2. Stack — the decision

### Recommended

| Layer | Choice | Reason |
|---|---|---|
| **App framework** | **React Native via Expo** (dev client, *not* Expo Go) | You know React. Expo's config plugins + EAS Build mean you get native modules without touching Xcode/Gradle much. Cloud builds mean **you don't need a Mac.** |
| **Language** | TypeScript, strict mode | Non-negotiable at this scale. |
| **Navigation** | Expo Router | File-based, matches your Next.js instincts. |
| **Local DB** | **SQLite** (`expo-sqlite` or `op-sqlite`) + Drizzle ORM | Local-first is mandatory (see §4). Drizzle gives you typed queries and migrations. |
| **Server state** | TanStack Query | Caching + retry + offline mutation queue. |
| **Client state** | Zustand | Small, no boilerplate. Use for the active-workout/active-run session only. |
| **Backend** | **Supabase** (Postgres + PostGIS + Auth + Storage + Realtime + Edge Functions) | It's real Postgres, so no lock-in. PostGIS matters enormously for a running app. Auth alone would cost you three weeks to build properly. |
| **Heavy/async jobs** | Node service on Fly.io or Railway, added later | For DEM elevation correction, segment matching, feed fan-out. Don't build this until you need it. |
| **Maps** | **Mapbox** (`@rnmapbox/maps`) | 25k mobile MAU free tier, best offline tile support, best styling. MapLibre + free tiles if you want zero vendor dependency. |
| **Charts** | Victory Native XL or `react-native-gifted-charts` | Skia-backed, smooth. |
| **Payments** | RevenueCat | Wraps StoreKit + Play Billing. Do not hand-roll IAP. |
| **Error tracking** | Sentry | Free tier is fine. You will need this. |
| **Analytics** | PostHog | Generous free tier, self-hostable. |
| **OTA updates** | EAS Update | Push JS fixes without an App Store review cycle. Huge for a solo dev. |

### Rejected, and why

- **Flutter** — technically a bit better for this, but you'd be learning Dart. Not worth it given your React background.
- **Native Swift + Kotlin** — the *only* genuinely better option for background GPS reliability and watch apps. But it's 2× the work forever. Revisit only if you get real traction.
- **Firebase** — great mobile SDKs, but Firestore is poor for relational workout data (sets → exercises → sessions) and has no real geospatial support. Wrong tool.
- **Capacitor / Ionic** — background location is worse. No.

---

## 3. The GPS problem — solve this deliberately

### 3.1 Background execution

This is where apps break. Requirements per platform:

**iOS**
- `UIBackgroundModes: ["location"]` in app config.
- `NSLocationWhenInUseUsageDescription` + `NSLocationAlwaysAndWhenInUseUsageDescription` with honest, specific copy (App Review reads these).
- Blue status-bar indicator will show. That's expected and fine.
- iOS is *reasonably* well-behaved as long as you keep consuming location updates. If you stop, you get suspended.

**Android** — this is the harder platform
- Foreground Service with `foregroundServiceType="location"` and a persistent notification. Non-optional on modern Android.
- `ACCESS_FINE_LOCATION` — then a **separate, second** prompt for `ACCESS_BACKGROUND_LOCATION`. You must show a rationale screen between them.
- **Google Play requires a Location Permissions Declaration form plus a video demo** showing the in-app feature that justifies background location. Get this wrong and your release sits in review limbo. Budget a week of back-and-forth on your first submission.
- **OEM battery killers are your real enemy.** Xiaomi, Huawei, Oppo, OnePlus, and Samsung aggressively kill background services regardless of what Android's docs say. Read `dontkillmyapp.com`. You will need an in-app "your phone may stop tracking — here's how to fix it" screen. Every serious run tracker has one.

### 3.2 Library choice

Start with **`expo-location`** + `expo-task-manager` (`startLocationUpdatesAsync` with a background task). Free, works, good enough to validate.

Upgrade to **`react-native-background-geolocation`** (Transistor Software) when you hit reliability limits — and you probably will. It's the industry standard: accelerometer-driven motion state machine, SQLite persistence built in, survives app termination and reboot, Android headless tasks. Licensing note: it's fully functional in debug builds for free, and as of v5 a paid license is required **only for Android release builds** (roughly $300 USD one-time — confirm current pricing at purchase). This is the single best money you'll spend on this project.

### 3.3 Distance math — don't do the naive thing

Summing haversine distance between raw GPS points **over-reports distance by 5–15%**. GPS noise of ±5–10m per fix accumulates as phantom movement, especially when you're slow or stopped.

The filter pipeline you actually need, in order:

1. **Reject low-accuracy fixes.** Drop anything with `accuracy > 20m` (be stricter, ~10m, for the first 30 seconds while the GPS warms up).
2. **Reject teleports.** If implied speed between two points exceeds a plausible max (~7 m/s running, ~25 m/s cycling), discard the point.
3. **Smooth.** A simple 1-D Kalman filter on lat/lng, with process noise tuned to expected speed, kills most of the jitter. This is ~80 lines of code and it's the highest-leverage thing in the whole tracker.
4. **Minimum displacement gate.** Only accumulate distance if the smoothed point is >3–5m from the last accepted one.
5. **Auto-pause.** If smoothed speed < 0.5 m/s for >10s, stop accumulating *moving time* (keep accumulating elapsed time). Track both separately — users care about pace, and pace = distance / moving time.

Validate against a known-distance track (a 400m athletics track, or a measured loop). If a 5km run reads 5.4km, your filter isn't working.

### 3.4 Elevation

Raw GPS altitude is roughly 2–3× worse than horizontal accuracy — it's essentially unusable for elevation gain. Options, best to worst:

1. **Barometer** (`CMAltimeter` on iOS, pressure sensor on Android). Excellent for *relative* gain. Most modern phones have one. Use this when available.
2. **Server-side DEM correction.** Post-process the track against a digital elevation model (SRTM 30m is free). This is what Strava does. Requires the Node service.
3. Never sum raw GPS altitude deltas. Whatever source you use, smooth it and apply a ~2m threshold before counting gain, or noise will report 400m of climb on a flat Toronto ravine trail.

### 3.5 Battery

Target: **< 8% battery per hour** of tracking. Above 12% and users uninstall.

Levers: `distanceFilter` instead of pure time-based updates, `desiredAccuracy` set to `BEST_FOR_NAVIGATION` only while actively moving, defer map rendering when the screen is off, batch writes to SQLite rather than one INSERT per fix.

---

## 4. Architecture

### 4.1 Local-first is not optional

Someone running the Betty Sutherland Trail or through a ravine has no signal. The app must record a complete, correct run with the network fully off, and sync later.

```
GPS fix arrives
  → filter pipeline (in-memory)
  → INSERT into local SQLite (batched, every ~5 fixes)
  → update in-memory session state → UI

Run ends
  → compute summary metrics locally
  → enqueue sync job
  → on connectivity: upload track blob → upload summary row → mark synced
```

Every write is local-first with a `sync_status` column (`pending | syncing | synced | conflict`). A background sync worker drains the queue. The server is a backup and a social layer, never the source of truth for an in-progress activity.

### 4.2 Storing GPS tracks — the important call

A 60-minute run at 1Hz = ~3,600 points. **Do not put those in a relational table**; at 10k users × 4 runs/week you're at billions of rows within a year.

Instead:

- **Summary row in Postgres** — distance, duration, moving time, avg/max pace, elevation gain, calories, start/end timestamps, start location as a PostGIS `geography(Point)`.
- **Simplified polyline in Postgres** — run Douglas-Peucker down to ~200 points, store as `geography(LineString)`. This powers map thumbnails, "runs near me" queries, and future segment matching, and it's tiny.
- **Full track in object storage** (Supabase Storage / S3) — gzipped JSON or Protobuf containing the aligned streams: `time[]`, `lat[]`, `lng[]`, `altitude[]`, `heartrate[]`, `cadence[]`. Fetched only when a user opens the detail view. Store the object key on the summary row.

This is exactly how Strava structures it, and it's the difference between a $25/mo database bill and a $2,000/mo one.

### 4.3 Schema sketch

```sql
-- identity
users(id, handle, display_name, avatar_url, bio, unit_preference, created_at)
follows(follower_id, followee_id, created_at)

-- cardio
activities(
  id, user_id, type,                   -- run | walk | ride | hike
  started_at, elapsed_seconds, moving_seconds,
  distance_m, avg_pace_s_per_km, max_speed_ms,
  elevation_gain_m, avg_hr, max_hr, calories,
  start_point geography(Point,4326),
  polyline geography(LineString,4326), -- simplified
  streams_key text,                    -- object storage pointer
  device, source, is_private, created_at
)
activity_splits(activity_id, index, distance_m, duration_s, elevation_delta_m, avg_hr)
activity_laps(...)                     -- manual laps

-- strength
exercises(id, name, category, primary_muscle, secondary_muscles[],
          equipment, is_custom, owner_user_id, media_url)
routines(id, user_id, name, notes, folder, position)
routine_exercises(routine_id, exercise_id, position, target_sets, notes, superset_group)
sessions(id, user_id, routine_id, started_at, ended_at, total_volume_kg, notes)
session_sets(
  id, session_id, exercise_id, set_index,
  weight_kg, reps, rpe, set_type,      -- normal | warmup | drop | failure
  duration_s, distance_m,              -- for timed/cardio exercises
  is_pr, completed_at
)
personal_records(user_id, exercise_id, record_type, value, session_set_id, achieved_at)

-- social
kudos(user_id, activity_id, created_at)
comments(id, user_id, target_type, target_id, body, created_at)
```

**Seed the exercise catalog from `yuhonas/free-exercise-db` on GitHub** — ~800 exercises, public domain, includes images. Do not type 800 exercises by hand.

### 4.4 Security

Supabase **Row Level Security on every table, from day one.** Not "later." A single missing RLS policy exposes every user's home address via their run start points. Write the policies alongside the tables and test them with an anonymous client in CI.

Privacy specifics for a run tracker:
- **Privacy zones** — let users hide a radius (default 200m) around home/work. Truncate the polyline server-side before it's ever returned to anyone else. This is a genuine safety feature, not a nice-to-have.
- Default new activities to private or followers-only.
- Never return exact start coordinates in feed responses.

---

## 5. Feature roadmap

### Phase 0 — Foundation (2–3 weeks)
Expo project, TypeScript, Expo Router, Supabase project, auth (email + Apple + Google), SQLite + Drizzle with migrations, sync layer skeleton, Sentry, EAS Build producing installable dev builds on both platforms. **Get one build onto TestFlight and one onto Play internal testing in week 2.** Do this before writing features — the first submission is always the painful one.

### Phase 1 — Strength logger (4–6 weeks) — **ship this**
Exercise catalog + search + custom exercises. Routine builder. Active workout screen (add exercise, log set, rest timer with notification, previous-session reference values). Session history. PR detection + estimated 1RM (Epley). Volume/progression charts per exercise. Full offline support. Plate calculator. Supersets.

Ship to both stores. Real users. This validates your entire pipeline.

### Phase 2 — Run tracker (6–10 weeks)
Permission flows (including the Android two-step + rationale). Foreground service. Filter pipeline. Live tracking screen with map, distance, pace, duration. Auto-pause. Audio cues per km. Manual laps. Post-run summary with map, splits table, elevation profile. Activity history and detail view. BLE heart rate strap support (`react-native-ble-plx`, HR Service UUID `0x180D`) — much easier than watch integration and a solid early differentiator.

### Phase 3 — Social + integrations (4–8 weeks)
Follow graph, activity feed, kudos, comments. Apple HealthKit write/read. Android Health Connect (Google Fit APIs are gone — Health Connect is the only path). Strava import via their OAuth API. GPX/TCX/FIT import and export. Share cards for Instagram.

### Phase 4 — Depth
Segments + leaderboards (this is a serious geospatial engineering project on its own — PostGIS `ST_DWithin` + Fréchet-distance-style track matching). Training plans. Apple Watch app (native SwiftUI, separate codebase). Garmin Connect IQ. Heatmaps.

**Realistic solo timeline to a credible v1 (Phases 0–2): 5–8 months part-time.** Alongside a new job, assume the longer end.

---

## 6. Costs

All USD. Multiply by ~1.37 for CAD.

### Unavoidable
| Item | Cost |
|---|---|
| Apple Developer Program | **$99/year** |
| Google Play Developer | **$25 one-time** |
| Domain (for privacy policy, support page, deep links) | ~$15/year |

Apple's $99/yr is required to ship at all, and required for TestFlight. Note that Google now requires new personal developer accounts to run a closed test with a minimum number of testers over a sustained period before production access — check the current requirement, and start recruiting testers early because it's a real calendar-time blocker.

### Development phase (0 users)
| Service | Cost |
|---|---|
| Supabase Free | **$0** — 500MB DB, 1GB storage, 5GB egress, 50k MAU auth, 2 projects. Caveat: **free projects pause after 7 days of inactivity.** |
| Expo EAS Free | **$0** — 15 iOS + 15 Android builds/month, OTA updates to 1,000 MAU, 100 GiB bandwidth. 45-min build timeout. |
| Mapbox Free | **$0** — 25,000 mobile MAU. Credit card required to activate; there's no card-free sandbox. |
| Sentry / PostHog free tiers | **$0** |
| **Total** | **~$10/month equivalent** |

The free tiers genuinely carry you through the entire build and early beta. Local builds (`eas build --local`) are always free if you blow through the build quota.

### Production, ~1,000 active users
| Service | Cost |
|---|---|
| Supabase Pro | **$25/mo** (8GB DB, 100GB storage, 250GB egress, 100k MAU, includes $10 compute credit, daily backups, no pausing) |
| Expo EAS Starter | **$19/mo** (higher-priority queues, larger workers, 2-hour timeout) |
| Mapbox | $0 — still inside free tier |
| Sentry | $0–26/mo |
| RevenueCat | $0 below their revenue threshold |
| Background geolocation license | ~$300 one-time |
| **Total** | **~$45–70/month** |

### Production, ~50,000 active users
| Service | Cost |
|---|---|
| Supabase Pro + overages | $150–400/mo (compute tier, storage, egress — egress is $0.09/GB past 250GB and map/track downloads add up) |
| Expo EAS Production | **$199/mo** + MAU and bandwidth overages ($0.10/GiB bandwidth) |
| Mapbox | $200–600/mo past 25k MAU |
| Object storage (tracks) | $20–60/mo |
| Sentry + PostHog | $50–150/mo |
| **Total** | **~$650–1,500/month** |

**Watch the OTA update bandwidth line.** EAS Update bills per GiB of bundle delivery, and a 12MB bundle × frequent releases × 50k users is where the surprise bills come from. At that scale, self-hosting updates or using a bring-your-own-storage alternative becomes worth evaluating.

### Costs you might not have budgeted
- **~$400–800** for real test devices. You need at least one older mid-range Android (a Samsung A-series or Xiaomi) because that's where background location actually breaks. Simulators tell you nothing about battery or OEM process killing.
- **~$100–300/year** if you want a privacy policy and terms drafted rather than templated.
- Your time. This is by far the largest cost.

### No Mac required
EAS builds and submits iOS from the cloud. You can develop the whole app on Windows or Linux. A Mac only becomes necessary if you build a native Apple Watch app.

---

## 7. Store submission gotchas

- **Sign in with Apple is mandatory** if you offer Google or any other third-party social login. Apple rejects for this constantly.
- **Background location justification.** Both stores scrutinize this. Your permission strings must name the specific user-facing feature. Google needs the declaration form + demo video.
- **Health data.** HealthKit access requires a clear privacy policy and Apple prohibits using health data for advertising. Don't put health data in your analytics events.
- **Account deletion is required** by both stores if you support account creation. It must be reachable in-app, not just via email. Build it in Phase 0.
- **Privacy manifests** (`PrivacyInfo.xcprivacy`) are required for iOS, including for third-party SDKs.
- **Data safety form** on Google Play must accurately match what you actually collect. Mismatches get apps pulled.
- You're in Canada, so **PIPEDA** applies, and **GDPR** applies the moment a single EU user signs up. Practical minimum: privacy policy, data export, account deletion, explicit consent for location, and don't collect what you don't need.

---

## 8. Handing this to Claude Code

Suggested repo layout:

```
/app                    # Expo Router routes
/src
  /features
    /workouts           # strength logging
    /activities         # runs
    /social
    /profile
  /db
    schema.ts           # Drizzle schema
    migrations/
    sync.ts             # sync queue worker
  /location
    filter.ts           # Kalman + accuracy/speed gates
    tracker.ts          # background task registration
    metrics.ts          # distance, pace, splits, elevation
  /api                  # Supabase client + typed queries
  /ui                   # design system primitives
/supabase
  /migrations           # SQL, version controlled
  /functions            # edge functions
/docs
  SPEC.md               # this file
  DECISIONS.md          # ADRs — why Expo, why Supabase, etc.
```

Working notes for the agent sessions:

- Put a `CLAUDE.md` at the repo root with your conventions, the stack, and a "don't do this" list. It's read automatically and saves enormous context.
- **Work in vertical slices**, not layers. "Log a set end-to-end: schema → local write → sync → server → UI" beats "build all the screens, then all the API."
- **Write the location filter tests first**, with recorded fixture tracks. It's the one part of the app where a subtle bug is invisible until a user tells you their 10k read 11.2k.
- Keep Supabase migrations in git and apply them via CLI. Never edit schema through the dashboard.
- Set up EAS Build in week one, not month three.

---

## 9. Honest risk list

1. **Background location on Android will consume more of your life than you expect.** Plan for it, buy the Transistor license early, test on a real Xiaomi or Samsung.
2. **The market is brutally saturated.** Strava, Hevy, Garmin, Nike Run Club, Apple Fitness, Whoop. Building something *good* is achievable; getting anyone to use it is a distribution problem, not an engineering one. Have an answer for "why would someone switch?" before Phase 3 — the most defensible answer here is that nobody does *both* halves well in one app.
3. **Scope creep is the actual killer.** Segments, wearables, and social feeds are each multi-month projects. Ship Phase 1.
4. **You're starting a new job on September 8.** Check your Kynetec employment agreement's IP assignment clause before you write a line of code, and document the project's existence and start date now — you flagged this concern on the offer already. A dated repo with real commits before your start date is your best evidence.
