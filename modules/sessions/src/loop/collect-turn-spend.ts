import type { LogRecord } from '@heynixie/log/records';
import type { ModelPrices } from '@heynixie/models';
import { buildCallCost, modelMessageCodec, modelRequestEndedCodec } from '@heynixie/models';
import { taskFailedTurnSpentCodec } from '@heynixie/tasks/task';
import type { ModelCallUsage } from '@heynixie/wire/loop';

export interface TurnSpend {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;

  // absent for a profile with no prices
  readonly dollars?: number;
}

// Takes the turn's records, in sequence order, and sums the usage of each request that ended after
// the newest task.failed_turn_spent, because that record already counts every request before it.
export function collectTurnSpend(
  records: readonly LogRecord[],
  prices: ModelPrices | null,
): TurnSpend {
  const counted = records.findLast((record) => record.kind === taskFailedTurnSpentCodec.kind);
  const after = counted === undefined ? -1 : counted.sequence;

  const usages = records
    .filter((record) => record.sequence > after)
    .flatMap((record) => pickRequestUsage(record));

  const sum = (pick: (usage: ModelCallUsage) => number) =>
    usages.reduce((total, usage) => total + pick(usage), 0);

  return {
    inputTokens: sum((usage) => usage.uncachedInputTokens),
    outputTokens: sum((usage) => usage.outputTokens),
    cacheReadTokens: sum((usage) => usage.cacheReadTokens),
    cacheWriteTokens: sum((usage) => usage.cacheWrite5mTokens + usage.cacheWrite1hTokens),
    ...(prices === null
      ? {}
      : { dollars: usages.reduce((total, usage) => total + buildCallCost(usage, prices), 0) }),
  };
}

function pickRequestUsage(record: LogRecord): ModelCallUsage[] {
  if (record.kind === modelMessageCodec.kind) {
    return [modelMessageCodec.decode(record.payload).usage];
  }

  if (record.kind === modelRequestEndedCodec.kind) {
    return [modelRequestEndedCodec.decode(record.payload).usage];
  }

  return [];
}
