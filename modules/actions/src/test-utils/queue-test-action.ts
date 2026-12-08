import type { TasksContext } from '@heynixie/tasks/task';
import { createAllowedAction } from '../action/create-allowed-action';
import type { QueuedAction } from '../action/create-allowed-action';
import type { AllowedCall } from '../types';

// Queues an allowed call as an action.
export function queueTestAction(context: TasksContext, call: AllowedCall): Promise<QueuedAction> {
  return createAllowedAction(context, call);
}
