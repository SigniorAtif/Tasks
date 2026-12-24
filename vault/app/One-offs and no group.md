# One-offs and no group

> **Background:** [[Swap, days off and series choices]] · [[Recurrence engine]] · [[Database and migrations]] · [[Series form]]

Two things the app couldn't hold before v0.3b: something that belongs to no semester ("Feed the dog", every morning), and something that happens once ("Dentist", Tue 13 Oct at 10:00). Neither became a new kind of thing. Both are still a **series**, the one row a class already is, with a little more allowed:

- A series can sit in **no group**. It then has a colour of its own.
- A series' rule can be **`once`**. It happens on its first day, and never again.

Why it's built this way, and what was turned down: [[Swap, days off and series choices]].

## Predict first

Made-up data. "Dentist" happens once, on Tue 13 Oct at 10:00, in no group, in red. "Pottery" is every Tuesday, in the group "Evening classes", which is teal and observes holidays.

1. Tue 13 Oct is marked a holiday. Which of the two is cancelled?
2. You're also away that day. Now which, and with what reason?
3. You put "Dentist" into "Evening classes". What colour is it?
4. Somebody writes a row straight into the database: rule `once`, first day 13 Oct, no last day. What happens?

## Files

| File | What it does |
|---|---|
| `packages/core/src/types.ts` | `Rule` gains `{ freq: 'once' }`; `groupId` can be `null`; `colorToken` on series and occurrences |
| `packages/core/src/schemas.ts` | Fills in what follows from the rest: a one-off's last day, a colour when there's no group |
| `packages/core/src/recurrence/dates.ts` | The dates a one-off produces: one |
| `packages/core/src/recurrence/expand.ts` | `dayOffFor`: which day off reaches which series |
| `apps/api/drizzle/0005_one_offs_and_no_group.sql` | The migration: a nullable column, a new column, three new checks and two changed ones |
| `apps/api/src/calendar/groups.ts` | `groupOfSeries`: the group, or `undefined` for none |
| `apps/web/src/series/form-values.ts` | `NO_GROUP`, `NEVER`, `ruleOf` |
| `apps/web/src/series/series-list.ts`, `SeriesList.tsx` | The lists of classes: in one group, and in none |

## The rule: `once`

*From `packages/core/src/types.ts` (shortened):*
```ts
export type Rule =
  | { freq: 'once' }
// …
```

This is a **discriminated union**: a type that is one of several shapes, told apart by one field, here `freq`. `once` has no `interval`, because "every 2 weeks" means nothing for something that never repeats. TypeScript then refuses `rule.interval` until the code has checked which shape it holds, and that is how every place that assumed "a rule always has an interval" turned up by itself: the type check listed them.

The engine's part is one line. `anchor` is the first day, and `lo` to `hi` is the stretch being drawn, already cut to the series' own dates:

*From `packages/core/src/recurrence/dates.ts`:*
```ts
  if (rule.freq === 'once') return compare(anchor, lo) >= 0 ? [anchor] : out;
```

If the first day is inside the stretch, it's the only date. If the stretch starts after it, there are none (`out` is still the empty list).

**A one-off's last day is always its first day.** It could have been left empty, since the rule already says "once". But the rest of the app asks the last day whether a series is over: the lists, Archive, the group's section. With the date filled in, those answers come out right with no extra case. Three places keep it true:

1. The create schema fills it in, so nobody has to send it.
2. The form sends both dates when you change the day.
3. The database refuses anything else.

*From `apps/api/src/db/schema.ts` (shortened):*
```ts
    // `is not distinct from`, not `=`: with no last day, `=` gives NULL, and a check
    // only refuses a row when it's false.
    check(
      'series_once_dates',
      sql`${table.rule}->>'freq' <> 'once' or ${table.untilDate} is not distinct from ${table.startDate}`,
    ),
```

This is the trap worth remembering. In SQL, comparing anything with `NULL` gives `NULL`, meaning "unknown", not `false`. A CHECK refuses a row only when the answer is `false`, so with a plain `=`, a one-off with **no** last day would slip through. `is not distinct from` is "equal, and NULL counts as a value": a missing last day against 13 Oct is a plain `false`, and the row is refused.

## No group

`series.group_id` may now be empty. The composite foreign key on `(user_id, group_id)` needs no change: Postgres skips that check when any of its columns is `NULL`, so "no group" passes and a wrong group is still refused.

**Colour.** A class in a group takes the group's colour, so recolouring a semester is one edit. Outside a group there's nothing to take it from, so the series has a `color_token` of its own, and a CHECK (`series_no_group_color`) says a row needs a group or a colour. The engine hands the colour on only when it counts:

*From `packages/core/src/recurrence/expand.ts`:*
```ts
/** The series' own colour, or `null` in a group: the group's is used there. */
const ownColor = (s: Series) => (s.groupId === null ? s.colorToken : null);
```

**Days off.** A **holiday** means the thing wasn't held, and it only reaches groups that observe holidays. **I'm away** means you weren't there, and it reaches everything.

*From `packages/core/src/recurrence/expand.ts`:*
```ts
function dayOffFor(
  g: ScheduleGroup | undefined,
  days: DaysOff,
  date: ISODate,
): DayException | undefined {
  const day = days.get(date);
  return (dayOffHits('not_held', g) ? day?.not_held : undefined) ?? day?.skipped;
}
```

Read the last line from the left. With a group that observes holidays, take the day's holiday, if it has one. Otherwise, or if there's none, take "I'm away". `g?.` is `undefined` for a series in no group, so a holiday never reaches it.

The order also settles a day that has both: the holiday wins, because nobody can skip a class that wasn't held. For a group that ignores holidays, the same day is a skip.

The table that stores days off comes in a later slice. The engine knows the rule already, and its tests cover it.

**Attendance.** A class in no group never counts, so its sheet offers one button, "Not today", instead of asking whose fault it was ([[Cancelling one occurrence]]).

**The end.** Only its own last day ends it. There's no group to archive.

## In the app

- **Group** in the form offers "No group" beside your groups. Pick it and the ten colours appear.
- **Repeats** offers "Never: it happens once". The day buttons go away and the two dates become one, "Day".
- The **Groups screen** has a "No group" section. A group's own screen lists its classes, folded behind a line like "8 classes". Ended ones are folded away again below the rest. Before this, a class could only be opened from a week it shows in, so one that ended in July was hard to reach.
- **Changing group** can hide changes, if the new group ends earlier. The form counts them first ([[Series change warnings]]).

## Check yourself

- **Predict again:** go back to the four questions. (Answers: only Pottery, as not held. Both: Pottery stays not held, Dentist is skipped. Teal, the group's. The database refuses it, `series_once_dates`.)
- **Break it:** change `is not distinct from` to `=` in the check. Which row gets in that shouldn't?
- **Explain:** why does `once` have no `interval`, instead of an `interval` of 0? And why does the *form* get away with using 0 for Never?
- **Trace:** "Dentist" moves from 13 to 15 Oct. Which two fields does the form send, and what happens if it sends only the first day?
