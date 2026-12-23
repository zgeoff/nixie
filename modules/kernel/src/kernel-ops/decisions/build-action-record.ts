import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { ActionState } from '../../act/types.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import type { SendState } from '../../sends/types.ts';
import type {
  ActionCheck,
  ActionID,
  ActionRecord,
  Ruling,
  RulingReason,
  SendID,
} from '../../types.ts';

// How the log gave back a ruling's reason: whole, erased by a forget, or missing or damaged.
export type StoredReason =
  | { readonly kind: 'present'; readonly reason: RulingReason }
  | { readonly kind: 'erased' }
  | { readonly kind: 'unreadable' };

interface RulingFact {
  readonly check: ActionCheck['kind'];
  readonly phase: 'before-prepare' | 'commit';
  readonly ruling: Ruling['kind'];
  readonly atMs: number;

  readonly reason: StoredReason;
}

interface SendFact {
  readonly sendID: SendID;
  readonly state: SendState;

  // What the send's outcome event says. An event from before the field says nothing, so it is false.
  readonly mayHaveGone: boolean;
  readonly tooLate: boolean;
}

export interface ActionRecordFacts {
  readonly actionID: ActionID;
  readonly shortID: string;
  readonly operation: string;
  readonly summary: ActionRecord['summary'];
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
  readonly askedAtMs: number;
  readonly state: ActionState;
  readonly rulings: readonly RulingFact[];
  readonly reads: readonly SubjectRef[];

  // The sources the settled event keeps in clear, or null when the result named none.
  readonly sources: readonly SubjectRef[] | null;

  // The question whose rejection settled this action too, or null.
  readonly earlierShortID: string | null;
  readonly sends: readonly SendFact[];
}

// What nixie did and why. It holds no input and no result value, so a private result shows only its
// kind. Its summary is what the feature said the action does.
export function buildActionRecord(facts: ActionRecordFacts): ActionRecord {
  return {
    id: facts.actionID,
    shortID: facts.shortID,
    operation: facts.operation,
    summary: facts.summary,
    actorID: facts.actorID,
    cause: facts.cause,
    atMs: facts.askedAtMs,
    rulings: facts.rulings.map((fact) => ({
      check: fact.check,
      phase: fact.phase,
      ruling: { kind: fact.ruling, reason: pickReason(fact.reason) },
      atMs: fact.atMs,
    })),
    reads: facts.reads,
    sources: facts.sources ?? [],
    result: pickResultKind(facts.state),
    ...(facts.earlierShortID === null ? {} : { earlierShortID: facts.earlierShortID }),
    sends: facts.sends.map((send) => ({
      sendID: send.sendID,
      outcome: pickSendOutcome(send.state),
      ...(send.mayHaveGone ? { mayHaveGone: true } : {}),
      ...(send.tooLate ? { tooLate: true } : {}),
      sources: [],
    })),
  };
}

const FORGOTTEN_REASON: RulingReason = {
  text: 'The reason for this ruling was forgotten.',
  credits: [],
};

const UNREADABLE_REASON: RulingReason = {
  text: 'The reason for this ruling is missing from the store or damaged.',
  credits: [],
};

function pickReason(stored: StoredReason): RulingReason {
  return match(stored)
    .with({ kind: 'present' }, (present) => present.reason)
    .with({ kind: 'erased' }, () => FORGOTTEN_REASON)
    .with({ kind: 'unreadable' }, () => UNREADABLE_REASON)
    .exhaustive();
}

function pickResultKind(state: ActionState): ActionRecord['result'] {
  invariant(state !== 'preparing', 'an action is listed only once it has settled');

  return state;
}

function pickSendOutcome(state: SendState): ActionRecord['sends'][number]['outcome'] {
  return match(state)
    .with('queued', 'waiting-answer', 'attempting', 'working', () => 'pending' as const)
    .with('unknown', 'done', 'failed', 'abandoned', (settled) => settled)
    .exhaustive();
}
