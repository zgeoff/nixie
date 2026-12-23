import type { SubjectRef } from '../core-tier/types.ts';

// Why a hold stands: the store started from a copy, the user paused nixie, or a feature held one of
// its own subjects, with its reason as <feature>.<reason>.
// A restored one names the copy, and when it was taken.
export type HoldReason =
  | { readonly kind: 'restored'; readonly copyID: string; readonly takenAtMs: number }
  | { readonly kind: 'paused' }
  | { readonly kind: 'feature'; readonly reason: string };

export interface StoreHold {
  readonly subject: SubjectRef;
  readonly reason: HoldReason;
  readonly sinceMs: number;
}

// A hold that was lifted, with the time it began and the time it ended.
export interface PastHold {
  readonly subject: SubjectRef;

  // all for a hold on all of nixie, cause for one on a subject of the cause.
  readonly scope: 'all' | 'cause';
  readonly sinceMs: number;
  readonly untilMs: number;
}

export interface HoldsTables {
  // The copy the store was restored from, until the user resumes nixie. It holds at most one row.
  readonly kernel_restored_from: { copy_id: string; taken_at_ms: number };
  readonly kernel_holds: {
    subject_type: string;
    subject_id: string;
    reason: string;
    since_ms: number;
  };

  // Each hold that was lifted, under the event that lifted it.
  readonly kernel_past_holds: {
    event_id: string;
    subject_type: string;
    subject_id: string;
    since_ms: number;
    until_ms: number;
  };

  // What goes on while everything else is held. The last release of everything clears it.
  readonly kernel_let_through: { subject_type: string; subject_id: string };

  // Approvals given while their work was held, for when it goes on.
  readonly kernel_held_answers: {
    question_id: string;
    event_id: string;
    at_ms: number;
  };
}

export type HeldAnswerRow = HoldsTables['kernel_held_answers'];
