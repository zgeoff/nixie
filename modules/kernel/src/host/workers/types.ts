import type { Log, ReadTx, Scope, WriteTx } from '../../types.ts';
import type { ActionResult } from '../types.ts';

export interface Worker<S extends Scope> {
  readonly name: string;

  // The longest the worker sleeps after its work succeeded.
  readonly everyMs: number;

  // How long the worker waits after its work failed, or left due work and appended nothing.
  // everyMs by default.
  readonly backOffMs?: number;

  // Runs while all of nixie is held. Set it only on a worker that acts for nobody, such as one that
  // tidies nixie's own data or finishes what the user is doing on a page. Every other worker waits.
  readonly runsWhileHeld?: true;

  // Does the worker's work again once a transaction commits that appended one of these kinds, or
  // appended or erased an event of one of these subject types, except one its own work wrote. kinds
  // names only the worker's own feature's kinds. A failed round still waits its back-off.
  readonly wakesOn?: {
    kinds?: readonly string[];
    subjectTypes?: readonly string[];

    // Any forget, of any feature's subject, and never an expiry or a drop.
    forgets?: true;
  };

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
  // Acts as the feature itself, through the rules, with one of its own operations, for work that no
  // thread asked for. Another feature's operation is unreachable.
  readonly act: (operation: `${S['name']}.${string}`, input: unknown) => Promise<ActionResult>;
  readonly write: <T>(work: (tx: WriteTx<S>) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;

  // Aborts when nixie begins to stop. The round goes on and may commit, so a round that takes one
  // piece of work after another takes no more from then.
  readonly closing: AbortSignal;

  // Aborts once the time to finish in is over. It never aborts before closing does.
  readonly signal: AbortSignal;
  readonly atMs: number;

  // Writes a line for the person who runs nixie, and never throws. No field holds words from the
  // user, a model, a tool, a page or another machine.
  readonly log: Log;
}
