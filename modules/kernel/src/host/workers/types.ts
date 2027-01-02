import type { SubjectRef } from '../../core-tier/types.ts';
import type { FeatureNetwork, Log, Reach, ReadTx, Scope, WriteTx } from '../../types.ts';
import type { ActionResult } from '../types.ts';

export interface Worker<S extends Scope> {
  readonly name: string;

  // The longest the worker sleeps after its work succeeded.
  readonly everyMs: number;

  // How long the worker waits after its work failed, or left due work and appended nothing. Two
  // times double the wait with each failure in a row, and a success sets it back. everyMs by default.
  readonly backOffMs?: number | BackOff;

  // The places its rounds go to, read before each round. The rules judge each alone, by the name
  // <feature>.<worker>, and one they ask about is refused unless coveredBy stands in for the user.
  // Left out, its network reaches nothing.
  readonly reaches?: (tx: ReadTx<S>) => Promise<readonly Reach[]> | readonly Reach[];

  // Runs while all of nixie is held. Set it only on a worker that acts for nobody, such as one that
  // tidies nixie's own data or finishes what the user is doing on a page. Every other worker waits.
  // 'only-a-pause', for one that needs its network, goes on in a pause and waits after a restore.
  readonly runsWhileHeld?: true | 'only-a-pause';

  // Does the worker's work again once a transaction commits that appended one of these kinds, or
  // appended or erased an event of one of these subject types, except one its own work wrote. kinds
  // names only the worker's own feature's kinds. A failed round still waits its back-off.
  readonly wakesOn?: {
    kinds?: readonly string[];
    subjectTypes?: readonly string[];

    // Wake on Forget for these subject types. Expiry and drops never count.
    forgets?: readonly string[];
  };

  // Wakes the other workers once, when a round ends, for all the transactions it wrote. Set it on
  // a worker whose short rounds deliver a batch, so its reader sees the whole batch at once.
  readonly batchesWakes?: boolean;

  // Work that returns its next due time runs again then, or after everyMs when that comes first. An
  // error with retryAfterMs, such as SendRefusedError has, waits at least that long.
  readonly work: (context: WorkerContext<S>) => Promise<NextWake | void>;
}

export interface BackOff {
  readonly first: number;
  readonly longest: number;
}

export interface NextWake {
  // The clock time of the worker's next timed work, or null when it has none. Read it after the
  // round's last write, because the round's own commits don't wake the worker.
  readonly nextAtMs: number | null;

  // Each thing that failed in this round, for a worker that keeps a wait of its own for each. The round
  // counts as failed with the first, and a commit still wakes the worker, as after a success.
  readonly failures?: readonly unknown[];

  // Whether something that failed in an earlier round still waits. With no failure of its own, the
  // round then leaves the worker's failure as it was.
  readonly isStillFailing?: boolean;
}

export interface WorkerActOptions {
  // What led to the action, such as the mail it is about. A stop of any of them refuses it.
  readonly cause?: readonly SubjectRef[];

  // The same key with the same operation acts at most once, over every round and restart.
  readonly once?: string;
}

export interface WorkerContext<S extends Scope> {
  // Acts as the feature itself, through the rules, with one of its own operations, for work that no
  // thread asked for. Another feature's operation is unreachable.
  readonly act: (
    operation: `${S['name']}.${string}`,
    input: unknown,
    options?: WorkerActOptions,
  ) => Promise<ActionResult>;

  // For looking at the unscoped places in reaches. A change outside is an action. Each network
  // ends with the round, and gives up on a request that gets no byte for 60 seconds.
  readonly network: FeatureNetwork;

  // A scoped place has its own network, even if another scope names the same site.
  // Null when the worker did not declare that exact reach at the start of the round.
  readonly networkFor: (reach: Reach) => FeatureNetwork | null;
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
