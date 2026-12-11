import { collectTurnRecords } from './collect-turn-records';
import { isTurnRequest } from './is-turn-request';
import type { CompactionFacts } from './pick-compaction';
import type { LoopStep } from './types';

export function pickCompactionFacts(loop: LoopStep): CompactionFacts {
  const run = loop.step.run;

  return {
    isTurnStart: !collectTurnRecords(loop.records).some((record) => isTurnRequest(record)),
    threshold: run.compaction.threshold,
    contextWindow: run.harness.contextWindow,
  };
}
