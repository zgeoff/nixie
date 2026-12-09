import { pickTaskRunMicros } from '@heynixie/budgets';
import type { LogRecord } from '@heynixie/log/records';
import type { ModelPrices, TokenCounts } from '@heynixie/models';
import {
  buildTokensCost,
  modelSessionSummarizedCodec,
  modelTurnEndedCodec,
} from '@heynixie/models';
import type { RunMeter } from '@heynixie/tasks/runs';
import { readMeterReads, readRunRecords } from '@heynixie/tasks/runs';
import { readTaskSetup, taskFailedTurnSpentCodec } from '@heynixie/tasks/task';
import { workerGatewayChargedCodec } from '../worker-records/worker-gateway-charged-codec';
import { workerTurnEndedCodec } from '../worker-records/worker-turn-ended-codec';
import { readWorkerDollars } from './read-worker-dollars';

// The profile a task runs on gives the prices, and a task with no profile of its own runs on the
// task role's.
export type ReadRunPrices = (profile: string | null) => ModelPrices | null;

// A task run that has a meter or a read counts the reads of its sandboxes and the dollars that the
// worker runs of an earlier release spent in it. An earlier task run with no read keeps pricing its
// records, a tally beside a turn record counting only what exceeds it.
export function buildDollarsMeter(readPrices: ReadRunPrices): RunMeter {
  return {
    name: 'dollars',
    read: async (context, run) => {
      const reads = await readMeterReads(context, run);

      if (run.opened.meter !== undefined || reads.length > 0) {
        const workerDollars = await readWorkerDollars(context, run);

        return pickTaskRunMicros(reads, workerDollars) / 1_000_000;
      }

      const setup = await readTaskSetup(context, run.taskID);

      const options = setup?.kind === 'started' ? setup.options : null;
      const prices = readPrices(options?.profile ?? null);

      const records = await readRunRecords(context, run, [
        modelTurnEndedCodec.kind,
        modelSessionSummarizedCodec.kind,
        taskFailedTurnSpentCodec.kind,
        workerTurnEndedCodec.kind,
        workerGatewayChargedCodec.kind,
      ]);

      let total = 0;
      let lastTurn = 0;

      for (const record of records) {
        const dollars = buildRecordDollars(record, prices);

        if (record.kind === modelTurnEndedCodec.kind) {
          total += lastTurn;
          lastTurn = dollars;
        } else if (isTallyBesideTurn(record)) {
          lastTurn = Math.max(lastTurn, dollars);
        } else {
          total += dollars;
        }
      }

      total += lastTurn;

      return total;
    },
    render: () => 'dollar',
  };
}

// A turn and a summary hold the dollars of their tokens at the prices when they were written, so a
// changed price table never reprices them. A record with none prices through the table now, and a
// token count it lacks prices as nothing.
function buildRecordDollars(record: LogRecord, prices: ModelPrices | null): number {
  if (record.kind === modelTurnEndedCodec.kind) {
    const ended = modelTurnEndedCodec.tryDecodePartial(record.payload) ?? {};

    return ended.dollars ?? buildPricedCost(ended, prices);
  }

  if (record.kind === taskFailedTurnSpentCodec.kind) {
    return taskFailedTurnSpentCodec.decode(record.payload).dollars;
  }

  if (record.kind === workerTurnEndedCodec.kind) {
    return workerTurnEndedCodec.decode(record.payload).dollars;
  }

  if (record.kind === workerGatewayChargedCodec.kind) {
    return workerGatewayChargedCodec.decode(record.payload).dollars;
  }

  const summarized = modelSessionSummarizedCodec.tryDecodePartial(record.payload);

  return summarized?.dollars ?? buildPricedCost(summarized?.usage ?? {}, prices);
}

function buildPricedCost(tokens: TokenCounts, prices: ModelPrices | null): number {
  return prices === null ? 0 : buildTokensCost(tokens, prices);
}

function isTallyBesideTurn(record: LogRecord): boolean {
  return (
    record.kind === taskFailedTurnSpentCodec.kind &&
    taskFailedTurnSpentCodec.decode(record.payload).besideTurnRecord === true
  );
}
