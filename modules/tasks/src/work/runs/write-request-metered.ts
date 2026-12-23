import type { ModelRequestEnd, RequestVerdict } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import { pickReachedMeter } from '../../limits/pick-reached-meter.ts';
import type { FindPrice, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readRun } from '../state/read-run.ts';

// Counts each request as it ends, a failed one's too, in the commit that records it, so a restart
// counts it once. A compaction, a refused key and a forget count no turn. A run at either limit sends no
// other request and keeps the answer it has.
export async function writeRequestMetered(
  tx: WriteTx<TasksScope>,
  findPrice: FindPrice,
  end: ModelRequestEnd,
): Promise<RequestVerdict> {
  const run = end.run === null ? null : await readRun(tx, end.run.id);

  if (run?.state !== 'open') {
    return 'limit';
  }

  const price = await readPrice(tx, findPrice, end);

  const dollars = price ?? 0;
  const isTry = end.purpose === 'turn' && end.error !== 'auth' && end.cutBy !== 'forget';
  const turns = isTry ? 1 : 0;
  const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

  await tx.append({ kind: TASK_KINDS.metered, subject, clear: { turns, dollars } });

  // A request nixie can't price can't count toward a dollar limit, so the run stops at it rather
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

// What the request cost, or null when nixie can't tell: no price covers it, or it ended and did not
// say what it used, as one that a restart cut. One that the provider refused cost nothing.
function readPrice(
  tx: WriteTx<TasksScope>,
  findPrice: FindPrice,
  end: ModelRequestEnd,
): Promise<number | null> {
  if (end.usage === null) {
    const price = end.isFree ? 0 : null;

    return Promise.resolve(price);
  }

  return findPrice(tx.wired, end.sentTo, end.usage);
}
