# Tasks beside the week

> **Background:** [[The task list]] · [[Calendar grid]] · [[Order by hand]]

The sixth slice of v1.0. On a laptop the open tasks stand to the right of the week: Misc, then each project that has something to do. A free hour and what could fill it are on one screen. The `]` key hides them, and they stay hidden after a reload.

## Predict first

1. You tick a task in the panel, then go to the Tasks screen. What makes the tick show there too?
2. `]` hides the panel. In which situations must pressing `]` *not* do that?
3. On a phone there's no panel. Is it enough to hide it with CSS?
4. Where would you keep "hidden", on the server or on the laptop?

## Files

- `apps/web/src/tasks/TaskPanel.tsx`: the panel.
- `apps/web/src/tasks/panel.ts`: which lists it shows, and whether it's hidden.
- `apps/web/src/lib/shortcuts.ts`: keys that do something by themselves.
- `apps/web/src/routes/index.tsx`: puts the panel, its button and its key on the calendar screen.

## The same list in two places

The panel uses the same `TaskList` as the Tasks screen, so ticking, Undo and the sheet work without new code. It also reads the same cached answer, under the key `['tasks']`. A tick changes that one copy, and whatever is showing it draws itself again. If the panel kept its own list, the two would drift apart.

## A key that knows when to stay quiet

A shortcut listens to the whole page, so it hears every key you press. It has to ignore most of them:

*From `apps/web/src/lib/shortcuts.ts`:*
```ts
  if (press.key !== key || press.repeat || press.defaultPrevented || typing || covered)
    return false;
```

- `typing`: you're in a text box and want a `]` in your note. A tick box is an `<input>` too, but you can't type in it. So the code looks at the kind of input, or `]` would be dead right after every tick.
- `covered`: a sheet is open. Something moving behind it would only confuse.
- `repeat`: you're holding the key down, and the panel would flicker.

Ctrl, Alt and Cmd are ignored as well, since those belong to the browser. There's one exception. On a German keyboard `]` *is* AltGr and 9, and the browser reports that as Ctrl and Alt held down. It also reports `AltGraph`, which tells the two apart.

## The sheet lives outside the panel

In React, a component that's no longer drawn is gone, along with everything typed in it. Now open the only task of Pottery in the panel, and move it to Misc. The list changes at once, Pottery has nothing left to show, and its list goes away. If the sheet were part of that list, it would go too, halfway through saving. If the save then failed, nobody would tell you, and your notes would be lost. A narrower window does the same to the whole panel.

So the calendar screen holds the opened task and draws its sheet, and the panel only says which task was tapped. A useful rule: keep what the user is typing in a component that lives at least as long as the typing.

## Not there, instead of hidden

With CSS the panel could be there and invisible on a phone. It would still fetch, count the minutes and be read out by some screen readers. So the code asks for the width and doesn't make the panel at all below 1024 px.

The calendar screen does load the tasks once in the background, on every size. That's for the Tasks tab, which then opens at once and also without a signal.

## Remembered on this device

Whether the panel shows is about this screen and not about you: hidden on a small laptop, shown on a big monitor. So it's kept in the browser's `localStorage`, a small store of texts that survives a reload. Some browsers switch it off and then throw an error at every use. The code catches that, and the choice lasts until the reload.

## Check yourself

- Why does a tick in the panel show on the Tasks screen?
- Name three situations in which `]` does nothing.
- Why isn't the panel hidden with CSS on a phone?
- What would happen to a half-written note if the sheet were part of the project's list?
