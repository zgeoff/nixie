import type { SubjectRef } from '@heynixie/kernel';
import type { RuledAction } from '../types.ts';

export interface TaskOperation {
  readonly operation: string;
  readonly effects: readonly string[];
}

interface ProbedTask {
  readonly task: SubjectRef;
  readonly runType: string;
  readonly actorID: string;
  readonly atMs: number;
}

// A run's action with no arguments and no places, so a rule that reads them shows as one that may
// still ask.
export function buildTaskProbe(task: ProbedTask, operation: TaskOperation): RuledAction {
  return {
    operation: operation.operation,
    actorID: task.actorID,
    effects: operation.effects,
    cause: [task.task, { type: task.runType, id: '' }],
    impact: {
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
    },
    input: {},
    contentArgs: 'all',
    atMs: task.atMs,
    zone: 'UTC',
  };
}
