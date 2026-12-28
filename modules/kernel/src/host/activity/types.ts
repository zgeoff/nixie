import type { SubjectRef } from '../../core-tier/types.ts';
import type { ActionID, Outcome, SendID, WiredReadPort } from '../../types.ts';
import type { ActionCheck, Ruling } from '../policy/types.ts';
import type { ActionResult } from '../types.ts';

// What nixie did, as its activity reads list it.

// Oldest first after afterSeq, or, with newestFirst, newest first before beforeSeq (from the newest
// when beforeSeq is left out).
export interface ActivityRequest {
  readonly afterSeq?: number;
  readonly newestFirst?: true;
  readonly beforeSeq?: number;
  readonly limit?: number;

  // Only the actions asked from fromMs on, and before toMs.
  readonly fromMs?: number;
  readonly toMs?: number;

  // Only the actions that haven't ended: those that wait on you, run, or have a send still to end.
  readonly state?: 'open';

  // Only this one action, however old, a routine one included. It takes no other field.
  readonly actionID?: ActionID;

  // Only the actions done for this subject, as their cause, or that read it or drew on it.
  readonly about?: SubjectRef;

  // Only the actions whose result or summary holds every word, in any case, a part word included.
  readonly query?: string;
}

// nextAfterSeq is the newest seq on the page, to follow new records from; nextBeforeSeq is the
// oldest, to page back from. Each keeps the caller's cursor on an empty page. hasMore says whether
// a record already waits past this page in its order.
export interface ActivityPage {
  readonly records: readonly ActionRecord[];
  readonly nextAfterSeq: number;
  readonly nextBeforeSeq: number | null;
  readonly hasMore: boolean;

  // True when a query, or a read that canReadAction narrows, read its most actions before it filled
  // the page; the cursor then points at the last action it read.
  readonly isStoppedEarly: boolean;
}

export interface ActionRecord {
  readonly id: ActionID;
  readonly shortID: string;
  readonly operation: string;

  // What the action does, in the words its feature described it with as it ran. Null when none were
  // kept, or when a forget erased them.
  readonly summary: {
    readonly sentence: string;
    readonly fields: readonly { readonly label: string; readonly value: string }[];
  } | null;
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly atMs: number;
  readonly rulings: readonly {
    readonly check: ActionCheck['kind'];
    readonly phase: 'before-prepare' | 'commit';
    readonly ruling: Ruling;
    readonly atMs: number;
  }[];
  readonly reads: readonly SubjectRef[];
  readonly sources: readonly SubjectRef[];

  // preparing for an action under way that nothing has settled.
  readonly result: ActionResult['kind'] | 'preparing';

  // The question the user rejected earlier in the same work, when nixie asked nothing this time.
  readonly earlierShortID?: string;
  readonly sends: readonly {
    readonly sendID: SendID;
    readonly outcome: Outcome<unknown>['kind'] | 'pending';

    // Where a pending send stands: queued and waiting-answer have not begun, so a stop cancels them,
    // while attempting and working run to their end.
    readonly state?: 'queued' | 'waiting-answer' | 'attempting' | 'working';

    // For a send that was abandoned or failed: an attempt may have reached the service.
    readonly mayHaveGone?: true;

    // The time to send it had passed.
    readonly tooLate?: true;
  }[];
}

// Whether the caller may see an action: what it was given, what its card says, what it returned and
// what it refers to. reads and sources are the subjects it read and drew on.
export type CanReadAction = WiredReadPort<
  [
    caller: { readonly actorID: string; readonly cause: readonly SubjectRef[] },
    action: {
      readonly actionID: ActionID;
      readonly actorID: string;
      readonly cause: readonly SubjectRef[];
      readonly reads: readonly SubjectRef[];
      readonly sources: readonly SubjectRef[];
    },
  ],
  boolean
>;
