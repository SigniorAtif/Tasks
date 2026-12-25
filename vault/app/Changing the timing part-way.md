# Changing the timing part-way

> **Background:** [[Swap, days off and series choices]] · [[Recurrence engine]] · [[Transactions]] · [[Upserts and row locks]] · [[Series form]]

Physics meets Mon and Wed at 10:00. From Wed 14 Oct it meets Tue and Thu at 11:00. If the app simply changed the row, last Monday's class would turn into a Tuesday class that never happened. So a new **timing** (the days, the repeat interval, the start time, the duration) asks one question, **Applies from**, and the series is **split** on that day: the old row ends the day before, and a new linked row carries on.

You never see two rows. Both halves read as one Physics, everywhere. Why it's done this way: [[Swap, days off and series choices]].

## Predict first

Made-up data. Physics meets Mon and Wed at 10:00 since 5 Oct. You skipped Wed 7, Mon 19 and Wed 21 Oct. You change the days to Wed and Fri, Applies from Wed 14 Oct.

1. How many rows does the `series` table hold afterwards, and what is the old row's last day?
2. Which row does the skip on 21 Oct belong to now? And the one on 19 Oct?
3. The new days turn out to be wrong, so you put Mon and Wed back, Applies from Mon 19 Oct. Does the skip on 19 Oct come back?
4. Your phone was offline and still holds a skip for "Physics (old row), 28 Oct". What does the server do with it?

## Files

| File | What it does |
|---|---|
| `packages/core/src/recurrence/split.ts` | `splitSeries`: works out the two halves ([[Recurrence engine]]) |
| `packages/core/src/recurrence/chain.ts` | `chainsOf`, `chainOf`, `lastPiece`: which rows are one class |
| `apps/api/src/calendar/series.ts` | `updateSeries` and `deleteSeries`, which act on the whole chain; `splitAt`, the writes |
| `apps/api/src/calendar/overrides.ts` | `moveOverrides`: hands the later cancels to the new half |
| `apps/api/drizzle/0006_one_next_piece.sql` | A series is continued by at most one other |
| `apps/web/src/series/form-values.ts` | `changesTiming`, `correctsAll`, `toSplit`: when the form asks, and what it sends |

## A chain of rows

The new row points back at the old one with `previous_series_id`. Split twice, and there are three rows in a line: a **chain**. The last one is the piece in force from now on.

```mermaid
flowchart LR
  a["Physics<br/>Mon, Wed 10:00<br/>5 Oct – 13 Oct"] --- b["Physics<br/>Tue, Thu 11:00<br/>from 15 Oct"]
```

The new half starts on 15 Oct, not 14 Oct: its first day is the first day it really meets, so "every 2 weeks" counts from a real class.

*From `packages/core/src/recurrence/chain.ts` (shortened):*
```ts
export function chainsOf<T extends Linked>(series: readonly T[]): [T, ...T[]][] {
  const byId = new Map(series.map((s) => [s.id, s]));
  const continued = new Set(series.map((s) => s.previousSeriesId));
  return series
    .filter((s) => !continued.has(s.id))
```

What to notice:
- `continued` holds every id some other row points back at. A row that is in it has a later piece, so what's left after the filter is the **last** piece of each class. From there the function walks backwards, link by link.
- `[T, ...T[]]` is the type "a list with at least one item". A chain is never empty, and with this type `chain[0]` needs no check.
- The API and the app share it. The Groups screen lists `lastPiece` of each chain, so Physics is one row there.

## What the form asks

Change the timing, and **Applies from** appears, set to today. The hint under it says what will happen:

| Applies from | What happens |
|---|---|
| a day after the first day | Split there. "Classes before this day keep the old timing." |
| the first day | A correction: every class changes, past ones too, and nothing is split |

Title, room, subject, colour and group never ask. A typo in a room should be fixed everywhere.

A class that was split shows what it was, "Earlier: Mon, Wed · 10:00 AM, until 13 Oct 2026", in the place of First day. The first day of the newer half can't be edited: moving it would leave a gap or an overlap between the two.

## One request, one transaction

The form sends one `PATCH` to `/api/v1/series/<id>`:

```json
{
  "rule": { "freq": "weekly", "interval": 1, "byDay": ["TU", "TH"] },
  "startTime": "11:00",
  "split": { "from": "2026-10-14", "id": "0199d8a2-0000-7000-8000-000000000003" }
}
```

The `id` is for the new row, and the phone makes it, like every id ([[Idempotency and retries]]). If the answer is lost and the same request goes again, the server finds a piece with that id already in the chain, and answers with the class as it is. One split, not two.

The rest of the request is still applied. Say the answer to "11:00" was lost, you fix the time to 11:30 and tap Save again. The id is the same, so nothing is split twice, but the piece it names gets 11:30. A server that only said "already done" would have dropped your fix without a word.

On the server, three writes happen together or not at all ([[Transactions]]): the old row gets its last day, the new row is inserted, and the later cancels change owner.

*From `apps/api/src/calendar/series.ts` (shortened):*
```ts
export async function lockChain(
  scope: UserScope,
  id: string,
): Promise<[Series, ...Series[]] | undefined> {
  await scope.tx
    .select({ id: series.id })
    // …
    .for('update');
  // Read after the lock, by its own statement: it sees what the one we waited for wrote.
  return chainOf(await listSeries(scope), id);
}
```

`for('update')` is `SELECT … FOR UPDATE`: it locks the rows it reads until the transaction ends. Two phones that split Physics at the same moment would otherwise both read "one row, no later piece" and both add one. Now the second waits. When it goes on, it reads the list again and finds the first one's new half. The reading has to be a separate statement, because a statement sees the database as it was when that statement began ([[Upserts and row locks]]).

A cancel takes the same lock. Without it, this could happen: the cancel for 28 Oct looks up the class and finds the old row, the split ends that row on 13 Oct and hands its cancels over, and only then is the cancel written, onto a row that no longer has a 28 Oct. The phone would hear "cancelled", and the calendar would show the class as on.

The unique constraint on `previous_series_id` is the same promise, kept by the database: at most one row may continue a given row. Rows with no earlier piece all hold `NULL` there, and `NULL`s never count as equal in a unique constraint.

## Correcting and ending a split class

A class with an earlier timing has two more cases:

| You do this | What happens |
|---|---|
| Change the newest timing again, with Applies from inside the gap before its first day | That piece is corrected in place. Tue and Thu from Wed 14 Oct began on Thu 15; make it Wed and Fri from the 14th, and it begins on Wed 14. No third row |
| Choose a day the earlier timing already covers | Refused, on Applies from: "must be after 2026-10-13: the timing changed then" |
| Archive before the newest timing has begun | That timing never happened, so its row goes, its cancels return to the row before, and that row gets the last day |
| Set a last day before a timing that **has** begun | Refused, on Last day: past classes are never rewritten |

The third row matters most on the day you make the change. Split Physics from today, then archive it a minute later: Archive sets the last day to yesterday, before the new row even starts. Without this case the app could only offer Delete, and Delete takes the whole history.

## What happens to your cancels

A cancel belongs to a row and a date. Those before the split stay where they are. **All** the later ones move to the new half, including those on days it never meets.

Why move one that can't show? Say you skipped Mon 19 Oct and the class moves to Wed and Fri. The skip is hidden: no Monday class, nothing to cancel. If it stayed with the old row, it would be stuck there, because that row ended on 13 Oct. In the new half it waits. Put Monday back, and it shows again, as the form's warning promises ([[Series change warnings]]).

The form counts these before you save, and only from the day you picked: earlier ones aren't touched, so they aren't counted.

**A late one from an offline phone.** A queued cancel names the row it was made on. If that row no longer has the date, the server looks along the chain for the piece that does, and puts the cancel there. The phone notices that the answer names another row and fetches its weeks again ([[Offline cancels]]).

## Check yourself

- **Predict again:** the four questions. (Answers: two rows, and the old one ends on 13 Oct. The new row has both, 19 Oct hidden. Yes. It cancels the class on 28 Oct in the new row, which has that Wednesday.)
- **Break it:** put the list read *before* the lock in `lockChain`. What can two phones do now, and what stops the damage?
- **Explain:** why does changing only the start time split the class, when no date changes?
- **Trace:** you delete Physics from an occurrence last week, which belongs to the old row. Which rows go?
