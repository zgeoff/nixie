import type { RequestEnded, RequestVerdict } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../constants.ts';
import { pickReachedMeter } from '../limits/pick-reached-meter.ts';
import { parseModelColumn } from '../state/parse-model-column.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { PriceAnswer, TasksScope } from '../types.ts';
import type { TurnRun } from './types.ts';

// Meters each request's end, a failed one's too, in the loop's transaction that records it, so a
// restart counts it once. A turn is one model request of the thread, so a compaction counts no
// turn. A run at either limit stops before its next request and keeps the answer it has.
export async function writeRequestMeter(
  tx: WriteTx<TasksScope>,
  priceAnswer: PriceAnswer,
  run: TurnRun,
  end: RequestEnded,
): Promise<RequestVerdict> {
  // The loop closes a request of an earlier run's turn through this run's thread; it costs this run
  // nothing.
  if (end.scopeID !== undefined && end.scopeID !== run.runID) {
    return 'limit';
  }

  const row = await readTaskRow(tx, run.taskID);

  // A run that ended, or one a stop replaced, sends nothing more.
  if (row === null || row.run_id !== run.runID || row.state !== 'running') {
    return 'limit';
  }

  // A request with no usage or no source was never answered, so it costs nothing.
  const price =
    end.usage === null || end.source === null
      ? 0
      : await priceAnswer(tx.wired, {
          usage: end.usage,
          source: end.source,
          startedAtMs: end.startedAtMs,
          model: parseModelColumn(row.model),
        });

  const dollars = price ?? 0;
  const turns = end.purpose === 'turn' ? 1 : 0;
  const subject = { type: RUN_SUBJECT_TYPE, id: run.runID } as const;

  await tx.append({
    kind: 'tasks.metered',
    subject,
    clear: { runID: run.runID, turns, dollars },
  });

  // An answer the prices don't cover can't count toward a dollar limit, so the run stops at it
  // rather than spend past the limit unseen.
  const isUnpriced = price === null && row.limit_dollars !== null;

  const meter = isUnpriced
    ? 'unpriced'
    : pickReachedMeter(
        { turns: row.used_turns + turns, dollars: row.used_dollars + dollars },
        { turns: row.limit_turns, dollars: row.limit_dollars },
      );

  if (meter === null) {
    return 'go-on';
  }

  await tx.append({ kind: 'tasks.limit-reached', subject, clear: { runID: run.runID, meter } });

  return 'limit';
}
