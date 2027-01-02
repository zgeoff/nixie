import type { SubjectRef } from '../../core-tier/types.ts';
import type { ActionID, WiredPort, WithdrawnBy, WorkScope } from '../../types.ts';
import type { ActionResult } from '../types.ts';

// The outbox: late outcomes, expired and withdrawn questions, in the kernel's transaction.
export interface LateNotice {
  readonly work?: WorkScope;
  readonly actionID: ActionID;

  // The operation the action ran, so a receiver can name the call.
  readonly operation: string;

  // The key the caller acted under, or null when it gave none, so a receiver can tell which of its
  // own calls this answers.
  readonly once: string | null;
  readonly cause: readonly SubjectRef[];
  readonly result: ActionResult;

  // The question about the action that closed last, and when the user approved the action. Left out
  // when none has closed, and approvedAtMs when the user approved nothing.
  readonly question?: {
    readonly shortID: string;

    // What withdrew the question that held the action back, so the action never ran. A forget can erase
    // the result that says so.
    readonly withdrawnBy?: WithdrawnBy;
    readonly approvedAtMs?: number;
  };

  // The user put the action's question off. isBack says the time came, and it waits for an answer
  // again.
  readonly later?: {
    readonly shortID: string;
    readonly untilMs: number;
    readonly isBack: boolean;
    readonly note?: string;
  };
}

export type OutboxReceipt =
  | { readonly kind: 'delivered' }
  | { readonly kind: 'wait'; readonly reason: string };

export type Outbox = WiredPort<[notice: LateNotice], OutboxReceipt>;
