import type { LogRecord } from '@heynixie/log/records';
import type { ModelPrices } from '@heynixie/models';
import { buildCallCost, modelMessageCodec, modelRequestEndedCodec } from '@heynixie/models';
import { taskFailedTurnSpentCodec } from '@heynixie/tasks/task';
import type { ModelCallUsage } from '@heynixie/wire/loop';
import { collectCompactionRequests } from './collect-compaction-requests';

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
// The records hold the start of each request whose end they hold.
export function collectTurnSpend(
  records: readonly LogRecord[],
  prices: ModelPrices | null,
): TurnSpend {
  const counted = records.findLast((record) => record.kind === taskFailedTurnSpentCodec.kind);
  const after = counted === undefined ? -1 : counted.sequence;
  const compactions = collectCompactionRequests(records);

  const usages = records
    .filter((record) => record.sequence > after)
    .flatMap((record) => pickRequestUsage(record, compactions));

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

// A compaction's message has its summary record, which holds its usage and its dollars, so the
// turn leaves it out. A compaction request that failed counts through its end, as any request does.
// A record whose guest reported no usage counts nothing.
function pickRequestUsage(record: LogRecord, compactions: ReadonlySet<number>): ModelCallUsage[] {
  if (record.kind === modelMessageCodec.kind) {
    const message = modelMessageCodec.decode(record.payload);

    return compactions.has(message.request) || message.usage === undefined ? [] : [message.usage];
  }

  if (record.kind === modelRequestEndedCodec.kind) {
    const usage = modelRequestEndedCodec.decode(record.payload).usage;

    return usage === undefined ? [] : [usage];
  }

  return [];
}
