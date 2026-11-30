import type { RaisedSandboxLimit } from '@heynixie/tasks/task';
import type { APIContext } from '../types';

// What a feature does after a raise of a task's limits committed and moved the limit of the task's
// sandbox. It runs off the call that raised, so it answers nothing.
export type TaskRaiseHook = (
  context: APIContext,
  taskID: string,
  sandboxLimit: RaisedSandboxLimit,
) => void;

let added: readonly TaskRaiseHook[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const taskRaiseHooks = {
  set: (hooks: readonly TaskRaiseHook[]): void => {
    added = hooks;
  },
  list: (): readonly TaskRaiseHook[] => added,
};
