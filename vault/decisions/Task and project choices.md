# Task and project choices

The choices behind v1.0, the milestone that puts a to-do list beside the calendar. The short record is **ADR v1.0** in `JOURNEY.md`, and the words are defined in `CONTEXT.md`. Unlike [[Swap, days off and series choices]], these weren't settled in rounds of questions. They're the recommended answers from the original plan, checked against the calendar as it was really built. Treat them as first guesses that use can overturn.

## Misc is "no project"

"Buy a notebook" doesn't belong to a project. It sits in **Misc**. In the database, Misc isn't a row: it's a task whose project is empty (`NULL`). A class in no group works the same way ([[One-offs and no group]]), and for the same reason. A real row called "Misc" would need special cases everywhere: it can't be renamed, archived or deleted.

## Why depth stops at a checklist

A project holds tasks. A task holds checklist items. That's all.

Picture unlimited nesting: "App" → "Login" → "Google sign-in" → "Write the callback". Now the timer (v1.2) runs on "Google sign-in" for an hour. Does "Login" show an hour? If you drag "Login" onto Tuesday, are its children planned too? Every feature after this one would need an answer for every level.

A **checklist item** avoids the question by being almost nothing: a text and a tick. No timer, no due day, no number. If a step deserves those, it deserves to be a task.

What lost: one level of real subtasks. Moving to it later is easy, because a checklist item can be turned into a task. Going the other way would lose data.

## Status, archive and delete answer three different questions

| Question | Answer | Example |
|---|---|---|
| What happened to it? | **status**: open, done, dropped | "Learn Vim" → dropped |
| Do I want to see it? | **archived** (projects only) | "Semester 3 project" → archived |
| Should it exist? | **deleted** | a task added by mistake |

Mixing them up is how apps lose data. If "delete" secretly archives, your numbers count things you threw away. If "archive" secretly closes tasks, bringing a project back brings it back wrong. So archiving a project changes one column on the project, and nothing in its tasks.

## Delete is a trash, and why classes don't get one

Deleting a class erases it, after you type its name ([[Delete with the typed name]]). Deleting a task happens at once, with an Undo, and the task waits in "Recently deleted" for 30 days.

Why the difference? A question before every delete trains you to tap through questions. For a whole semester, one slow, careful moment is right. For a task you delete with a flick, undoing is cheaper than being asked.

The mechanism is called a **soft delete**: instead of removing the row, the database writes the time into a `deleted_at` column, and every read skips rows that have one. Restoring clears it.

A project takes its tasks with it, and they all get **the same** `deleted_at`, down to the microsecond. That's what makes restoring exact:

1. On Monday you delete the task "Old idea" from the project "App". It gets Monday's time.
2. On Tuesday you delete "App". The project and its remaining tasks get Tuesday's time.
3. You restore "App". Only rows with exactly Tuesday's time come back. "Old idea" stays deleted, as you wanted.

After 30 days the rows are removed for good. No scheduled job does it: the next time you delete something, the server first clears your rows that are too old. If you never delete anything again, old rows stay a little longer, which hurts nobody.

## Why tasks get numbers

Every row already has an id like `0193b2c4-…`. Nobody types that into a commit message. So a task also gets a small number, shown as `T-42`.

- It's counted **per user**, so mine start at 1.
- It's **never reused**. If T-42 is deleted, the next task is still T-43. Otherwise an old commit that says T-42 would point at the wrong task.
- It doesn't depend on the project. Numbers like `DSA-7` look nicer, but moving the task to another project would either change its number or make it a lie.

## Due days without guilt

A task can have a due day. After that day passes, the text still reads "due Fri 8 Jan", in the same colour. No red, no "overdue", no number on the tab. The app exists to make forgetting less scary, and an app that scolds is an app you stop opening (D-082).

## Order by hand, and a trick for storing it

You choose the order. The obvious way to store it is a position: 1, 2, 3. But moving the last of 50 tasks to the top then rewrites all 50 rows.

Instead each task has a **sort key**, a short text, and the list is sorted by it like words in a dictionary. To put a task between `a1` and `a2`, give it `a1V`: any text that sorts between the two. One row changes, whatever the length of the list. This is called *fractional indexing*, because it's the same trick as finding a fraction between 1 and 2.

In v1.0 you move a task with buttons, up or down. Dragging comes with v1.1, which needs a drag library anyway, and the buttons stay for keyboards.

## What waits

- Planning a task on the calendar: v1.1.
- The timer. It will also freeze a task's estimate when work first starts, so a later change can't make your guess look better than it was: v1.2.
- Dates in words ("tmrw 4pm") in the add box: v2, with a real parser. `@project` and `~30m` work now, because a symbol can't be misread.
- Changing tasks offline. Cancelling a class works offline because it's one small, final fact. A task has many fields that two devices could change at once, and that needs real sync (D-047).

## Check yourself
- You restore a project, and one of its tasks doesn't come back. Name the one situation where that's correct.
- Why does moving a task to another project not change its number?
- Why would a stored "Misc" project cause more work than an empty project column?
