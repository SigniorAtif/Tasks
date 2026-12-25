# Symbols in the add box

> **Background:** [[The task list]] · [[Projects]] · [[Tasks beside the week]]

The last slice of v1.0. You type `Fire the kiln @pottery ~2h` and press Enter. The task is called "Fire the kiln", it's in Pottery, and it should take two hours. Before you press Enter, small *chips* under the box show what was read. A chip is a label with a cross.

## Predict first

1. You type "Write to me@example.com" and have a project called Example. What should happen?
2. Your projects are Chem and Chem Lab. What does `@Chem Lab report` mean? And `@ch`?
3. `~5`: is that five minutes?
4. You remove the chip "Pottery". What should the task be called now?

## Files

- `apps/web/src/tasks/quick-add.ts`: reads the line.
- `apps/web/src/tasks/AddTask.tsx`: the box and the chips.
- `packages/core/src/schemas.ts`: a new task may bring an estimate.

## When in doubt, leave it

A reader like this can be wrong in two ways. It can miss something you meant, and you see that at once: no chip appears. Or it can take something you didn't mean, and then a piece of your title is gone. The second is much worse. So every rule leans the same way: what isn't clear stays in the title.

- The symbol has to start a word. That leaves `me@example.com` alone.
- A name that fits no project, or two, stays.
- An estimate needs its unit. In "Buy ~5 brushes" the `~` means "about". `~1h 30m` with a space is read whole: taking only the `~1h` would leave a stray "30m" in the title.

*From `apps/web/src/tasks/quick-add.ts`:*
```ts
const SYMBOL = /(?<!\S)[@~](?=\S)/g;
```

`\S` is any character that isn't a space. `(?<!\S)` looks one character back and says "there must not be a non-space there". That's true after a space, and also at the start of the line, where there's no character at all. `(?=\S)` looks ahead: something has to follow. Neither takes the character along, they only look.

## Which project

Names can have spaces, so the reader can't just take the next word. It first tries every project's whole name against the text after the `@`, and takes the longest that fits: `@Chem Lab report` is Chem Lab, though Chem fits too. Only if no whole name fits does it try the first word as the *start* of a name. `@pot` is Pottery as long as no other project starts like that. `@ch` could be both, so it stays in the title.

The whole name has to come first. Otherwise a project called Chem could never be picked: its name is also the start of Chem Lab.

## The box keeps what you typed

The chips and the title without them stand under the box. The box itself still holds your line, symbols and all. Taking the text out of the box while you type would make the cursor jump, and `@pot` would vanish before you got to `@pottery-class`.

So nothing is moved when you remove a chip. The app only remembers "leave `@pottery` alone" and reads the line again. What's shown is always worked out from the line and that short list, and can't get out of step with them.

## A task that goes somewhere else

On the Misc list, a task for Pottery doesn't show up after Enter. So a toast says "Added to Pottery". And if it can't be saved, it stays above the box where you typed it for as long as you're on that screen. After that it waits on the project's own screen, and the project's row says "1 not saved".

## Check yourself

- Why is taking too much worse than taking too little?
- What does `(?<!\S)` do at the start of a line?
- Why is the whole name tried before the start of a name?
- What does the app store when you remove a chip?
