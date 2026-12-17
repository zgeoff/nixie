import type { TaskIDs } from '../types.ts';

// The tasks whose thread the model loop may be running a turn for in this process. A forget of
// one of them leaves a marker, so cleanup can still erase what that turn writes after the forget.
export interface LiveTurns {
  // New for each process, so a marker from an earlier process names a turn no process still runs.
  readonly bootID: string;
  readonly add: (taskID: string) => void;
  readonly remove: (taskID: string) => void;
  readonly has: (taskID: string) => boolean;
}

export function buildLiveTurns(ids: TaskIDs): LiveTurns {
  const live = new Set<string>();

  return {
    bootID: ids.uuid(),
    add: (taskID) => {
      live.add(taskID);
    },
    remove: (taskID) => {
      live.delete(taskID);
    },
    has: (taskID) => live.has(taskID),
  };
}
