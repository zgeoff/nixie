import type { LogRecord } from '@heynixie/log/records';
import {
  buildModelEventRecord,
  modelInputAddedCodec,
  modelRequestStartedCodec,
  modelTurnEndedCodec,
} from '@heynixie/models';
import type { StepResult } from '@heynixie/tasks/task';
import type { ConversationRun } from '../types';
import { collectTurnEnded } from './collect-turn-ended';
import { collectTurnRecords } from './collect-turn-records';
import type { TurnFacts } from './pick-turn-end';
import { pickTurnEnd } from './pick-turn-end';
import type { LoopStep, StepState } from './types';

// The step's result: `continue` while the turn goes on, and `wait` with one model.turn_ended when
// it ends. An interrupt of a task keeps the task ready, with the mark on its turn's record, so the
// next step sends a new request. It acknowledges the inbox records that the turn's input names.
export function buildLoopResult(loop: LoopStep, state: StepState, facts: TurnFacts): StepResult {
  const run = loop.step.run;
  const turn = collectTurnRecords(loop.records);
  const end = pickTurnEnd(state, turn, facts);
  const isCut = end?.outcome === 'interrupted' && run.frame.kind === 'task';

  const turnEnded =
    end === null
      ? []
      : [
          buildModelEventRecord(
            { definitions: run.context.definitions, model: run.model },
            modelTurnEndedCodec,
            {
              ...collectTurnEnded(turn, end, {
                prices: run.profile.profile.prices,
                contextWindow: pickContextWindow(run.profile.profile),
              }),
              ...(isCut ? { isInterrupted: true as const } : {}),
            },
          ),
        ];

  const limit = run.modelCallLimit;
  const used = turn.filter((record) => record.kind === modelRequestStartedCodec.kind).length;
  const named = collectNamedInbox(turn);

  return {
    next: end === null || isCut ? 'continue' : 'wait',
    records: turnEnded,
    acknowledged: loop.step.input.inbox
      .map((record) => record.sequence)
      .filter((sequence) => named.has(sequence)),
    sessionBoundary: null,
    ...(end?.outcome === 'limit' && limit !== undefined
      ? { run: { activity: 'worked', limit: { meter: 'turns', used, limit } } }
      : {}),
  };
}

function pickContextWindow(profile: ConversationRun['profile']['profile']): number | null {
  return 'contextTokens' in profile ? profile.contextTokens : null;
}

// the inbox sequences that the inbox input records name
export function collectNamedInbox(records: readonly LogRecord[]): Set<number> {
  return new Set(
    records.flatMap((record) => {
      if (record.kind !== modelInputAddedCodec.kind) {
        return [];
      }

      const payload = modelInputAddedCodec.decode(record.payload);

      return payload.source === 'inbox' ? (payload.read ?? []) : [];
    }),
  );
}
