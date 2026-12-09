import type { TaskRun } from '@heynixie/tasks/runs';
import { readRunRecords } from '@heynixie/tasks/runs';
import type { TasksContext } from '@heynixie/tasks/task';
import { workerGatewayChargedCodec } from '../worker-records/worker-gateway-charged-codec';
import { workerTurnEndedCodec } from '../worker-records/worker-turn-ended-codec';

// What the worker runs of an earlier release charged in the task run: each ended turn, and each
// charge that the gateway's count of a worker sandbox added. A task run that an upgrade left open
// still holds them.
export async function readWorkerDollars(
  context: Pick<TasksContext, 'log' | 'runners'>,
  run: TaskRun,
): Promise<number> {
  const records = await readRunRecords(context, run, [
    workerTurnEndedCodec.kind,
    workerGatewayChargedCodec.kind,
  ]);

  let dollars = 0;

  for (const record of records) {
    dollars +=
      record.kind === workerTurnEndedCodec.kind
        ? workerTurnEndedCodec.decode(record.payload).dollars
        : workerGatewayChargedCodec.decode(record.payload).dollars;
  }

  return dollars;
}
