# Checklists

> **Background:** [[One task in full and the trash]] · [[The task list]] · [[Task and project choices]]

The fifth slice of v1.0. A task can hold a checklist: "Load it", "Set the cone", "Wait a day". A line has a text and a tick, and that's all. If it needs a due day or an estimate, it's a task.

## Predict first

1. You tick all four lines. Is the task done?
2. The limit is 100 lines. A checklist has 99, and two phones each add one at the same moment. What could go wrong, and what have we got already that prevents it?
3. You tick two lines quickly. Both changes start from the task as it was when you opened the sheet. What would the screen show if each one drew "that task, plus my tick"?
4. The fields of the sheet save when you press Save. When should a tick in the checklist save?

## Files

- `apps/api/drizzle/0014_checklists.sql`: the `checklist_item` table.
- `apps/api/src/tasks/checklist.ts`: add, change, remove.
- `apps/web/src/tasks/Checklist.tsx`: the lines in the sheet.
- `apps/web/src/tasks/checklist-saver.ts`: what's typed and not saved yet, and the saving of it.
- `apps/web/src/tasks/checklist.ts`: what the list looks like after a change, before the server answers.

## Ticking the last line does nothing more

It would be easy to finish the task by itself. But a checklist is often not the whole job, and a task that disappears from under your finger is a surprise. So the row says "4 of 4 ticked", and finishing is yours.

## A table of its own

The lines could sit in the task's row as one JSON value. Then ticking a line would mean reading the whole list, changing it and writing it all back. Two phones ticking different lines at once would each write *their* list, and the second would wipe out the first one's tick. With a row per line, each tick changes its own row and nothing else.

Every answer still carries the whole task, lines included. The app then has only one shape to keep, and one way to put an answer on the screen.

The limit is counted under the user's lock, the same one that gives out numbers. The second phone waits, counts 100, and is refused.

## Two ticks in a row

The sheet keeps the task as it was when you opened it, so that a refetch can't change what you're typing. That copy is old after the first tick. Drawing the second tick on top of it would show the first one unticked again.

So a change is drawn on top of what the list has *now*:

*From `apps/web/src/tasks/task-changes.ts`:*
```ts
      putTask(queryClient, changedTask({ ...change, task: inList() }, Date.now()));
```

## Saving as you go, in a form that doesn't

The fields above wait for Save. A checklist that did the same would be odd: you tick a line because it's done, not because you plan to press Save. So a tick saves at once, and a text saves when you press Enter or leave its box.

That mix needs care in three places:

- **Enter.** In a form, Enter presses Save, and the sheet would close after the first line. The boxes here catch it and save only the line.
- **Closing.** Something typed and not yet added counts as unsaved, so the sheet warns before it closes. Pressing Save adds it as well, and waits for every line that's still on its way. Otherwise the sheet could close just before a line fails, and nobody would hear of it.
- **Failing.** The line leaves the box at once, as in the add box for tasks. If it isn't saved, it stands under the list with "Try again" and "Discard".

"Try again" sends the line with the *same id* as before. Suppose the server saved the line and only its answer got lost on the way. With a new id you'd get the line twice. With the same id the server sees that it has this one already, and just answers.

All of this lives in `checklist-saver.ts`, a plain object without any React in it. The first version sat inside the sheet's component, where its overlaps (a rename still on its way while you press Save) couldn't be tested without a browser, and a review found three bugs there. Outside it, a test hands it a pretend `send` and decides itself when each answer comes, and whether it's a failure.

## Check yourself

- Why does a line get a row and not a place in a JSON list?
- Why is the second tick drawn on top of the cached list?
- What happens to a half-typed line when you press Save?
- Why does "Try again" use the old id?
