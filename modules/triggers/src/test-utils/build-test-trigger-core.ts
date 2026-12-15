import type { TasksContext } from '@heynixie/tasks/task';
import {
  readDefinitionTaskInTransaction,
  withdrawDefinitionTaskInTransaction,
} from '@heynixie/tasks/task';
import type { TriggerCoreContext } from '../types';
import { buildWakeSources } from '../wake/build-wake-sources';

// The trigger core over a tasks context, on the writer's clock, as the server wires it.
export function buildTestTriggerCore(
  context: TasksContext,
  logEvent: TriggerCoreContext['logEvent'] = () => {},
): TriggerCoreContext {
  return {
    log: context.log,
    wakeSources: buildWakeSources([], []),
    clock: context.log.writer.clock,
    definitions: context.definitions,
    logEvent,
    readDefinitionTask: readDefinitionTaskInTransaction,
    retireOneShot: (tx, definitionID) =>
      withdrawDefinitionTaskInTransaction(tx, context, definitionID),
  };
}
