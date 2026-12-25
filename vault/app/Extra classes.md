# Extra classes

> **Background:** [[Moving one class]] · [[Recurrence engine]] · [[Idempotency and retries]] · [[Offline cancels]] · [[Swap, days off and series choices]]

The Physics teacher holds a make-up lecture on Saturday at 11:00, in another room. No rule makes that class: Physics meets on Mondays and Wednesdays. **Add extra class…** in the calendar's + menu adds it. You pick the class it belongs to, then a date. The time, duration and room start as the class's own, and you change what's different.

## Predict first

Made-up data. Physics meets Mon and Wed at 10:00 for 60 minutes in C-301. You add an extra on Sat 26 Dec at 10:00 and leave the room as it is.

1. The save reaches the server, but the answer is lost on the way back. You tap Save again. How many extras are there?
2. Before that second tap, you change the time to 12:00. What's the extra's time now?
3. Next week you change Physics' room to D-105. Which room does the extra show?
4. You change Physics to Tuesdays, "Applies from" 21 Dec. Is the extra still there?
5. With no signal, you skip the extra. Does that work? Can you remove it?

## Files

| File | What it does |
|---|---|
| `packages/core/src/recurrence/expand.ts` | `resolveExtra` turns the row into an occurrence |
| `packages/core/src/recurrence/keys.ts` | `extraKey` and `extraIdOf`: an extra's identity |
| `apps/api/src/calendar/extras.ts` | Add, cancel, restore and remove |
| `apps/web/src/extras/extra-form.ts` | The form's values, class list and errors |
| `apps/web/src/extras/ExtraForm.tsx`, `RemoveExtra.tsx` | The form, and the question before removing |

## One row, in a table that already existed

An extra is stored in `occurrence_override`, next to cancels and moves, with `kind = 'extra'` ([[Core types]]). The engine could already draw one. What was missing was a way to make one, and one column: `location`, for a make-up class in another room.

That column has three meanings, and the difference matters:

| `location` | What you see | Why |
|---|---|---|
| `NULL` | The class's room, whatever it is now | You didn't change it, so it follows the class |
| `'Lab 2'` | Lab 2 | You said so |
| `''` (empty) | No room | You cleared the box |

The form sends `null` when the box still holds the class's own room:

*From `apps/web/src/extras/extra-form.ts` (shortened):*
```ts
  const location = values.location.trim();
  return {
    // …
    location: location === (picked?.location ?? '') ? null : location,
  };
```

The time works differently. It is always stored, even when it's the class's usual time. "Saturday at 10:00" is something you decided and told people. If Physics moves to 09:00 next month, Saturday's lecture was still at 10:00.

## What it's called

A normal class is named by its series and the date the rule made: "Physics, 14 October". An extra has no such date. Its date could serve, but two extras on one Saturday would then share a name. So an extra is named by the id of its own row:

*From `packages/core/src/recurrence/keys.ts`:*
```ts
export const extraIdOf = (occ: Pick<Occurrence, 'key' | 'extra'>): string | undefined =>
  occ.extra ? occ.key.slice('x:'.length) : undefined;
```

That is why extras have their own address, `/api/v1/extras/<id>`, and don't use `/api/v1/occurrences/<series>/<date>`.

The phone's queue of offline changes needed the same. A waiting change now names either a series and a date, or an extra's id:

*From `apps/web/src/calendar/model/queued.ts`:*
```ts
export const isAbout = (
  q: Omit<ShownChange, 'change' | 'waiting'>,
  occ: Pick<Occurrence, 'key' | 'seriesId' | 'originalDate' | 'extra'>,
): boolean =>
  q.extraId === undefined
    ? q.originalDate !== null && q.seriesId === occ.seriesId && q.originalDate === occ.originalDate
    : q.extraId === extraIdOf(occ);
```

The field was added, and nothing was renamed. A cancel that was already waiting on your phone when the app updated has no `extraId`, so it takes the first branch, exactly as before.

## A retry that corrects

The phone makes the id when the form opens, and every tap on Save sends the same one. So a second try can't add a second class ([[Idempotency and retries]]).

Creating a class or a group answers a repeat with the row it already has, unchanged. For an extra that would be a trap. You save 10:00, the answer is lost, you see an error, you fix the time to 12:00 and save again. "Already have it" would say success and keep 10:00. So here a repeat updates the row:

*From `apps/api/src/calendar/extras.ts` (shortened):*
```ts
  const [added] = await scope.tx
    .insert(occurrenceOverride)
    .values({ id, userId: scope.userId, kind: 'extra', ...place })
    .onConflictDoNothing({ target: occurrenceOverride.id })
    .returning();
  const row = added ?? (await update(scope, id, place));
  if (!row) throw idTaken();
```

- The insert either makes the row or does nothing because the id exists.
- `update` only touches a row that is **yours** and is an **extra**. Anything else matches no row, and the answer is a 409: that id is taken.

## What an extra survives

It follows the rule for everything you place by hand ([[Moving one class]]): only the group's last day hides it.

- **A new timing, or a new last day for the class:** it stays. It never came from the timing.
- **A day off on that Saturday:** it stays. You added it on purpose. The Days off preview names it, so you can cancel it yourself.
- **Deleting the class:** it goes too. An extra Physics without Physics means nothing. The database does this through the foreign key (`on delete cascade`). An extra also counts as history, so the delete asks you to type the class's name.

## Cancel or remove?

Both take it off your plans, and they say different things. **Cancel** says "this class was planned, and it didn't happen" or "I didn't go". It stays on the calendar, striped, and will count for attendance. **Remove** says "this was never a class": you picked the wrong Saturday. The row is deleted.

Remove asks one plain question, with the focus on **Keep it**, the safe answer. There's no name to type: one class is quick to add again.

There's no Move for an extra. Its date isn't a change to anything, so there would be no old slot to leave a ghost in. Remove it and add it again.

## Offline

Cancel and Restore queue, like for any class. Adding and removing need a connection: the server has to check the group's last day, and a refusal hours later, with the form long closed, helps nobody. The + menu says "Needs a connection" while you're offline.

## Check yourself

- **Predict again:** the five questions. (Answers: one. 12:00. D-105, because the room was left as the class's own. Yes. Skipping works and waits to sync; removing needs a connection.)
- **Explain:** why does the room follow the class while the time doesn't?
- **Break it:** make a repeated save answer with the row as it is, the way creating a group does. Which story ends with you at the wrong time on Saturday?
- **Trace:** you skip an extra offline, and before you're back online you remove it on your laptop. What does the server answer the phone, and what does the phone tell you?
