import type { ConnectorLookup } from '@heynixie/connectors/connector';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { waitAtFaultPoint } from '@heynixie/tasks/runner';
import type { TasksContext } from '@heynixie/tasks/task';
import type { ActionsTables } from '../types';
import { buildUnknownRecords } from './build-unknown-records';

// An attempt with a record and no result may have reached the provider, so the restart sweep settles it as an
// unknown outcome, by what the action's connector declares.
export async function writeUnknownOutcomes(
  context: TasksContext,
  connectors: ConnectorLookup = new Map(),
): Promise<void> {
  const settled = await withWriteTransaction(context.log.writer, async (tx) => {
    const open = await tx
      .$extendTables<ActionsTables>()
      .selectFrom('actions')
      .selectAll()
      .where('attempt_open', '=', 1)
      .orderBy('queued_sequence')
      .execute();

    const now = context.clock.now();

    await writeRecordsInTransaction(
      tx,
      context.log,
      open.flatMap((action) =>
        buildUnknownRecords(context, {
          action,
          attempt: action.attempt_count,
          reason: 'attempt_without_result',
          details: {},
          connector: connectors.get(action.tool),
          now,
        }),
      ),
    );

    return open;
  });

  if (NIXIE_TEST_BUILD) {
    for (const action of settled) {
      await waitAtFaultPoint('inbox.write.after', { kind: 'task', id: action.task_id });
    }
  }
}
