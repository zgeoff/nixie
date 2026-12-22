import type { z } from 'zod';
import type { JsonObject, JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { KernelContext, KernelParts } from '../kernel-parts.ts';
import type {
  ActionOrigin,
  AnyScope,
  Applied,
  DescriptionField,
  Destination,
  ReadTx,
  Scope,
  SendID,
  WriteTx,
} from '../types.ts';

// ---------------------------------------------------------------------------------------------
// The send contract a feature writes to, which the kernel's public types export. The kernel owns
// intent, attempts, outcome, unknown, the start sweep and the outbox.
export type RetryRule =
  | { readonly kind: 'never' }
  | { readonly kind: 'with-key'; readonly windowMs: number }
  | { readonly kind: 'repeatable' };

// When the action queued the send, and when its latest attempt began, or null when none did.
export interface SendTimes {
  readonly queuedAtMs: number;
  readonly startedAtMs: number | null;
}

export interface AttemptContext<S extends Scope = AnyScope> {
  // Who acted, and the subjects that led to it.
  readonly action: ActionOrigin;

  // The same for every attempt of this send, after a restart too. Give it to the service, which then
  // drops a repeat.
  readonly key: string;
  readonly attempt: number;
  readonly times: SendTimes;

  // What the user filled in when the attempt before asked with NeedsUserError, under each field's
  // edit path, or null when none asked. Check it as you would any input.
  readonly given: JsonObject | null;
  readonly signal: AbortSignal;

  // Reads the feature's own tables, such as a stored secret, each call in its own short read
  // transaction. Read before the request, never across it: a read after the attempt ends is refused.
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;

  // Keeps a note in the feature's own tables while the attempt is out, such as that it is about to
  // pay, so a probe after a crash can tell whether it got that far. Wait for it before you go on.
  readonly write: <T>(work: (tx: WriteTx<S>) => Promise<T>) => Promise<T>;

  // Records the ruling on a place the attempt found, such as where a redirect leads; no approval
  // covers it. Contact it only on an allow, and otherwise refuse and name it, so the caller can start
  // a new action there. Let a throw through: nobody could rule, and the outcome is then unknown.
  readonly checkDestination: (destination: Destination) => Promise<DestinationRuling>;
}

// A probe looks only where the attempt went, and changes nothing.
export type ProbeContext<S extends Scope = AnyScope> = Omit<
  AttemptContext<S>,
  'checkDestination' | 'given' | 'write'
>;

export interface DestinationRuling {
  readonly kind: 'allow' | 'ask' | 'deny';
  readonly reason: string;
}

export type Outcome<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent | null; readonly confirmedBy: string | null }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'unknown'; readonly attempts: number }
  | {
      readonly kind: 'abandoned';
      readonly by: 'owner' | 'forget' | 'ruling' | 'stop';

      // An attempt began that the service never plainly refused, so what it sent may have arrived.
      readonly mayHaveGone?: true;
    };

export type FinalOutcome<Sent> = Exclude<Outcome<Sent>, { kind: 'unknown' }>;

export type ProbeResult<Sent> =
  | { readonly kind: 'landed'; readonly sent: Sent | null }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unknown' };

export interface Send<S extends Scope, Intent, Sent, Output = unknown, Refusal = unknown> {
  // The kernel stores the parsed intent and parses it again before each attempt, so the schema
  // must not transform the intent.
  readonly intent: z.ZodType<Intent>;
  readonly attempt: (intent: Intent, context: AttemptContext<S>) => Promise<Sent>;
  readonly probe?: (intent: Intent, context: ProbeContext<S>) => Promise<ProbeResult<Sent>>;
  readonly retry: RetryRule;

  // How long after an attempt began the service may take to show what it did, so a probe that finds
  // nothing before then isn't believed. A minute when left out.
  readonly settlesWithinMs?: number;

  // How long a caller waits for the answer before it hears that the answer comes later. Left out, a
  // caller doesn't wait unless it asks to.
  readonly waitMs?: number;

  // Writes what came of the send, in the transaction that ends it. For a send that was done, what it
  // returns becomes the action's result, held to the operation's output and refusal schemas.
  readonly record: (
    tx: WriteTx<S>,
    intent: Intent,
    outcome: FinalOutcome<Sent>,
  ) => Promise<Applied<Output, Refusal> | void>;
}

// ---------------------------------------------------------------------------------------------
// The kernel's own send state.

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

    // the attempts that asked the user with NeedsUserError, which never count toward the retry
    // schedule, so a service that asks again and again can't fail the action
    asked_count: number;
    unknown_streak: number;
    key_first_attempt_at_ms: number | null;
    last_attempt_at_ms: number | null;
    asked_at_ms: number | null;
    next_attempt_at_ms: number | null;
    answered_at_ms: number | null;

    // who asked the latest question before an attempt: the rules, or the attempt itself with
    // NeedsUserError; only an answer to the rules counts as an approval
    held_by: 'ruling' | 'attempt' | null;

    // when the owner last chose to send it again after an unknown outcome
    owner_retry_at_ms: number | null;
    committed_event_id: string;
    outcome_event_id: string | null;

    // the event that holds what the user filled in when the latest attempt asked
    given_event_id: string | null;

    // the subjects the action said it uses, as JSON, so a hold on one keeps the send waiting
    uses: string | null;

    // the retry rule the operation had when the send was queued, as JSON, or null when none was kept
    retry: string | null;

    // 1 while a probe's answer that the last attempt never arrived still holds
    found_missing: number;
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
  | {
      readonly kind: 'held';
      readonly sentence: string;
      readonly fields: readonly DescriptionField[];
    }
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
    readonly uses?: readonly SubjectRef[];

    // the operation's rule at the time; a send with none must not repeat
    readonly retry?: RetryRule;
  };

  // the store was restored from a copy taken then, so the send may have gone since
  readonly 'kernel.send-restored': { readonly takenAtMs: number };
  readonly 'kernel.send-held': {
    readonly attempt: number;

    // whether an attempt had started, and asked the user before it changed anything
    readonly isRefusal: boolean;
  };
  readonly 'kernel.send-answered': {
    readonly choice: 'approve' | 'retry';

    // whether the sealed payload holds what the user filled in for the next attempt
    readonly hasGiven: boolean;
  };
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
    readonly mayHaveGone?: true;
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
  readonly retry: RetryRule;
}
