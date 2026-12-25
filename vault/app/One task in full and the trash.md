# One task in full, and the trash

> **Background:** [[Projects]] · [[The task list]] · [[Transactions]] · [[Shared form pieces]]

The third slice of v1.0. Tapping a task opens a **sheet** with everything about it: title, project, due day, estimate and notes, plus Drop and Delete. Deleting asks nothing. It happens at once, with Undo, and for 30 days the task waits under "Recently deleted".

## Predict first

1. You delete the task "Buy clay". A day later you delete its whole project, Pottery, with two more tasks in it. Then you restore Pottery. Should "Buy clay" come back too? How would the code know?
2. Deleted rows have to go for good after 30 days. Who does that, if the app has no job that runs at night?
3. You type "soon" in the estimate box and press Save. What would happen if the form just sent `null` for an estimate it can't read?
4. You're typing notes and touch the dark area beside the sheet by accident. What should happen?

## Files

- `apps/api/src/tasks/trash.ts`: delete, restore, list, and the cleaning up.
- `apps/api/drizzle/0013_task_details.sql`: the new columns.
- `packages/core/src/estimate.ts`: reads and writes `1h30m`.
- `apps/web/src/tasks/TaskSheet.tsx` and `task-form.ts`: the sheet, and its rules without the drawing.
- `apps/web/src/routes/tasks_.deleted.tsx`: "Recently deleted".

## A row that is deleted but still there

Deleting doesn't remove the row. It writes the time into a column, `deleted_at`, and every normal query skips rows that have one. This is called a **soft delete**, and restoring is then easy: empty the column.

Its danger is the query that forgets to skip them. So the filter sits in the one helper that every query for a single task goes through:

*From `apps/api/src/tasks/tasks.ts`:*
```ts
const mine = (scope: UserScope, id: string) =>
  and(eq(task.userId, scope.userId), eq(task.id, id), isNull(task.deletedAt));
```

A foreign key doesn't know about `deleted_at` either. It sees that the project's row exists and is satisfied. So before a task goes into a project, the code checks that the project isn't deleted. It does that under the user's lock, so the project can't be deleted between the check and the write.

## Exactly those tasks

When a project is deleted, the project and its tasks get the *same* time, to the millisecond:

*From `apps/api/src/tasks/trash.ts` (shortened):*
```ts
  await scope.tx.update(project).set({ deletedAt: now }).where(isProject(scope, id));
  await scope.tx
    .update(task)
    .set({ deletedAt: now })
```

Restoring looks for tasks of this project with that time. "Buy clay" was deleted a day earlier, so its time is different, and it stays in the trash. No extra column is needed to remember who went with whom.

If you restore "Buy clay" while Pottery is still deleted, it has no project to go back to, and goes to Misc.

## Cleaning up without a night job

Each delete first removes what has been in the trash for more than 30 days, and only from the user who's deleting. If you never delete anything again, old rows stay a bit longer, but they're out of the list and they cost almost nothing. A scheduled job would be one more thing to run and to notice when it breaks.

## Not losing what you typed

The sheet closes only when the server has the changes. If saving fails, everything you typed is still in the boxes, with the reason above them.

Three small traps:

- **An estimate it can't read.** Sending `null` would *clear* the old estimate, and you'd only notice weeks later. So the form says "Estimate must look like 30m, 2h or 1h30m".
- **A day typed halfway.** For "12/18/----" the browser hands the page an empty string, the same as for "no day". The input's `validity.badInput` tells the two apart.
- **A tap beside the sheet.** It normally closes a sheet. With something unsaved, the sheet stays and says "Your changes aren't saved", with a button to discard them:

*From `apps/web/src/components/Sheet.tsx`:*
```ts
  const leave = () => {
    if (mayClose(close)) close();
  };
```

## A due day without guilt

"Due Fri 18 Dec" looks the same on the 17th and on the 19th. There's no red, and the word "overdue" isn't in the app. That's a decision (D-082), and it makes the code shorter too: the line under a title doesn't need to know what day it is.

Dropping a task isn't the same as finishing it. A dropped task is struck through and says "Dropped", its box isn't ticked, and the project doesn't count it at all.

## Check yourself

- Why does a project's delete write one shared time?
- What would go wrong if a query forgot `isNull(task.deletedAt)`?
- Why check that a project isn't deleted when there's a foreign key already?
- How does the form tell "no due day" from "half a due day"?
