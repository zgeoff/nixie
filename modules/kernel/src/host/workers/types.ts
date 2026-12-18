import type { ActionResult, ReadTx, Scope, WriteTx } from '../../types.ts';

export interface Worker<S extends Scope> {
  readonly name: string;

  // The longest the worker sleeps after its work succeeded.
  readonly everyMs: number;

  // How long the worker waits after its work failed, or left due work and appended nothing.
  // everyMs by default.
  readonly backOffMs?: number;

  // Runs while all of nixie is held. Set it on work that stays inside nixie, such as search's, or
  // that reads the holds itself. Every other worker waits, so nothing new acts after a restore.
  readonly runsWhileHeld?: true;

  // Does the worker's work again once any transaction that appended an event commits, except one
  // its own work wrote. A commit during a round makes it do one more round straight after. A failed
  // round still waits its back-off.
  readonly wakesOnCommit?: boolean;

  // Wakes the other workers once, when a round ends, for all the transactions it wrote. Set it on
  // a worker whose short rounds deliver a batch, so its reader sees the whole batch at once.
  readonly batchesWakes?: boolean;

  // Work that returns its next due time runs again then, or after everyMs when that comes first.
  readonly work: (context: WorkerContext<S>) => Promise<NextWake | void>;
}

export interface NextWake {
  // The clock time of the worker's next timed work, or null when it has none. Read it after the
  // round's last write, because the round's own commits don't wake the worker.
  readonly nextAtMs: number | null;
}

export interface WorkerContext<S extends Scope> {
  // Acts as the feature itself, through the rules, with one of its own operations, for outside work
  // that no thread asked for. Another feature's operation is unreachable.
  readonly act: (operation: `${S['name']}.${string}`, input: unknown) => Promise<ActionResult>;
  readonly write: <T>(work: (tx: WriteTx<S>) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;
  readonly signal: AbortSignal;
  readonly atMs: number;
}
