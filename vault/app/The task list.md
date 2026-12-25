# The task list

> **Background:** [[Upserts and row locks]] · [[Idempotency and retries]] · [[Server state and caching]] · [[Task and project choices]]

The first slice of v1.0: a second section called Tasks, with one list, Misc. Type a line, press Enter, tick it off. It sounds like the smallest app in the world, and three things in it are harder than they look: giving out numbers, keeping an order, and showing a tick before the server has heard of it.

## Predict first

1. Two phones add a task at the same moment. The highest number so far is T-7. How do you make sure they get T-8 and T-9, and not both T-8?
2. The answer to "add a task" gets lost, so the phone sends it again. Does the task end up with two numbers?
3. You tick three tasks quickly. After the first tick is saved, the app fetches the list again. What might happen to the other two ticks?
4. You finish a task at 11 pm. Where is it at 1 am?

## Files

| File | What it does |
|---|---|
| `packages/core/src/tasks.ts` | What a task is, its three states, `T-42` |
| `apps/api/drizzle/0011_tasks.sql` | The `task` and `task_counter` tables, with row-level security |
| `apps/api/src/tasks/tasks.ts` | List, add, change |
| `apps/web/src/tasks/task-list.ts` | What's shown and what's folded away |
| `apps/web/src/tasks/task-changes.ts` | Showing a change before the server answers |
| `apps/web/src/components/SectionTabs.tsx` | The tabs: at the bottom on a phone, a rail on a laptop |

## Giving out numbers

The obvious way is "highest number plus one". Two requests at once both read 7, and both write 8. One of them breaks the rule that numbers are unique, and fails. And if T-7 is ever removed for good, the next task becomes T-7 again, and an old commit points at the wrong thing.

So each user has a row in `task_counter` that holds the last number given out, and adding a task starts by **locking** that row:

*From `apps/api/src/tasks/lock.ts`:*
```ts
    .insert(taskCounter)
    .values({ userId: scope.userId })
    // Changing nothing still takes the lock; `do nothing` wouldn't.
    .onConflictDoUpdate({
```

A lock on a row means: anyone else who wants it waits until my transaction ends. The second phone waits a few milliseconds, then reads 8 and takes 9.

The statement is an *upsert*, "insert, or update if it's there". A new user has no counter row, and you can't lock a row that doesn't exist, so it's made on the way. When it does exist, the update sets the number to itself. Nothing changes, but Postgres locks a row it updates, and that's what we want.

Under that lock, the code first looks for a task with the id it was sent. That covers the lost answer: the retry finds the task the first try made, and no number is used. Looking *before* taking the lock wouldn't be enough, because the first try might still be running.

## Keeping an order

New tasks go to the end. The order is stored as a short text per task, the sort key ([[Task and project choices]] explains the trick):

*From `apps/api/src/tasks/sort-key.ts`:*
```ts
  return generateKeyBetween(await nearest(scope, table, desc), null);
```

`nearest(…, desc)` is the last key there is, and `generateKeyBetween(last, null)` means "something after `last`, with nothing after it". It comes from a small library, `fractional-indexing`.

One trap: the keys use capitals and small letters, and count on `B` coming before `a`, as in the computer's own character table. Postgres normally sorts text the way a language does, where `a` comes before `B`. So the column says how to compare:

*From `apps/api/src/db/schema.ts`:*
```ts
const sortKey = customType<{ data: string }>({ dataType: () => 'text collate "C"' });
```

A *collation* is a set of sorting rules, and `"C"` is the plain one: byte by byte. Without it everything looks fine until the day a key contains a small letter.

## A tick you see at once

Ticking changes the list on the screen straight away and sends the request after. That's called an *optimistic update*: act as if it will work, and take it back if it doesn't.

*From `apps/web/src/tasks/task-changes.ts` (shortened):*
```ts
      putTask(queryClient, changedTask({ ...change, task: inList ?? change.task }, Date.now()));
      return confirmed;
```

`confirmed` is the task as the server last had it. If the change fails, that's what goes back on the screen. It would be simpler to put back what was there before the change, but that can be a guess too: tick with no signal, then Undo, and both fail. "Before the Undo" was "done", which the server never agreed to. So changes to one task share a single `confirmed`, and only the server's answers update it.

A new task that fails keeps its text, above the box, with "Try again". It's kept in TanStack Query's list of writes and not in the add box itself, because the box is gone the moment you switch to the calendar.

After a change the app also fetches the list again, in case something changed on another device. The danger is *when*. You tick A, B and C. If the list is fetched as soon as A is saved, the server may answer with "A done, B open, C open", and B and C jump back for a moment. So the fetch waits for the last change:

*From `apps/web/src/tasks/task-changes.ts` (shortened):*
```ts
const isLastWrite = (queryClient: QueryClient) =>
  queryClient.isMutating({ mutationKey: TASK_WRITE }) <= 1;
```

There's a second danger, with Undo. Tick, then press Undo half a second later: that's two requests, and nothing says the first one arrives first. If they swap, you pressed Undo and the task is done. So all task changes share one **scope**, which makes TanStack Query send them one at a time, in the order you made them. The screen doesn't wait for that. Both changes show at once, and only the sending queues up.

Offline cancels don't write their guess into the cache like this ([[Offline cancel choices]]): they can wait for days, and the saved copy would hold guesses beside the server's answers. A task change lives for a second and needs a connection, so the simple way is fine here.

## Done today, folded tomorrow

A finished task stays in its place, struck through, until the day is over. Then it goes under "Done", and after seven days the server stops sending it.

"The day is over" uses your day, not the calendar date ([[The user's day]]). If your day starts at 4 am, a task finished at 11 pm is still in its place at 1 am.

The server needs the opposite of its usual question. Usually it asks "which day is this moment in?". Here it asks "at which moment did last Monday start?", which is `startOfDay`. It has one odd case. In places with daylight saving, one night a year the clock jumps from 2:00 to 3:00. If your day starts at 2:30, that time doesn't exist that night. The day then starts at the jump, at 3:00. The first version said 3:30, and a test that checks `startOfDay` against `localDateOf` caught it: 3:15 was in the new day by one function and before it by the other.

## Check yourself

- **Predict again:** the four questions. (Answers: lock a counter row. No: the retry finds the first task, under the lock. They'd jump back for a moment. In its place if your day starts later than 1 am, else under Done.)
- **Explain:** why does the upsert set a number to itself?
- **Break it:** move the `findTask` call above `lockCounter`. Which test in `tasks.test.ts` fails, and does it fail every time?
- **Try it:** in `psql`, run `select 'a' < 'B', 'a' collate "C" < 'B' collate "C";`. Why are the answers different?
