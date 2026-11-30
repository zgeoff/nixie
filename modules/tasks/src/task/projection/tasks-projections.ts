import type { Projection } from '@heynixie/log/records';
import { taskRunsProjection } from '../../run/task-runs-projection';
import { taskMessagesProjection } from '../message/task-messages-projection';
import { taskWaitsProjection } from '../wait/task-waits-projection';
import { tasksProjection } from './tasks-projection';
import { timersProjection } from './timers-projection';

export const tasksProjections: readonly Projection[] = [
  tasksProjection,
  timersProjection,
  taskMessagesProjection,
  taskWaitsProjection,
  taskRunsProjection,
];
