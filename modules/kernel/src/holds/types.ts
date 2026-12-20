import type { SubjectRef } from '../core-tier/types.ts';

// Why a hold stands: the store started from a copy, the user paused nixie, or a feature held one of
// its own subjects, with its reason as <feature>.<reason>.
export type HoldReason =
  | { readonly kind: 'restored' }
  | { readonly kind: 'paused' }
  | { readonly kind: 'feature'; readonly reason: string };

export interface StoreHold {
  readonly subject: SubjectRef;
  readonly reason: HoldReason;
  readonly sinceMs: number;
}

export interface HoldsTables {
  readonly kernel_holds: {
    subject_type: string;
    subject_id: string;
    reason: string;
    since_ms: number;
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
