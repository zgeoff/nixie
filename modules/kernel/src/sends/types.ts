import type { HeldAsk } from '../authoring/send-held-error.ts';
import type { JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { KernelContext, KernelParts } from '../kernel-parts.ts';
import type { Outcome, SendID } from '../types.ts';

// queued: due now or at its next attempt time. waiting-answer: an attempt question is open.
// unknown: a probe is due, or, with no due time, the owner settles it.
export type SendState =
  | 'queued'
  | 'waiting-answer'
  | 'attempting'
  | 'unknown'
  | 'done'
  | 'failed'
  | 'abandoned';

export interface SendsTables {
  readonly kernel_sends: {
    send_id: string;
    action_id: string;
    operation: string;
    state: SendState;
    queued_at_ms: number;
    attempts: number;
    refused_count: number;
    unknown_streak: number;
    key_first_attempt_at_ms: number | null;
    last_attempt_at_ms: number | null;
    asked_at_ms: number | null;
    next_attempt_at_ms: number | null;
    answered_at_ms: number | null;

    // when the owner last chose to send it again after an unknown outcome
    owner_retry_at_ms: number | null;
    committed_event_id: string;
    outcome_event_id: string | null;

    // the event that holds what the user gave when an attempt asked for it
    given_event_id: string | null;

    // JSON: the subjects the action said it uses.
    uses: string | null;
  };
}

export type SendRow = SendsTables['kernel_sends'];

export type AttemptResult<Sent> =
  | { readonly kind: 'sent'; readonly sent: Sent }
  | {
      readonly kind: 'refused';
      readonly reason: string;
      readonly canClear: boolean;
      readonly retryAfterMs: number | null;
    }
  | { readonly kind: 'held'; readonly reason: string; readonly ask: HeldAsk | null }
  | { readonly kind: 'unknown'; readonly reason: string };

export type UnknownReason =
  | 'unknown-streak'
  | 'no-retry'
  | 'key-expired'
  | 'probe-unknown'
  | 'retries-exhausted'
  | 'intent-missing'
  | 'attempt-closed';

export type AbandonedBy = 'owner' | 'forget' | 'ruling' | 'stop';

export interface SendClears {
  readonly 'kernel.send-queued': {
    readonly actionID: string;
    readonly operation: string;
    readonly askedAtMs: number | null;
    readonly approvedAtMs: number | null;
    readonly uses?: SubjectRef[];
  };
  readonly 'kernel.send-restored': { readonly takenAtMs: number };
  readonly 'kernel.send-held': {
    readonly attempt: number;

    // whether an attempt had started, and stopped before it contacted anyone
    readonly isRefusal: boolean;
  };
  readonly 'kernel.send-answered': { readonly choice: 'approve' | 'retry' };
  readonly 'kernel.send-attempt-started': { readonly attempt: number; readonly key: string };
  readonly 'kernel.send-retry-scheduled': {
    readonly nextAtMs: number;
    readonly isRefusal: boolean;
  };
  readonly 'kernel.send-unknown': {
    readonly attempts: number;
    readonly streak: number;
    readonly probeAtMs: number | null;
    readonly reason: UnknownReason | null;
  };
  readonly 'kernel.send-probed': { readonly found: 'landed' | 'missing' | 'unknown' };
  readonly 'kernel.send-outcome': {
    readonly kind: 'done' | 'failed' | 'abandoned';
    readonly by: AbandonedBy | null;
    readonly confirmedBy: string | null;
  };
}

export type SendEventKind = keyof SendClears;

export type OutcomeListener = (outcome: Outcome<unknown>) => void;

export interface OutcomeWaiters {
  readonly add: (sendID: string, listener: OutcomeListener) => () => void;
  readonly resolve: (sendID: string, outcome: Outcome<unknown>) => void;
  readonly has: (sendID: string) => boolean;
}

export interface SendsDeps {
  readonly context: KernelContext;
  readonly parts: KernelParts;
  readonly waiters: OutcomeWaiters;

  // Has the worker do its work soon. Call it after commit.
  readonly wake: () => void;
}

export type IntentRead =
  | { readonly kind: 'present'; readonly value: unknown }
  | { readonly kind: 'erased' }
  | { readonly kind: 'unreadable' };

export interface QueuedSend {
  readonly sendID: SendID;
  readonly operation: string;
  readonly intent: JsonValue;
}
