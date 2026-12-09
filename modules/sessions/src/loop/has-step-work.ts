import type { LogRecord } from '@heynixie/log/records';
import {
  modelInputAddedCodec,
  modelMessageCodec,
  modelRequestStartedCodec,
  modelTranscriptOpenedCodec,
  modelTurnEndedCodec,
} from '@heynixie/models';
import { collectTurnRecords } from './collect-turn-records';

export interface StepWork {
  // an inbox record that no turn has told, or an approved call that no step ran
  readonly hasNewWork: boolean;
}

interface WorkFacts extends StepWork {
  readonly isTask: boolean;
}

// the records that only a turn writes, so one after the last turn end means the turn is open
const turnKinds: ReadonlySet<string> = new Set([
  modelInputAddedCodec.kind,
  modelRequestStartedCodec.kind,
  modelMessageCodec.kind,
]);

// A step has work when it has new work, when the turn its records hold is still open, when an
// interrupt cut a task's turn, or when a task has yet to open its first transcript: a started
// task's brief arrives in no inbox record.
export function hasStepWork(records: readonly LogRecord[], facts: WorkFacts): boolean {
  if (facts.hasNewWork) {
    return true;
  }

  const isTurnOpen = collectTurnRecords(records).some((record) => turnKinds.has(record.kind));

  if (isTurnOpen) {
    return true;
  }

  if (facts.isTask && isTurnCut(records)) {
    return true;
  }

  return facts.isTask && !records.some((record) => record.kind === modelTranscriptOpenedCodec.kind);
}

// the task carries on the work its interrupt cut, as the older step does
function isTurnCut(records: readonly LogRecord[]): boolean {
  const ended = records.findLast((record) => record.kind === modelTurnEndedCodec.kind);

  return (
    ended !== undefined &&
    modelTurnEndedCodec.tryDecodePartial(ended.payload)?.isInterrupted === true
  );
}
