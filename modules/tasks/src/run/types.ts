import type { Kysely } from 'kysely';
import type { TaskReport, TasksContext } from '../types';
import type { taskRunEndedCodec } from './task-run-ended-codec';
import type { taskRunOpenedCodec } from './task-run-opened-codec';

export type TaskRunOpened = ReturnType<typeof taskRunOpenedCodec.decode>;

export type TaskRunEnded = ReturnType<typeof taskRunEndedCodec.decode>;

export type RunLimits = TaskRunOpened['limits'];

export type RunMeterName = 'turns' | 'dollars';

// Whether the job's yes to its rule changes covers another authority than the version a run
// pinned. The definitions module builds it, and without it a restart and a raise never ask.
export type ProbeAuthorityMoved = (
  db: Kysely<unknown>,
  definitionID: string,
  definitionHash: string,
) => Promise<boolean>;

// One row of the task_runs projection, folded from the 3 task run records and no other.
export interface TaskRun {
  readonly runID: string;
  readonly taskID: string;
  readonly openedSequence: number;
  readonly startedAt: Date;
  readonly opened: TaskRunOpened;

  // set by task.run_report_requested
  readonly reportID: string | null;
  readonly ended: {
    readonly record: TaskRunEnded;
    readonly sequence: number;
    readonly endedAt: Date;
  } | null;
}

export type RunState =
  | { readonly kind: 'none' }
  | { readonly kind: 'pending' }
  | { readonly kind: 'open'; readonly run: TaskRun; readonly phase: RunPhase };

// waiting_reply when the task has an open wait, idle when it waits with none (its last turn was
// quiet), and active otherwise
export type RunPhase = 'active' | 'waiting_reply' | 'idle';

export interface RunMeter {
  readonly name: RunMeterName;
  readonly read: (context: Pick<TasksContext, 'log' | 'runners'>, run: TaskRun) => Promise<number>;

  // the limit as a person reads it, such as "$10.00" or "40 turns"
  readonly render: (limit: number) => string;
}

// The gateway's count of one sandbox in whole micros. 'gone' is a sandbox that the gateway no longer
// holds, and 'unreachable' an answer that did not come.
export type SandboxMicrosRead =
  | { readonly kind: 'ok'; readonly micros: number }
  | { readonly kind: 'gone' }
  | { readonly kind: 'unreachable' };

// The server builds it once and passes it to the claim, the start and the end of a task run.
export interface RunSettings {
  // where a new task run's dollars come from, which its start record keeps
  readonly meter: 'gateway' | 'records';

  readonly reportDefaults: { readonly start: TaskReport; readonly definition: TaskReport };
  readonly meters: readonly [RunMeter, RunMeter];

  // the read that a task run's end makes of each sandbox it used, before the task run ends
  readonly readSandboxMicros: (sandbox: string) => Promise<SandboxMicrosRead>;

  // the count of task messages in one exchange past which a message no longer wakes its receiver
  readonly hopLimit: number;
}

export type RunDelivery = TaskRunEnded['delivery'];
