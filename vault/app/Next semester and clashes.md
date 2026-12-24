# Next semester and clashes

> **Background:** [[Swap, days off and series choices]] · [[Changing the timing part-way]] · [[Transactions]] · [[Idempotency and retries]] · [[Recurrence engine]]

In January the timetable starts again, with mostly the same classes. **Start next semester…** on a group's form copies it: "Classes · Sem 3" becomes "Classes · Sem 4", and every class begins on the one day you pick. Before you confirm, a preview says how many classes that makes and which of them **clash**: overlap in time with something else you have. The same clash check runs whenever you save a class.

## Predict first

Made-up data. Sem 3 has Chem Lab (Thu 17:00–19:00), Physics (its timing changed in November, so it's two rows) and a one-off exam. Outside the group, Run is every day 18:00–18:30.

1. How many classes does the copy have?
2. The preview for a start on Mon 4 Jan names one clash. Which two classes, and how often?
3. Yoga is every day 19:00–20:00. Does it clash with Chem Lab?
4. You tap Create, the answer is lost on the way back, and you tap Create again. How many Sem 4s are there?

## Files

| File | What it does |
|---|---|
| `packages/core/src/swap.ts` | `nextGroupName`, `seriesToCopy`, `copiedSeries`: what a copy is |
| `packages/core/src/recurrence/clash.ts` | `findClashes`, `clashWindow`: which classes overlap, and how far ahead to look |
| `apps/api/src/calendar/swap.ts` | `previewSwap` and `swapGroup`: the reads and writes |
| `apps/api/src/calendar/clashes.ts` | `seriesClashes`: one class's clashes, asked after a save |
| `apps/web/src/groups/SwapForm.tsx`, `swap-form.ts` | The form, its preview and Undo |
| `apps/web/src/components/ClashNotice.tsx` | "Saved, but it overlaps another class" |
| `apps/web/src/components/toast-context.ts` | One toast for the whole app |

## What gets copied

*From `packages/core/src/swap.ts`:*
```ts
export function seriesToCopy(inGroup: readonly Series[]): Series[] {
  return chainsOf(inGroup)
    .map(lastPiece)
    .filter((s) => s.rule.freq !== 'once');
}
```

- `chainsOf(…).map(lastPiece)` turns rows into classes. Physics is two rows, and only the newest timing matters next semester ([[Changing the timing part-way]]).
- One-offs stay behind. An exam on 23 Nov isn't a class that starts again in January.
- Classes that ended early **are** copied. Some people give each class a last day instead of the group, and by December those would all have ended. Leaving them out would make an empty copy.

`copiedSeries` then changes four things on each row: the id, the group, the first day, and the last day and link to an earlier piece, which it empties. Cancels, notes, moves and extras live in another table, as [[Glossary|overrides]] of the old rows, so leaving them behind takes no code at all.

## Finding clashes: a sweep

A semester of 20 classes is about 700 occurrences in 16 weeks. Comparing each with every other is roughly 700 × 700 / 2 ≈ 245,000 comparisons. There's a better way, called a **sweep**: sort everything by start time and walk through once, keeping a short list of what is still going on.

*From `packages/core/src/recurrence/clash.ts` (shortened):*
```ts
  let open: Occurrence[] = [];
  for (const next of happening) {
    open = open.filter((earlier) => earlier.end > next.start);
    for (const earlier of open) {
      // …
    }
    open.push(next);
  }
```

Take Thursday: Chem Lab 17:00–19:00, Run 18:00–18:30, Yoga 19:00–20:00.

| Next | Still open, after the filter | Overlap |
|---|---|---|
| Chem Lab 17:00 | nothing | |
| Run 18:00 | Chem Lab (ends 19:00) | Run and Chem Lab |
| Yoga 19:00 | nothing: Run ended at 18:30, and Chem Lab's end, 19:00, isn't **after** 19:00 | |

`>` and not `>=` is what makes back-to-back classes fine. After sorting, each occurrence is compared only with what's still open, usually nothing or one class.

A test checks the sweep against the slow way: for 200 random timetables, comparing every pair has to give the same count. When the clever version and the obvious version always agree, you can trust the clever one.

One entry stands for two classes, however often they overlap: "Chem Lab overlaps Run, 16 times from Thu 7 Jan 2027". Sixteen lines saying the same thing would hide the one that's different.

## Why the server does it

The phone holds only the weeks you've looked at ([[Offline cache and lists]]). A class that starts in January clashes in January, which it may never have loaded. The server has every series, so it expands 16 weeks and sweeps. It starts one evening early: a class from 23:00 to 01:00 belongs to the day before, and still reaches into the first day.

The check comes **after** the save and never stops it. A lab over an evening run is your choice to make. If the check fails, the form closes as usual:

*From `apps/web/src/lib/clashes.ts` (shortened):*
```ts
  try {
    // …
    return clashes;
  } catch {
    return [];
  }
```

Swallowing an error is usually a mistake. Here the class **is** saved, and an error message at that moment would say the opposite.

## One transaction, one id

`swapGroup` creates the group, inserts the copies and, if you ticked the box, gives the old group its last day. All of it runs in one transaction ([[Transactions]]): never a new group with half its classes.

The phone makes the new group's id once, when the form opens. Say the answer to Create is lost on a bad connection, you change the start from 4 to 11 Jan, and tap Create again. The second request finds a group with that id, so no second group is made. But answering "done" would be a lie: its classes start on the 4th. So the server throws away the copied classes and copies them again, from the 11th. Nobody has seen the first copies, so nothing of yours can be lost.

The old group's last day needs the same care. If the first try ended Sem 3 and you then untick the box, the second request has to say "put the last day back", because leaving it out means "don't touch it". The form remembers that some try asked for it, and from then on always says which last day it wants.

## Undo from another screen

After Create you land on the new group's classes, with 8 seconds to undo. But the form that made the copy is gone from the screen by then, so it can't draw a toast. The toast moved to the **root layout**, the component around every screen, and any screen reaches it through a React **context**: a value that a component provides and everything inside it can read, without passing it down by hand.

Undo gives the old group its last day back first, and deletes the copy second. If the connection drops between the two, both groups are there and nothing is lost. The other way around, you could end up with the copy gone and the old semester still ended. If either step fails, the toast offers **Try again**: both can be repeated safely.

## Check yourself

- **Predict again:** the four questions. (Answers: two, Chem Lab and Physics. Chem Lab and Run, 16 times, once each Thursday for 16 weeks. No, they only touch. One.)
- **Explain:** why does the preview leave the old group out of the clashes, even when it has no last day?
- **Break it:** change `>` to `>=` in the sweep's filter. Which test fails first?
- **Trace:** you rename Chem Lab and save. Is the clash check asked? Which function decides?
