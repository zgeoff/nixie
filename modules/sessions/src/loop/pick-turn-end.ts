import type { LogRecord } from '@heynixie/log/records';
import { modelInputAddedCodec, modelMessageCodec } from '@heynixie/models';
import type { TurnOutcome } from '@heynixie/wire/guest';
import invariant from 'tiny-invariant';
import { isToolInputAnswer } from './is-tool-input-answer';
import type { StepState } from './types';

// What the records cannot say: the task run's model call limit, which the conversation has none
// of, and whether an interrupt cut the step.
export interface TurnFacts {
  readonly modelCallLimit: number | null;
  readonly isInterrupted: boolean;
}

// what a model.turn_ended holds for the end of a turn
export type TurnEnd =
  | { readonly outcome: Extract<TurnOutcome, 'finished'>; readonly isSilent?: true }
  | { readonly outcome: Extract<TurnOutcome, 'limit' | 'interrupted'> };

// Takes the turn's records, in sequence order, which span every step of the turn, because the
// limit counts each request the turn sent. Gives null while the turn goes on. An interrupt lets an
// open round finish, and a message that already ended the turn keeps its own end.
export function pickTurnEnd(
  state: StepState,
  records: readonly LogRecord[],
  facts: TurnFacts,
): TurnEnd | null {
  if (state.kind === 'open_round') {
    return null;
  }

  if (state.kind === 'needs_commit') {
    const end = pickMessageEnd(state.message, records);

    if (end !== null) {
      return end;
    }
  }

  if (facts.isInterrupted) {
    return { outcome: 'interrupted' };
  }

  return isAtLimit(records, facts.modelCallLimit) ? { outcome: 'limit' } : null;
}

// A message whose stop is the output cap or a refusal ends the turn as a message that calls no tool
// does.
function pickMessageEnd(message: number, records: readonly LogRecord[]): TurnEnd | null {
  const record = records.find((candidate) => candidate.sequence === message);

  invariant(record !== undefined, `the turn's records hold no message ${message}`);

  const payload = modelMessageCodec.decode(record.payload);

  if (payload.calls === 0 || payload.stop === 'output_cap' || payload.stop === 'refusal') {
    return { outcome: 'finished' };
  }

  const endsTurn = records.some((candidate) => {
    if (candidate.kind !== 'model.input_added') {
      return false;
    }

    const input = modelInputAddedCodec.decode(candidate.payload);

    return (
      input.source === 'tool' &&
      input.callKey?.startsWith(`${message}:`) === true &&
      input.endsTurn === true &&
      isToolInputAnswer(candidate, input.callKey)
    );
  });

  return endsTurn ? { outcome: 'finished', isSilent: true } : null;
}

function isAtLimit(records: readonly LogRecord[], limit: number | null): boolean {
  if (limit === null) {
    return false;
  }

  const turnEnded = records.findLast((record) => record.kind === 'model.turn_ended');
  const after = turnEnded === undefined ? -1 : turnEnded.sequence;

  const requests = records.filter(
    (record) => record.kind === 'model.request_started' && record.sequence > after,
  );

  return requests.length >= limit;
}
