import type { RefusedPlace } from '../../reach/types.ts';
import type { ActionID, Hold, WiredRead } from '../../types.ts';

// One part of a running nixie that a health check asks about. A package gives it, and imports no
// feature to do so.
export interface HealthCheck {
  readonly part: string;
  readonly weight: 'required' | 'dependency' | 'advice';

  // 30 seconds when left out.
  readonly everyMs?: number;

  // The full names of the workers whose failure this part reports itself.
  readonly explains?: readonly string[];
  readonly check: (signal: AbortSignal, read: ReadWired) => Promise<PartReport>;
}

// Runs one of the feature's own read ports in a read of the store.
export type ReadWired = <T>(port: (wired: WiredRead) => Promise<T>) => Promise<T>;

export type PartReport =
  | { readonly isReady: true; readonly note?: string }
  | { readonly isReady: false; readonly issues: readonly [PartIssue, ...PartIssue[]] };

export interface PartIssue {
  // Names the broken thing within the part, such as an account's ID.
  readonly key: string;

  // A sentence of the check's own for a lock screen. It quotes no error, page or person.
  readonly text: string;

  // true when no later try can fix it, such as an ended sign-in.
  readonly needsUser: boolean;

  // The thread it is about, which the issue then opens.
  readonly threadID?: string;
}

// The status of the whole of nixie. unready means that a required part fails, and degraded that a
// part fails which nixie can run without.
export interface HealthPort {
  // From memory, so an answer never waits for a part.
  readonly readStatus: () => 'ready' | 'degraded' | 'unready';
}

// What stands in the way of work: what is held, the background work that keeps failing, and what a
// feature brought that nixie left out.
export interface Status {
  readonly holds: readonly Hold[];
  readonly failing: readonly FailingWorker[];
  readonly leftOut: readonly LeftOut[];

  // The places that the rules keep background work from, such as a poll of a mailbox.
  readonly refusedPlaces: readonly RefusedPlace[];
}

// Background work that failed since its last success in this run of the host: how many times in a
// row, since when, and the latest reason. Work that succeeds goes off the list.
export interface FailingWorker {
  // The worker's name, or the name of a projection.
  readonly worker: string;
  readonly times: number;
  readonly sinceMs: number;
  readonly reason: string;

  // The send that waits because the rules could not be checked, when it is one send that fails.
  readonly send?: { readonly actionID: ActionID; readonly operation: string };

  // Set for an index in memory that stopped, which nothing tries again before a restart.
  readonly untilRestart?: true;

  // Set for a projection that skipped an event, so what it shows lacks that event until a start
  // rebuilds it whole.
  readonly needsRebuild?: true;

  // Set for work that nothing tries again, such as telling the rules of an answer.
  readonly notRetried?: true;
}

export interface LeftOut {
  // The brought feature's name, or the brought operation's.
  readonly name: string;
  readonly reason: string;
}
