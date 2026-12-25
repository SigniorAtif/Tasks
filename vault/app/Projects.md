# Projects

> **Background:** [[The task list]] · [[Task and project choices]] · [[Postgres and SQL basics]] · [[Row-level security]]

The second slice of v1.0. A **project** is a named, coloured set of tasks: Pottery, with "Pick a glaze" and "Fire the kiln" in it. A task is in one project, or in none, and "none" is what the screen calls Misc. When a project is over you archive it: it moves out of sight and nothing in it changes.

## Predict first

1. Two projects may not both be called Pottery. But an archived Pottery from last year shouldn't stop you making a new one. How would you tell the database that?
2. The row shows "2 of 5 done". Would you store those two numbers on the project, or count them each time?
3. Someone sends "put my task in project X", and X belongs to another user. Which part of the system should say no?
4. You move T-4 from Misc to Pottery. Which place in Pottery's list should it get?

## Files

- `packages/core/src/tasks.ts`, `schemas.ts`: what a project is, and what a request may say about one.
- `apps/api/drizzle/0012_projects.sql`: the `project` table, and `project_id` on `task`.
- `apps/api/src/tasks/projects.ts`: list, add, change.
- `apps/api/src/tasks/lock.ts`: the lock from [[The task list]], now in a file of its own because projects have an order too.
- `apps/web/src/projects/`: the rows on the Tasks screen, and the form.
- `apps/web/src/routes/projects.$projectId.tsx`: one project's tasks. It uses the same `TaskList` and `AddTask` as Misc.

## A rule for some of the rows

A **unique index** makes the database refuse a second row with the same value. A plain one on the name would be too strict, because of the archived Pottery. So this one has a condition:

*From `apps/api/src/db/schema.ts`:*
```ts
    uniqueIndex('project_active_name_unique')
      .on(table.userId, sql`lower(${table.name})`)
      .where(sql`${table.archivedAt} is null and ${table.deletedAt} is null`),
```

Read it from the bottom. Only rows that aren't archived or deleted are in the index. In there, the pair of user and small-letter name must be unique, so "Pottery" and "pottery" clash, and two users can both have a Pottery. An index with a `where` is called a **partial index**.

Could the API check first, "is there a Pottery already?", and then insert? Two requests at once would both hear "no", and both insert. The database checks at the moment of writing, so there's no gap.

One result you might not expect: bringing an archived project back can fail. While Pottery was archived you made a new Pottery, and now there would be two. The API answers with a 422 on the name, the form says "Name is already used by another project", and you rename one.

The database's own error only says that the index `project_active_name_unique` was violated. This turns it into a sentence for the right box:

*From `apps/api/src/db/constraints.ts`:*
```ts
const UNIQUES: Record<string, FieldProblem> = {
  project_active_name_unique: { path: 'name', message: 'is already used by another project' },
};
```

## Counting instead of storing

"2 of 5 done" isn't stored anywhere. If it were, every tick, new task, move and delete would have to update it too, and the first one to forget would leave a wrong number for good. Counting a few hundred rows takes the database a moment nobody notices:

*From `apps/api/src/tasks/projects.ts` (shortened):*
```ts
    sql`count(${task.id}) filter (where ${task.status} = ${status})`.mapWith(Number);
  // …
    .leftJoin(
      task,
      and(eq(task.userId, project.userId), eq(task.projectId, project.id), isNull(task.deletedAt)),
```

- `filter (where …)` counts only some of the rows, so one query gives both numbers.
- A **left join** keeps a project that has no tasks. A normal join would drop it, and your new, empty project would be missing from the list.
- `mapWith(Number)`: Postgres counts in a type that can be too big for a JavaScript number, so its driver returns text. This turns "2" into 2.

Dropped tasks are in neither number. A task you decided against shouldn't make the project look unfinished.

## Whose project is it?

The database says no, with a **foreign key**: a column that must point at an existing row in another table. Ours points with two columns at once, the user and the project:

*From `apps/api/src/db/schema.ts`:*
```ts
      columns: [table.userId, table.projectId],
      foreignColumns: [project.userId, project.id],
```

"There must be a project with this id *and my user id*." Bob can send the id of Alice's project, but the pair (Bob, Alice's project) doesn't exist, so the write is refused. Row-level security alone would not catch this, because Postgres skips it when it checks foreign keys.

## Moving a task

A moved task goes to the end of its new list. Its old place means nothing there: it was "between the notebook and the bike", and those aren't in Pottery. It keeps its number, since T-4 is a name and not a position.

A request that "moves" a task to the project it's already in must change nothing. Without that check, sending the same request twice would push the task to the end of its own list.

You move a task from its sheet: [[One task in full and the trash]].

## Check yourself

- Why does the index have a `where`, and what would go wrong without it?
- Why can bringing a project back fail, and what does the user see?
- Why is a left join needed for a new project?
- What stops Bob from putting a task into Alice's project?
