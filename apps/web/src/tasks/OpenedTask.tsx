import type { Task } from '@tasks/core';
import { useToast } from '../components/toast-context.ts';
import { describeError } from '../lib/api.ts';
import { TaskSheet } from './TaskSheet.tsx';
import { type TaskChange, useRestoreTask, useUpdateTask } from './task-changes.ts';
import { restoreProblem } from './trash.ts';

/** Saves a change to a task, and offers Undo. What goes wrong is said in the toast. */
export function useTaskActions() {
  const toast = useToast();
  const updateTask = useUpdateTask();
  const save = (change: TaskChange) =>
    // `mutateAsync`: the row may be gone from the screen by the time the answer comes, and
    // `mutate`'s own callbacks go with it.
    updateTask
      .mutateAsync(change)
      .catch((error: unknown) =>
        toast({ text: `Couldn't save “${change.task.title}”. ${describeError(error).message}` }),
      );
  const offerUndo = (text: string, undo: () => Promise<unknown>) =>
    toast({ text, action: { label: 'Undo', onClick: () => void undo() } });
  return { toast, save, offerUndo };
}

/**
 * The sheet of the task that was opened, with Undo after Drop and Delete. Draw it where it
 * stays when the list changes: a sheet that goes away takes along what was typed in it.
 */
export function OpenedTask({
  task,
  offline,
  onClose,
}: {
  task: Task;
  offline: boolean;
  onClose: () => void;
}) {
  const { toast, save, offerUndo } = useTaskActions();
  const restoreTask = useRestoreTask();
  const undoDelete = () =>
    restoreTask
      .mutateAsync(task.id)
      .catch((error: unknown) => toast({ text: restoreProblem(task.title, error) }));

  return (
    <TaskSheet
      key={task.id}
      task={task}
      offline={offline}
      onClose={onClose}
      onDropped={(saved) =>
        offerUndo(`Dropped: ${saved.title}`, () =>
          save({ task: saved, changes: { status: 'open' } }),
        )
      }
      onDeleted={() => offerUndo(`Deleted: ${task.title}`, undoDelete)}
    />
  );
}
