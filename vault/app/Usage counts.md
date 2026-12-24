# Usage counts

> **Background:** [[Transactions]] · [[Row-level security in our database]] · [[Idempotency and retries]] · [[Cancelling one occurrence]]

v0 is done when the calendar has carried two weeks of real classes: opened on at least 12 of 14 days, no wrong class in the last seven. "I think I used it most days" can't answer that. So the app writes down a few things about itself, in one table, `app_events`. Nothing goes to anyone else.

## Predict first

1. You skip a class. The request arrives, but the answer is lost, and the phone sends it again. How many cancels are counted?
2. You change the reason from Me to Prof. Is that another cancel?
3. Saving a cancel works, and then writing its event fails. Is the class cancelled?
4. You open the app in a basement with no signal, and close it there. Is that open counted?
5. Could a bug in our API code delete last week's events?

## Files

| File | What it does |
|---|---|
| `apps/api/src/events/events.ts` | `recordEvent`, and `recordStatus` for cancels and restores |
| `apps/api/src/routes/events.ts` | What only the phone knows: an open, a report |
| `apps/web/src/lib/events.ts` | `recordOpen` and `reportWrong` |
| `apps/web/src/calendar/ReportWrong.tsx` | "Something's wrong" on the class's sheet |
| `docs/usage-counts.md` | The queries that read the counts |

## One table for every kind

An event has a `name` ("cancel"), a time, and `props`: a small JSON object with whatever that kind needs. A cancel has a class and a reason, a batch of days off has a number of days. A table per kind would mean five tables with one or two columns each. The price is that Postgres can't check what's in `props`, so only one function writes it.

Two things never go in: a note's text and a class's title. A cancel names its class by the occurrence's key, which means nothing outside this database. A report does hold text, because you typed it there to be read.

## Counted by the server, inside the change

The phone could count its own cancels. But a cancel made offline is sent later, maybe twice, and the phone can't tell whether the first one arrived. The server can: it sees the class before and after.

*From `apps/api/src/events/events.ts` (shortened):*
```ts
export async function recordStatus(
  scope: UserScope,
  before: Occurrence,
  after: Occurrence,
): Promise<void> {
  if (before.status === after.status) return;
  if (after.status === 'cancelled') {
    // …
```

A repeated request finds the class cancelled already: the same before and after, so no event. A new reason doesn't change the status either.

`scope` is the change's own transaction ([[Transactions]]). The cancel and its event are saved together, or neither is. So a count can never be higher or lower than what really happened. The price: if writing the event failed, the cancel would fail too. For one plain insert into the same database, that's a fair trade.

## Counted by the phone

The server never hears about an open, because the saved calendar draws without it. So the phone says it, once per launch:

*From `apps/web/src/lib/events.ts` (shortened):*
```ts
  const open: CreateEvent = { id: newId(), name: 'open' };
  for (let wait = FIRST_WAIT_MS; ; wait = Math.min(wait * 2, LONGEST_WAIT_MS)) {
    try {
      return await send(open);
    } catch (error) {
      // …
      if (isUnauthenticated(error) || !shouldRetryChange(error)) return;
    }
    await untilOnlineOr(wait);
  }
```

- **It keeps trying.** The first version tried twice: at launch, and once when the browser said it was online again. On a weak signal the phone says "online" the whole time, so that second try might never come, and a day you used the app would count as a day you didn't. Now it waits 2 seconds, then 4, 8 and so on, up to 5 minutes. That growing wait is called *backoff*: a server in trouble isn't hammered.
- **The same id every time.** If the first one did arrive, the insert finds that id and does nothing.
- **It gives up when asking again can't help**: signed out, or refused.
- An open that starts and ends offline is lost. Keeping it would need a second saved queue, for a number that only has to be about right.

## Only ever added

The API connects as `tasks_app`. On this table that role may read and insert, and nothing else:

*From `apps/api/drizzle/0009_app_events.sql`:*
```sql
GRANT SELECT, INSERT ON "app_events" TO tasks_app;--> statement-breakpoint
```

There's no `UPDATE` and no `DELETE`. A bug can add a wrong event, but it can't rewrite the past. Row-level security works as on the other tables: one person's events don't exist for another.

## Check yourself

- **Predict again:** the five questions. (Answers: one. No. No: both or neither. No. No: its database role may not delete.)
- **Explain:** why does `recordStatus` compare the class before and after, and not look at what the request asked for?
- **Break it:** record the event after the transaction has ended. Which crash gives you a cancel nobody counted?
- **Try it:** run the first query in `docs/usage-counts.md` on your own database. How many days did you open the app last week?
