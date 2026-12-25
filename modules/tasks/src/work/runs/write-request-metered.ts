import type { ModelRequestEnd, RequestVerdict } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { FindPrice, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readRun } from '../state/read-run.ts';

// Counts what each request used as it ends, a failed one's too, in the commit that records it, so a
// restart counts it once. A compaction, a refused key and a forget count no turn. A run that is over
// sends no other request.
export async function writeRequestMetered(
  tx: WriteTx<TasksScope>,
  findPrice: FindPrice,
  end: ModelRequestEnd,
): Promise<RequestVerdict> {
  const run = end.run === null ? null : await readRun(tx, end.run.id);

  if (run?.state !== 'open') {
    return 'limit';
  }

  const isTry = end.purpose === 'turn' && end.error !== 'auth' && end.cutBy !== 'forget';

  await tx.append({
    kind: TASK_KINDS.metered,
    subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
    clear: { turns: isTry ? 1 : 0, dollars: await readPrice(tx, findPrice, end) },
  });

  return 'go-on';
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
