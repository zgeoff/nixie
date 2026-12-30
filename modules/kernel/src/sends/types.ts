import type { z } from 'zod';
import type { JsonObject, JsonValue, SubjectRef } from '../core-tier/types.ts';
import type { StoreCopy } from '../holds/write-restored.ts';
import type { KernelContext, KernelParts, KernelReadTx, KernelWriteTx } from '../kernel-parts.ts';
import type { FeatureNetwork } from '../network/types.ts';
import type {
  ActionID,
  ActionOrigin,
  Actor,
  AnyOperation,
  AnyScope,
  Applied,
  AskChoice,
  CheckTx,
  DescriptionField,
  Destination,
  Hold,
  Impact,
  Log,
  ReadTx,
  Scope,
  SendID,
  UnknownSendChoice,
  WithdrawnBy,
  WriteTx,
} from '../types.ts';

// ---------------------------------------------------------------------------------------------
// The send contract a feature writes to, which the kernel's public types export. The kernel owns
// intent, attempts, outcome, unknown, the start sweep and the outbox.
export type RetryRule =
  | { readonly kind: 'never' }
  | { readonly kind: 'with-key'; readonly windowMs: number }
  | { readonly kind: 'repeatable' };

// When the action queued the send, when the user last pressed approve, or null when nobody was asked,
// and when its latest attempt began, or null when none did.
export interface SendTimes {
  readonly queuedAtMs: number;
  readonly approvedAtMs: number | null;
  readonly startedAtMs: number | null;
}

// The sends that go out a few at a time together. A string names a lane of the feature's own, and a
// subject one that every feature using it shares.
export interface Lane {
  readonly name: string | SubjectRef;
  readonly atOnce: number;
}

export interface AttemptContext<S extends Scope = AnyScope> {
  // Who acted, and the subjects that led to it.
  readonly action: ActionOrigin;

  // The same after a restart, and for each attempt until the service plainly refuses one while no
  // earlier attempt may have gone. Give it to the service, which then drops a repeat.
  readonly key: string;
  readonly attempt: number;
  readonly times: SendTimes;

  // What the user filled in when the attempt before asked with NeedsUserError, under each field's
  // edit path, or null when none asked. Check it as you would any input.
  readonly given: JsonObject | null;
  readonly signal: AbortSignal;

  // Writes a line for the person who runs nixie, as a worker's log does.
  readonly log: Log;

  // Whom the rules let this attempt reach. Compare it with whom the service is about to reach, and
  // refuse when they differ, because the network sees only the service's own site.
  readonly destinations: readonly Destination[];

  // Reaches the contacts the rules allowed this attempt, and each place that checkDestination allows.
  // It follows no redirect, and refuses once the attempt has ended.
  readonly network: FeatureNetwork;

  // Reads the feature's own tables, such as a stored secret, each call in its own short read
  // transaction. Read before the request, never across it: a read after the attempt ends, or after
  // its signal aborts at its time limit, is refused.
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;

  // Keeps a note in the feature's own tables while the attempt is out, such as that it is about to
  // pay, so a probe after a crash can tell whether it got that far. Wait for it before you go on.
  readonly write: <T>(work: (tx: WriteTx<S>) => Promise<T>) => Promise<T>;

  // Records the ruling on a place the attempt found, such as the URL a redirect leads to; no approval
  // covers it. An allow lets the network reach it. Otherwise refuse and name it, so the caller can
  // start a new action there. Let a throw through: nobody could rule, and the outcome is then unknown.
  readonly checkDestination: (found: string | Destination) => Promise<DestinationRuling>;
}

// A probe looks only where the attempt was allowed to go, and changes nothing.
export interface ProbeContext<S extends Scope = AnyScope> extends Omit<
  AttemptContext<S>,
  'checkDestination' | 'destinations' | 'given' | 'write'
> {
  // The store came back from a copy, so nixie's own notes and the key may both be too old. A probe
  // that has only those to go by answers unknown.
  readonly isRestored: boolean;
}

export interface DestinationRuling {
  readonly kind: 'allow' | 'ask' | 'deny';
  readonly reason: string;
}

export type Outcome<Sent> =
  | { readonly kind: 'done'; readonly sent: Sent | null; readonly confirmedBy: string | null }
  | {
      readonly kind: 'failed';
      readonly reason: string;

      // The time to start it had passed.
      readonly tooLate?: true;

      // An attempt began that was neither refused nor proven missing, so it may have arrived.
      readonly mayHaveGone?: true;
    }
  | { readonly kind: 'unknown'; readonly attempts: number }
  | {
      readonly kind: 'abandoned';
      readonly by: 'owner' | 'forget' | 'ruling' | 'stop';

      readonly mayHaveGone?: true;
    };

export type FinalOutcome<Sent> = Exclude<Outcome<Sent>, { kind: 'unknown' }>;

export type ProbeResult<Sent> =
  | { readonly kind: 'landed'; readonly sent: Sent | null }

  // Proof that no attempt so far arrived.
  | { readonly kind: 'missing' }

  // The service has the work, and answers later.
  | { readonly kind: 'working'; readonly lookAtMs: number }
  | { readonly kind: 'unknown' };

export type WhenUnknown = 'ask' | 'fail';

export interface Send<S extends Scope, Intent, Sent, Output = unknown, Refusal = unknown> {
  // The kernel stores the parsed intent and parses it again before each attempt, so the schema
  // must not transform the intent.
  readonly intent: z.ZodType<Intent>;
  readonly attempt: (intent: Intent, context: AttemptContext<S>) => Promise<Sent>;
  readonly probe?: (intent: Intent, context: ProbeContext<S>) => Promise<ProbeResult<Sent>>;
  readonly retry: RetryRule;

  // How long an attempt or a probe may go before its signal aborts, counted again from each request,
  // the first byte of its reply and each byte after that. A minute when left out.
  readonly timeLimitMs?: number;

  // How long after an attempt ended the service may take to show what it did, which the probe waits
  // out. A minute when left out.
  readonly settlesWithinMs?: number;

  // What becomes of a send when nothing can tell whether it went: ask the user, or fail it and say
  // that it may have gone. Left out, the distribution's plan decides.
  readonly whenUnknown?: WhenUnknown;

  // The lane it goes out in. Left out, one for the feature's sends to the same first contact, 4 at
  // once, so a silent service holds up no other.
  readonly lane?: (intent: Intent) => Lane;

  // How many attempts it gets in all, after a refusal or an unknown outcome. Five when left out.
  readonly tries?: (intent: Intent) => number;

  // The time after which no attempt starts, or null for none.
  readonly startBeforeMs?: (intent: Intent, times: SendTimes) => number | null;

  // The service's own ID of what went, which settles one send only. A send whose attempt never returns
  // has nothing to name.
  readonly foundID?: (sent: [Sent] extends [never] ? unknown : Sent) => string;

  // Goes out during a pause of all of nixie, such as what tells the user something on their own
  // devices.
  readonly runsWhileHeld?: true;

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

type SendImpact = Impact & Required<Pick<Impact, 'uses' | 'price'>>;

// An operation that sends says what each call uses and what it costs, so no limit or rule on either
// misses one by accident. [] and 0 say that it uses nothing and is free.
// Only an attempt check supplies the validated intent, so policy sees the committed recipients.
export type SendFor<S extends Scope, Input, Output, Refusal, Intent, Sent> =
  | {
      readonly send?: undefined;
      readonly impact: (input: Input, tx: CheckTx<S>, intent?: Intent) => Impact | Promise<Impact>;
    }
  | {
      readonly send: Send<S, Intent, Sent, Output, Refusal>;
      readonly impact: (
        input: Input,
        tx: CheckTx<S>,
        intent?: Intent,
      ) => SendImpact | Promise<SendImpact>;
    };

// ---------------------------------------------------------------------------------------------
// The kernel's own send state.

// queued: due now or at its next attempt time. waiting-answer: an attempt question is open.
// unknown: a probe is due, or, with no due time, the owner settles it. working: the service has the
// work, and a probe is due.
export type SendState =
  | 'queued'
  | 'waiting-answer'
  | 'attempting'
  | 'unknown'
  | 'working'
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

    // when an attempt last asked the user after it may have changed something, until an attempt with
    // their answer may have gone, or null when none did. A restore clears it, because that attempt may
    // have gone since the copy.
    asked_midway_at_ms: number | null;

    // the event that holds what the user filled in when the latest attempt asked
    given_event_id: string | null;

    // the subjects the action said it uses, as JSON, so a hold on one keeps the send waiting
    uses: string | null;

    // the retry rule the operation had when the send was queued, as JSON
    retry: string;

    // 1 while an attempt that has ended was neither refused nor proven missing
    may_have_gone: number;

    // the key of the latest attempt, or null when the next attempt takes a new one
    send_key: string | null;

    // the plain refusals that each gave the send a new key
    refused_keys: number;

    // 1 once the store came back from a copy that held this send open
    is_restored: number;
    when_unknown: WhenUnknown;

    // the feature that brought the send's own, or null when none did
    brought_by: string | null;

    // the probes in a row that could not tell since the service last said it was still working
    failed_looks: number;

    // a keyed digest of the service's own ID of what went
    found_digest: string | null;

    // the log's seq of the send's latest event that the row holds
    last_seq: number;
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
      readonly mayHaveChanged: boolean;
    }
  | {
      readonly kind: 'held';
      readonly sentence: string;
      readonly fields: readonly DescriptionField[];
      readonly mayHaveChanged: boolean;
    }
  | { readonly kind: 'working'; readonly lookAtMs: number }

  // What it threw, or null when it ran into its time limit.
  | { readonly kind: 'unknown'; readonly thrown: { readonly error: unknown } | null };

export type UnknownReason =
  | 'unknown-streak'
  | 'no-retry'
  | 'key-expired'
  | 'probe-unknown'
  | 'retries-exhausted'
  | 'intent-missing'
  | 'attempt-closed'
  | 'operation-gone'
  | 'refused'
  | 'restored';

export type AbandonedBy = 'owner' | 'forget' | 'ruling' | 'stop';

export interface SendClears {
  readonly 'kernel.send-queued': {
    readonly actionID: string;
    readonly operation: string;
    readonly askedAtMs: number | null;
    readonly approvedAtMs: number | null;
    readonly uses?: readonly SubjectRef[];

    // the operation's rule at the time
    readonly retry: RetryRule;
    readonly whenUnknown: WhenUnknown;
    readonly broughtBy?: string;
  };

  // the store was restored from a copy taken then, so the send may have gone since
  readonly 'kernel.send-restored': { readonly takenAtMs: number };
  readonly 'kernel.send-held': {
    readonly attempt: number;

    // whether an attempt had started and asked the user, and not the rules
    readonly isRefusal: boolean;

    // the attempt may have changed something before it asked
    readonly mayHaveChanged?: true;
  };
  readonly 'kernel.send-answered': {
    readonly choice: 'approve' | 'retry';

    // whether the sealed payload holds what the user filled in for the next attempt
    readonly hasGiven: boolean;

    // when the user gave it, for an answer that was held until its work went on
    readonly givenAtMs?: number;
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
  readonly 'kernel.send-working': { readonly attempt: number; readonly lookAtMs: number };
  readonly 'kernel.send-probed': { readonly found: ProbeResult<unknown>['kind'] };
  readonly 'kernel.send-outcome': {
    readonly kind: 'done' | 'failed' | 'abandoned';
    readonly by: AbandonedBy | null;
    readonly confirmedBy: string | null;
    readonly mayHaveGone?: true;
    readonly tooLate?: true;
    readonly foundDigest?: string;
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

  // Each probe that is out, by its send, so a forget of the action can cut it off.
  readonly probes: Map<string, AbortController>;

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

// What the next step of an attempt that got no answer needs of its operation.
export interface Attempted {
  readonly send: NonNullable<AnyOperation['send']>;

  // How many attempts the send gets in all.
  readonly tries: number;
}

// ---------------------------------------------------------------------------------------------
// What the rest of the kernel calls.
interface SendDraft {
  readonly actionID: ActionID;
  readonly operation: string;
  readonly intent: unknown;
}

interface UnknownSendAnswer {
  readonly choice: UnknownSendChoice;
  readonly by: Actor;
  readonly atMs: number;
}

interface AttemptAnswer {
  readonly choice: AskChoice;

  // What the user filled in, when the attempt asked with NeedsUserError.
  readonly given: JsonObject | null;
  readonly atMs: number;
}

export interface Sends {
  readonly collect: (ktx: KernelWriteTx, draft: SendDraft) => SendID;
  readonly flush: (
    ktx: KernelWriteTx,
    actionID: ActionID,
    impact: Pick<Impact, 'changesData' | 'uses'>,
  ) => Promise<readonly SendID[]>;

  // Drops what an apply collected when the apply threw or declined, so its rollback sends nothing.
  readonly discard: (ktx: KernelWriteTx, actionID: ActionID) => void;

  // Null once the wait is over with no outcome, and at once when something holds the send.
  readonly waitForOutcome: (
    sendID: SendID,
    waitMs: number,
    signal?: AbortSignal,
  ) => Promise<Outcome<unknown> | null>;
  readonly abandonForCause: (ktx: KernelWriteTx, cause: SubjectRef) => Promise<number>;
  readonly abandonForForget: (ktx: KernelWriteTx, actionID: ActionID) => Promise<number>;

  // Looks for due sends soon, and at whether a send that a caller waits for is held, once a hold
  // begins or ends.
  readonly wake: () => void;

  // What keeps the send waiting now, or none.
  readonly readHeldBy: (ktx: KernelReadTx, sendID: SendID) => Promise<readonly Hold[]>;

  // What keeps the user's answer about a send of unknown outcome waiting, by the choice they made.
  // Null once a forget took the answer's words.
  readonly readAnswerHolds: (
    ktx: KernelReadTx,
    sendID: SendID,
    choice: string | null,
  ) => Promise<readonly Hold[]>;

  // False once it is too late to send it again.
  readonly readCanRetry: (ktx: KernelReadTx, sendID: SendID) => Promise<boolean>;

  // Takes the store for the old copy it is, before any work starts.
  readonly writeRestored: (ktx: KernelWriteTx, copy: StoreCopy) => Promise<void>;
  readonly onUnknownAnswered: (
    ktx: KernelWriteTx,
    sendID: SendID,
    answer: UnknownSendAnswer,
  ) => Promise<void>;
  readonly onAttemptAnswered: (
    ktx: KernelWriteTx,
    sendID: SendID,
    answer: AttemptAnswer,
  ) => Promise<void>;
  readonly onQuestionClosed: (
    ktx: KernelWriteTx,
    sendID: SendID,
    state: 'withdrawn' | 'expired',
    by: WithdrawnBy | null,
  ) => Promise<void>;
  readonly sweep: () => Promise<void>;
  readonly start: () => void;

  // Claims no more sends, and resolves once each attempt and probe under way is recorded.
  readonly close: () => Promise<void>;
  readonly stop: () => Promise<void>;
}
