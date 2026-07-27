# Product Decisions

## What this is

A strength workout logger (Hevy-shaped) and a GPS run tracker (Strava-shaped) in one app, with a gamification layer on top. The differentiator is the game, not the tracking.

## Build order

1. **Phase 1 — strength logger.** Complete, shippable product on its own. Ships to both stores before the run tracker starts.
2. **Phase 2 — run tracker.** The hard half.
3. **Phase 3 — social, health integrations, imports.**

Gamification is layered in during Phase 1, but the scoring function is deliberately **not designed yet** (see below).

---

## Gamification: settled constraints

These are decisions, not suggestions. Do not build mechanics that violate them.

**Rest days score. They don't break anything.**
Recovery is part of training. A deload week earns full credit; skipping it costs credit. The core loop must never reward daily training on a lifting app — that pushes users toward overtraining and injury.

**Streak units are weeks, not days.**
A user sets a weekly target (e.g. 4 sessions). The streak counts weeks the target was met. Daily streaks on a 60-minute activity are a hostile mechanic.

**Streak repair exists from day one.**
Flex targets, freezes, or a repairable missed week. Never show a broken-streak screen that reads as punishment. A user who trains injured to protect a number is a product failure, and they churn anyway.

**No XP for volume.**
Do not reward weight × reps. Rewarding volume produces junk sets and bad form — you get what you measure. Reward progression against the user's own prior performance, and adherence to a chosen plan.

**Self-referential, not global.**
Workout data is self-reported and unverifiable. Global leaderboards on unverifiable data corrode the whole economy once users notice. Compare a user to their own history. Any social competition must be opt-in, small-group, and framed as accountability rather than ranking.

**Seasons, not infinite levels.**
Progression is structured as finite blocks (4–6 weeks) mapped onto real periodization: accumulate → intensify → deload → test. Test week is the "boss" — beat your own prior best on the main lifts. A level cap is a churn event; a season that ends and restarts isn't.

**Per-lift progression, not one global level.**
"Bench Press Lv 12" tied to estimated 1RM. The number only moves when the user actually got stronger.

### Prior art worth knowing

Fitocracy (2011) ran almost exactly this idea, reached ~1M users with very high engagement, and then declined — largely because its XP/levels/quests stayed static and never gained new content, so motivation plateaued and veteran users ran out of reasons to keep playing. The lesson: the game needs recurring content. Seasons are the mechanism.

### Deliberately unresolved

**The scoring function itself is TBD.** Do not invent it. Do not bake XP values, level curves, or point formulas into the schema.

What the schema *should* do now: make `sessions` and `session_sets` rich enough that a scoring function can be computed retroactively from logged data (per-set weight, reps, RPE, set type, timestamps, and the routine/target the session was performed against). Score as a derived value, never a stored-only one that can't be recomputed.

---

## Open questions

- Free vs paid split. Assume freemium; nothing is gated in Phase 1.
- Whether runs and lifts share one XP economy or two parallel ones.
- Whether the map-exploration mechanic (fog-of-war over streets actually run) becomes the primary Phase 2 hook. It's the strongest available mechanic and GPS makes it semi-verifiable, but it's Phase 2 work.
