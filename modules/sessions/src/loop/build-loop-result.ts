import type { LogRecord } from '@heynixie/log/records';
import { buildModelEventRecord, modelInputAddedCodec, modelTurnEndedCodec } from '@heynixie/models';
import type { StepResult } from '@heynixie/tasks/task';
import type { ConversationRun } from '../types';
import { collectTurnEnded } from './collect-turn-ended';
import { collectTurnRecords } from './collect-turn-records';
import type { TurnFacts } from './pick-turn-end';
import { pickTurnEnd } from './pick-turn-end';
import type { StepState } from './types';

// what the result reads of the step: its run, its inbox and the thread's records
export interface LoopResultSource {
  readonly run: Pick<ConversationRun, 'frame' | 'model' | 'profile'> & {
    readonly context: Pick<ConversationRun['context'], 'definitions'>;
    readonly harness: Pick<ConversationRun['harness'], 'contextWindow'>;
  };
  readonly inbox: readonly LogRecord[];
  readonly records: readonly LogRecord[];
}

// The loop keeps no session, but a restart revives a waiting started task with no boundary as one
// that never ran its brief, so each committed step stores this mark. An older harness reads no
// session point from it, and starts a fresh session.
const loopSessionBoundary = '{"harness":"loop"}';

// An interrupt of a task keeps the task ready, with the mark on its turn's record, so the next step
// sends a new request. A turn at the model call limit names no limit, as on the older harnesses, so
// the task run counts one turn and ends on no meter.
export function buildLoopResult(
  source: LoopResultSource,
  state: StepState,
  facts: TurnFacts,
): StepResult {
  const run = source.run;
  const turn = collectTurnRecords(source.records);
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
                contextWindow: run.harness.contextWindow,
              }),
              ...(isCut ? { isInterrupted: true as const } : {}),
            },
          ),
        ];

  const named = collectNamedInbox(turn);

  return {
    next: end === null || isCut ? 'continue' : 'wait',
    ...(end === null ? { isTurnOpen: true as const } : {}),
    records: turnEnded,
    acknowledged: source.inbox
      .map((record) => record.sequence)
      .filter((sequence) => named.has(sequence)),
    sessionBoundary: loopSessionBoundary,
  };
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
