# Notes on one class

> **Background:** [[Offline cancels]] · [[Mutations and offline queues]] · [[Server state and caching]] · [[Cancelling one occurrence]] · [[Swap, days off and series choices]]

"Bring the lab manual" belongs to next Friday's Physics, not to every Physics. The class's sheet has a **Note** box for it. There's no Save button: the text saves itself a second after you stop typing, and when the sheet closes. With no signal it waits on the phone. The calendar shows a dot, and the note's first words when the block is tall enough.

## Predict first

Made-up data. Friday's Physics has no note yet.

1. Offline, you tap Me on it, open it again, type "Bring", wait, then type " the manual", wait. How many changes wait to sync?
2. A note has 2,000 words. How much of it does the calendar load?
3. You wrote a note on your laptop. The phone goes offline and you open that class for the first time. What's in the box?
4. You paste an article of 5,000 words and close the sheet. Where is it now?
5. You move the class to Saturday. Where's the note?

## Files

| File | What it does |
|---|---|
| `packages/core/src/note.ts` | The limits, `countWords`, and `notePreview` |
| `apps/api/src/calendar/occurrences.ts` | `changeOccurrence` writes the note, `noteOf` reads it |
| `apps/web/src/calendar/NoteBox.tsx` | The box: when it saves, and what it shows |
| `apps/web/src/calendar/model/note.ts` | "Too long", and the links in a note |
| `apps/web/src/lib/occurrence-queue.ts` | `dropOlderNotes`: only the newest version waits |

## Two shapes of one note

A note can be 18 KB. The calendar loads weeks at a time and keeps them on the phone, so whole notes there would be megabytes. So there are two reads:

- **The calendar** carries `notePreview`: the first 100 characters on one line, or `null`.
- **The sheet** asks for the whole text: `GET /api/v1/occurrences/<series>/<date>/note`.

*From `packages/core/src/note.ts`:*
```ts
  const line = (note ?? '').trim().replace(/\s+/g, ' ');
  if (line === '') return null;
  // By code point, so an emoji is never cut in half.
  const chars = [...line];
  return chars.length <= PREVIEW_CHARS ? line : `${chars.slice(0, PREVIEW_CHARS).join('')}…`;
```

Why `[...line]` and not `line.slice(0, 100)`? JavaScript stores text in 16-bit units, and 📚 takes two of them. `slice` counts units, so it can keep half an emoji, which shows as �. Spreading a string into an array goes by whole characters (*code points*).

The preview is cut in core, by the engine, not by the calendar route. Every answer that contains an occurrence goes through the engine, so no route can forget to cut.

## When it saves

Saving on every key would be a request per letter. Waiting for the typing to stop is called **debouncing**:

*From `apps/web/src/calendar/NoteBox.tsx`:*
```tsx
  useEffect(() => {
    if (typed === null || !settled) return;
    const timer = setTimeout(() => latest.current(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [typed, settled]);
```

Each key changes `typed`. React then runs the cleanup from last time (`clearTimeout`) and starts a new timer. Only a timer nobody cancels for a second gets to save. (`settled` waits for one more thing, explained below.)

One second is a long time if you type and close at once. So it also saves when the box goes away (the sheet closed, or you opened Move), and when the app goes to the background. On a phone that last moment may be all the warning a page gets before it's killed.

## What the box shows

Three answers can exist at once: what you typed since the sheet opened, the version waiting in the queue, and the server's. The newest wins, in that order.

There's a fourth case. The block says there's a note, but the whole text isn't on this phone, and there's no signal. An empty box would be a trap: type one word, and it would replace a note you can't see. So there's no box, only the first words and "It needs a connection".

### Two devices, one note

You wrote "Quiz today" on the laptop. The phone's calendar is a day old and shows no note. You open the class on a slow connection and type "Bring the manual" before the laptop's note arrives.

Saving what you typed would wipe out the quiz, and you'd never know it had been there. So when the server's answer arrives after the typing began, the box compares it with the texts it already knows: the one it began from, and those it sent itself. A text it has never seen was written somewhere else, and then it keeps both:

```
Quiz today

Bring the manual
```

You can delete the half you don't need. The timer holds back until that answer is in (`settled`). If the read fails, or there's no signal, there's nothing to compare with, and what you typed is saved.

## Only the newest version waits

Offline, a note typed in ten bursts would queue ten versions, each with the whole text. Nine of them are out of date. So a new version first removes the older ones:

*From `apps/web/src/lib/occurrence-queue.ts`:*
```ts
function dropOlderNotes(queryClient: QueryClient, newer: OccurrenceName): void {
  const cache = queryClient.getMutationCache();
  for (const mutation of cache.findAll(QUEUED_CHANGES)) {
    const queued = mutation.state.variables as QueuedChange;
    if (mutation.state.isPaused && 'note' in queued.change && sameName(queued, newer)) {
      cache.remove(mutation);
    }
  }
}
```

- **`'note' in queued.change`**: a waiting cancel of the same class stays. That's why a request carries a cancel **or** a note, never both. If a note's request also carried the class's status, an old note could bring back a cancel you had already undone.
- **`isPaused`**: only versions that aren't on their way. A request that got a 503 is waiting for its next try, and nothing can call it back. Forgetting it here would be worse than keeping it: it would still go out, perhaps *after* the newer one. Left in the queue, it goes first, and the newer one lands on top.

Cancels don't do this. Three quick taps on Me, Prof and Restore are sent as three requests, because they're tiny and the order is what matters ([[Offline cancels]]).

## After it's saved

The answer to a note's request is the occurrence, with the new first words. It goes into the calendar's weeks like any change. The whole text goes into the cache that the sheet reads, so the next time you open the class, even offline, it's there.

## Too long

3,000 words is the limit, checked by the server and by the box. Over it, the box says so and stops saving. Closing the sheet keeps the text in memory, so opening the class again brings it back. Reloading the app loses it: it never fitted, and it was never saved.

## Links

A text box can't hold a tappable link, so the addresses found in the note are listed below it.

- Only `http://` and `https://`. A `javascript:` address would run code in our page when tapped.
- `rel="noopener noreferrer"`: the page that opens gets no handle on our tab, and isn't told where you came from.
- The server never opens them, not even for a title. A server that fetches any address it's given can be pointed at addresses only it can reach. That attack is called *SSRF* ([[Swap, days off and series choices]]).

## Check yourself

- **Predict again:** the five questions. (Answers: two, the cancel and the newest note. 100 characters. No box: the first words, and "It needs a connection". Not saved, but kept in memory until the app reloads. On Saturday, with the class.)
- **Explain:** why may the queue drop an old note but not an old cancel?
- **Break it:** let the box start empty while the whole note is still loading. Which story ends with a lost note?
- **Trace:** you type a word and close the sheet 200 ms later, offline. Name every place the text goes until the server has it.
