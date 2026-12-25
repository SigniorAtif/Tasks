# Days off

> **Background:** [[Swap, days off and series choices]] · [[Recurrence engine]] · [[Cancelling one occurrence]] · [[Row-level security]] · [[Offline cancels]]

Diwali is 7 to 9 Nov, and you have six classes on those days. Cancelling them one by one is six chances to forget one. **Days off…**, under the + on the calendar, takes a range of days, a kind and a label, and the classes cancel themselves.

There are two kinds:

| Kind | What it cancels | Counted as |
|---|---|---|
| **Holiday** | Classes in groups that **observe holidays** | Not held: the class didn't happen |
| **I'm away** | Everything, in any group or none | Skipped: it happened, and you weren't there |

## Predict first

Made-up data. Physics is every day in "Classes", which observes holidays. Run is every day in no group. You skipped Physics on 8 Nov by hand, and moved the one of 9 Nov to 16:00 the same day.

1. You add Diwali, a holiday, 7–9 Nov. Which occurrences get cancelled, and what does the preview count?
2. You add "Trip home, I'm away" on 7 Nov as well. Is Physics on the 7th "not held" or "skipped"? And Run?
3. You tap Restore on Physics, 7 Nov. Which row does the server write?
4. Then you remove Diwali. What happens to the restored class, and to the skipped one?

## Files

| File | What it does |
|---|---|
| `packages/core/src/recurrence/expand.ts` | `dayOffFor`, `dayOffHits`: which day off reaches which class |
| `packages/core/src/recurrence/days-off.ts` | `daysOf`: a range as single days. `daysOffEffect`: the preview |
| `apps/api/drizzle/0007_days_off.sql` | The `day_exception` table with its row-level security |
| `apps/api/src/calendar/days-off.ts` | Listing, saving and removing batches |
| `apps/api/src/calendar/occurrences.ts` | What Restore writes on a day off |
| `apps/web/src/days-off/` | The form, the list, and the labels in the day headers |

## One row per day, tied by a batch

7–9 Nov is stored as three rows with the same `batch_id`, not as one row with a first and a last day.

| day | effect | label | batch_id |
|---|---|---|---|
| 2026-11-07 | not_held | Diwali | b1 |
| 2026-11-08 | not_held | Diwali | b1 |
| 2026-11-09 | not_held | Diwali | b1 |

Why: the college says the 8th is a working day after all. With rows per day, that's one `DELETE`. With a range, you'd have to cut it into two. And the engine's question is "is **this** day off?", which one row per day answers directly. The batch id is there for the other question, "take the whole holiday back".

## No class is touched

Saving Diwali writes three rows and changes no class. The next time the calendar is worked out, the engine asks each occurrence three questions, strongest first:

```mermaid
flowchart TD
  a["Physics, 8 Nov"] --> b{"Did I say something<br/>about this one?"}
  b -- "cancelled" --> c["Cancelled, my reason"]
  b -- "it's on, or moved" --> d["On"]
  b -- "nothing" --> e{"Is the day off,<br/>for this group?"}
  e -- yes --> f["Cancelled, with the label"]
  e -- no --> d
```

*From `packages/core/src/recurrence/expand.ts`:*
```ts
export function dayOffHits(effect: CancelReason, g: ScheduleGroup | undefined): boolean {
  return effect === 'skipped' || g?.observesHolidays === true;
}
```

- `effect === 'skipped'` is "I'm away", which reaches everything.
- `g?.observesHolidays === true` is false for a class in no group, where `g` is `undefined`. College holidays don't stop a run.

This is why removing a day off needs no cleaning up. Nothing was copied onto the classes, so there's nothing to take back. Your own skip on 8 Nov was there before, stayed your skip during, and is there after.

## The preview: do it, and compare

"How many classes would this cancel?" sounds like it needs its own rules: skip the ones already cancelled, the moved ones, the groups that don't observe holidays. But the engine knows all those rules. So `daysOffEffect` runs it twice, once without the new days and once with them, and compares.

*From `packages/core/src/recurrence/days-off.ts` (shortened):*
```ts
  const before = expand({ ...input, window });
  const after = expand({ ...input, dayExceptions: [...input.dayExceptions, ...days], window });
  const wasOn = new Set(before.filter((o) => o.status === 'scheduled').map((o) => o.key));
  // …
  const cancels = after.filter((o) => o.status === 'cancelled' && wasOn.has(o.key)).length;
```

A preview that repeats the rules in its own words will disagree with the calendar one day. One that runs the same code can't.

It also names the classes that stay: moved there, added as an extra, or restored by you.

## Restore on a day off

Everywhere else, Restore empties the fields of the override, and an empty override is deleted ([[Cancelling one occurrence]]). On a day off that would do nothing: no override, so the day off cancels the class again. So there Restore writes `status: 'scheduled'`, a row that says "it's on", and that beats the day off.

*From `apps/api/src/calendar/occurrences.ts`:*
```ts
  const restored = on(before && { ...before, status: null, cancelReason: null });
  const status = change.status ?? (restored?.cancelOrigin === 'holiday' ? 'scheduled' : null);
```

`on(…)` asks the engine what this class would be. `before` is what was said about it until now, so `restored` is the class with the cancel taken out. The **server** decides, not the phone. The phone may be offline with an old copy of the week, and not know about a day off added on the laptop. It sends the same Restore as always, and the server gives it the right meaning.

## Saving twice

The phone makes the batch id. Saving a batch first deletes the rows with that id, then writes the new ones, in one transaction. A second Save of the same batch waits for the first (an **advisory lock**: a lock on a number we pick, here made from the batch id, instead of on a row; there may be no rows yet to lock). Sent twice, the result is the same three rows. And if the first answer was lost and you corrected the last day before trying again, the correction counts ([[Idempotency and retries]]).

## Which groups observe holidays

A group's form has **Observe holidays**. In a new group it follows **Count attendance** until you change it: classes stop for a holiday, "Health" doesn't. The setting existed in the database since v0.2, on by default, with no way to see or change it in the app. So the migration turns it off once, for the groups that don't count attendance:

*From `apps/api/drizzle/0007_days_off.sql`:*
```sql
UPDATE "schedule_group" SET "observes_holidays" = false WHERE NOT "attendance";
```

That's safe only because no screen let you choose "on" for such a group. The groups that count attendance are left alone: a timetable file could have said "off" there, and that was a choice.

## Check yourself

- **Predict again:** the four questions. (Answers: only Physics on the 7th, so it counts 1. The 8th was cancelled already and the 9th was placed by hand. "Not held": a class that wasn't held can't be skipped. Run is skipped. An override on 7 Nov with `status: 'scheduled'`. Both stay as they are.)
- **Explain:** why can two batches cover the same day, and what does the day's header say then?
- **Break it:** make Restore always write `scheduled`, on any day. You restore a class in October and add a holiday for that day in November. What goes wrong?
- **Trace:** the phone is offline and shows Physics on. You cancel it, then undo. Meanwhile the laptop added a holiday that day. What does the server store, and why is that a fair answer?
