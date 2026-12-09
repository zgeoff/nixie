import type { LogRecord } from '@heynixie/log/records';
import { modelTurnEndedCodec } from '@heynixie/models';

// Takes the thread's records in sequence order and gives the step keys of the open turn's
// committed steps. The commit that ends a turn comes after its model.turn_ended, in the same
// transaction, so that commit belongs to the turn before and its key is left out.
export function collectTurnStepKeys(records: readonly LogRecord[]): string[] {
  const ended = records.findLast((record) => record.kind === modelTurnEndedCodec.kind);
  const after = ended === undefined ? -1 : ended.sequence;

  const commits = records.filter(
    (record) => record.kind === 'task.step_committed' && record.sequence > after,
  );

  const turnCommits = ended === undefined ? commits : commits.slice(1);

  return turnCommits.flatMap((record) => (record.stepKey === null ? [] : [record.stepKey]));
}
