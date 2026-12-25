# Order by hand

> **Background:** [[The task list]] · [[Task and project choices]] · [[Upserts and row locks]] · [[Server state and caching]]

The fourth slice of v1.0. "Reorder" above a list shows two buttons on every row, up and down. The order is the same on every device, and moving one row changes one row in the database.

## Predict first

1. A list is a, b, c, d. You move d up one place. What's the smallest thing the app could send, so that it's still right if someone added a task on another device a second ago?
2. Rows sort by a short text: a has `a0`, b has `a1`. What could c get to come between them?
3. Task b was deleted, so on screen a and c are neighbours. You move d between them. May d get the key that b had?
4. You press "down" with the keyboard, and want to press it again. What could have happened to the button in between?

## Files

- `apps/api/src/tasks/sort-key.ts`: finds the two neighbours and makes a key between them.
- `apps/web/src/tasks/order.ts`: the same move on a plain list, for showing it at once.
- `apps/web/src/tasks/Reorder.tsx`: the buttons.

## Say where, not which number

The app sends "put d after b", or "put d first". It doesn't send a position like "3", because position 3 may mean something else by the time the request arrives. "After b" stays true whatever was added elsewhere.

The app doesn't send the sort key either. Two phones could work out the same key at the same moment. The server makes the key under the user's lock, so moves happen one after the other, and the second one sees what the first one did.

## Between two neighbours

*From `apps/api/src/tasks/sort-key.ts`:*
```ts
  const next = await nearest(scope, table, asc, gt(sortKey, anchor), ne(rowId, id));
  return generateKeyBetween(anchor, next);
```

`nearest` finds the first key after the anchor's. Between `a0` and `a1` the library answers `a0V`: longer, and between the two when sorted as text. There's always room for one more, because you can always add a letter. That's the difference from whole numbers, where between 1 and 2 there's nothing left, and you'd have to renumber the rest.

The search looks at *every* row of the user's: other projects, closed tasks, deleted ones. If it skipped the deleted b, d could get b's old key. Then you restore b, and two rows have the same place.

## Showing it at once

As with a tick, the app moves the row first and asks the server second. And as with a tick, going back is the hard part. You press three times, the first is saved, the other two get no answer. The right order is the one after the *first* move, not the one before all three, and not the one you see.

So the moves share one list: the order the server last agreed to. A move that's saved is applied to it. When the last one is finished, the screen takes that order. It's the same idea as `confirmed` in [[The task list]].

## Where the focus goes

React puts the rows in their new order by taking some out of the page and putting them back in elsewhere. A button inside such a row loses the focus for a moment, and the next press of Enter would go nowhere. React knows this: it remembers what had the focus before it changed the page, and gives it back.

It works only because each row has a `key` with the task's id. With the position as the key, React would leave the rows where they are and change the *texts* in them. The focus would stay on the third row, which is now a different task, and "down, down" would move two tasks one place each.

At the end of the list there's one more trap. "Down" has nowhere to go there, and a button that becomes `disabled` can't be pressed or reached any more. It gets `aria-disabled` instead. It looks switched off and a screen reader says so, but the focus stays, and the code ignores the press:

*From `apps/web/src/tasks/Reorder.tsx`:*
```ts
          // Not `disabled`: at the end of the list the button would lose the focus.
          aria-disabled={off}
```

## Check yourself

- Why does the app send "after b" and not a position or a key?
- Why does the search for a neighbour include deleted tasks?
- Three moves, only the first is saved. Which order must the screen end up with?
- What goes wrong if a list uses the position as its `key`?
