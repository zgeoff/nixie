import type { ModelRequestEnd, RequestVerdict } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import { pickReachedMeter } from '../../limits/pick-reached-meter.ts';
import type { PriceAnswer, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readRun } from '../state/read-run.ts';

// Counts each request as it ends, a failed one's too, in the commit that records it, so a restart
// counts it once. A turn is one model request of the thread, so a compaction counts none. A run at
// either limit sends no other request and keeps the answer it has.
export async function writeRequestMetered(
  tx: WriteTx<TasksScope>,
  priceAnswer: PriceAnswer,
  end: ModelRequestEnd,
): Promise<RequestVerdict> {
  const run = end.run === null ? null : await readRun(tx, end.run.id);

  if (run?.state !== 'open') {
    return 'limit';
  }

  const price = await readPrice(tx, priceAnswer, end);

  const dollars = price ?? 0;
  const turns = end.purpose === 'turn' ? 1 : 0;
  const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

  await tx.append({ kind: TASK_KINDS.metered, subject, clear: { turns, dollars } });

  // An answer nixie can't price can't count toward a dollar limit, so the run stops at it rather
  // than spend past the limit unseen.
  const isUnpriced = price === null && run.limit_dollars !== null;

  const meter = isUnpriced
    ? 'unpriced'
    : pickReachedMeter(
        { turns: run.used_turns + turns, dollars: run.used_dollars + dollars },
        { turns: run.limit_turns, dollars: run.limit_dollars },
      );

  if (meter === null) {
    return 'go-on';
  }

  await tx.append({ kind: TASK_KINDS.limitReached, subject, clear: { meter } });

  return 'limit';
}

// What the request cost, or null when nixie can't tell: no price covers it, or it was answered and
// did not say what it used. A request that failed with no usage cost nothing.
function readPrice(
  tx: WriteTx<TasksScope>,
  priceAnswer: PriceAnswer,
  end: ModelRequestEnd,
): Promise<number | null> {
  if (end.usage === null || end.source === null) {
    const price = end.isAnswered ? null : 0;

    return Promise.resolve(price);
  }

  return priceAnswer(tx.wired, end.usage, end.source, end.startedAtMs);
}
