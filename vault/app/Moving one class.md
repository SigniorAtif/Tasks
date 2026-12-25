# Moving one class

> **Background:** [[Recurrence engine]] · [[Cancelling one occurrence]] · [[Calendar grid]] · [[Archive and last days]] · [[Swap, days off and series choices]]

Wednesday's Physics is on Saturday at 14:00, this week only. **Move…** on the class's sheet takes a new date, start time and duration for that one class. It then shows on Saturday, and a faded dashed box, the **ghost**, stays on Wednesday with **Put back**.

## Predict first

Made-up data. Physics meets on Mon, Wed and Fri at 08:00 for 60 minutes. You move the one of Wed 14 Oct to Sat 24 Oct, 14:00.

1. You look at the week of 12 Oct. What's on Wednesday? And in the week of 19 Oct, on Saturday?
2. You change Physics to Tuesdays, in place. Is the class on the 24th still there? Is the ghost?
3. You give the class its own last day, 20 Oct. And now?
4. You end the group on 23 Oct. And now?
5. You cancel the class on the 24th, then restore it. Which day is it on?

## Files

| File | What it does |
|---|---|
| `packages/core/src/recurrence/placed.ts` | `isMoved`, `shownOn`, `placedShows`: the rules for what you placed by hand |
| `packages/core/src/recurrence/expand.ts` | Pass 2 of `expand`, `ghosts`, and `slot` on an occurrence |
| `apps/api/src/calendar/occurrences.ts` | `placement`: what a move may do, and what it writes |
| `apps/web/src/calendar/model/placement.ts` | The Move form's values and errors |
| `apps/web/src/calendar/MoveForm.tsx`, `GhostSheet.tsx` | The form in the sheet, and the sheet of the ghost |

## A move stays where you put it

A cancel is a remark about a class the rule makes. If the rule stops making it, the remark has nothing to be about, and it's hidden. A move is different: you said "Saturday at 14:00". Nothing in that depends on the rule. The room is booked, whatever Physics does on Wednesdays from now on.

So only one date can hide a move: the group's last day. The semester is over for every class in it.

*From `packages/core/src/recurrence/placed.ts`:*
```ts
export const placedShows = (
  o: OccurrenceOverride,
  group: Pick<ScheduleGroup, 'untilDate'> | undefined,
): boolean => {
  const lastDay = group?.untilDate ?? null;
  return lastDay === null || shownOn(o) <= lastDay;
};
```

- `shownOn(o)` is the day it was placed on, not the day it came from.
- A class in no group has no `group`, so nothing hides its moves.
- `expand()` and the "will stop showing" warning both call this function. The old rule lived in two places, with a comment asking whoever changed one to change the other.

The move writes three fields into the class's override row ([[Core types]]): `new_date`, `new_start_time` and `duration_min`. All three, even when only the time changed. A field left empty means "whatever the series says", and then a later change of the series' duration would change this class too.

One exception, for something that happens once. The dentist on 5 Nov is moved to 7 Nov, and later you open the form and change its date to 10 Nov. Kept, the move would show the dentist twice. A one-off is one event, so a new date in the form undoes the move (`forgetMoves` in `overrides.ts`).

## The ghost

The mark on Wednesday isn't an occurrence. If it were in the `occurrences` list, everything that counts or lists classes would have to remember to leave it out. So the calendar's answer has a second list:

*From `packages/core/src/recurrence/expand.ts` (shortened):*
```ts
export function ghosts(input: ExpandInput): Occurrence[] {
  // …
  for (const o of input.overrides) {
    if (o.kind !== 'modified' || !isMoved(o)) continue;
    const s = seriesById.get(o.seriesId);
    const original = Temporal.PlainDate.from(o.originalDate);
    if (!s || !inWindow(original)) continue;
    const { occurrence } = resolve(s, groupOf(s), original, o, days);
    if (!occurrence.moved || occurrence.slot === null) continue;
```

- It goes by the **original** date: the class may be in another week, which this screen never loads. The ghost carries the whole moved class, so its sheet can say "Moved to Sat 24 Oct, 2:00–3:30 PM".
- `occurrence.slot` is where the class would be if you put it back: the date it came from, at the time the series has **now**. It's `null` when the series no longer has that date. Then there's nothing to go back to: no ghost, and no Put back.

On the grid a ghost is an empty dashed box saying "Moved away". It has no fill and no time, so it doesn't look like a class. A screen reader hears "Moved away: Physics, now Sat 24 Oct, 2:00–3:30 PM": the first words say it isn't one. It sits in the background layer with the cancelled classes ([[Calendar grid]]), so it never makes a real class narrower.

## What the server refuses

*From `apps/api/src/calendar/occurrences.ts` (shortened):*
```ts
  if (now?.status === 'cancelled') {
    throw new AppError('conflict', { detail: 'Restore the class before you move it.' });
  }
  const { date, startTime, durationMin } = move;
  if (group && group.untilDate !== null && date > group.untilDate) {
    throw refused('move.date', "must be on or before the group's last day");
  }
  // Moved to where the timetable has it anyway: that's putting it back.
  const same = startTime === series.startTime && durationMin === series.durationMin;
  if (hasSlot && date === originalDate && same) return NOT_PLACED;
  return { newDate: date, newStartTime: startTime, durationMin };
```

- **Two kinds of no.** `refused` makes a 422, which is about a field: the form shows the message under Date. `conflict` (409) is about the state of the class, and no field fixes it.
- **A cancelled class can't move.** "Cancelled, on Saturday" would be a move nobody can see the point of. Restore it first. The other way round is fine: a moved class can be cancelled, and Restore brings it back to Saturday, because Restore only empties the cancel's fields.
- **A move to its own slot is Put back.** Otherwise the class would look normal and secretly stay put when the series changes.

## Which class do you mean, after a split?

The phone names a class by its series and original date. A series can have been split into two pieces since ([[Changing the timing part-way]]). For a normal class, the server looks for the piece that makes that date. A moved class may come from a date no piece makes any more, so `has` asks either question:

*From `apps/api/src/calendar/occurrences.ts`:*
```ts
  const has = (piece: Series) => {
    const o = saidOf(piece);
    return (o !== undefined && isMoved(o)) || occursOn(piece, originalDate, group);
  };
```

## Why it needs a connection

Cancel and Restore wait in a queue on the phone ([[Offline cancels]]). A move doesn't. The server can refuse it, and a refusal an hour later, when you've closed the form, helps nobody. And after a move two weeks change, one of which the phone may not have. So the button says it needs a connection, the form waits for the answer, and then the weeks are fetched again.

## Check yourself

- **Predict again:** the five questions. (Answers: a ghost on Wed 14, the class on Sat 24. The class stays and the ghost goes, since Physics isn't on Wednesdays any more. It stays: the class's own dates don't hide a move. It's hidden: the 24th is after the group's last day. Still the 24th.)
- **Explain:** why does the ghost show the time the series has now, and not the time it had when you moved the class?
- **Break it:** put ghosts in the `occurrences` list with a flag. Name three places that would have to check it.
- **Trace:** you move Physics to Saturday and tap Undo in the toast. What does the phone send? And if you had already moved it once before?
