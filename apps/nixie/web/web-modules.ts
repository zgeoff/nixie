import type { WebModule } from '@heynixie/web';
import {
  buildConversationModule,
  codeModule,
  devicesModule,
  filesModule,
  memoryModule,
  modelsModule,
  notebookModule,
  recordingsModule,
  remindersModule,
  rulesModule,
  spendingModule,
  tasksModule,
  timeModule,
  useCanListen,
  vaultModule,
} from '@heynixie/web/modules';

// The list of tasks shows when each wait comes next, and only the feature that keeps that time says
// when it moves. Neither feature knows the other, so the distribution joins them here.
const taskWaits: WebModule<string> = {
  name: 'task-waits',
  watches: [
    { eventKindPrefix: 'time.', operations: ['tasks.list'] },
    { eventKindPrefix: 'conversation.quiet-', operations: ['tasks.list'] },
  ],
};

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule<string>[] = [
  buildConversationModule({ useCanListen }),
  devicesModule,
  filesModule,
  codeModule,
  notebookModule,
  remindersModule,
  tasksModule,
  taskWaits,
  timeModule,
  memoryModule,
  rulesModule,
  modelsModule,
  spendingModule,
  recordingsModule,
  vaultModule,
];
