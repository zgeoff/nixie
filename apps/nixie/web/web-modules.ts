import type { WebModule } from '@heynixie/web';
import {
  buildConversationModule,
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
  useCanListen,
  vaultModule,
} from '@heynixie/web/modules';

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  buildConversationModule({ useCanListen }),
  devicesModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  rulesModule,
  modelsModule,
  spendingModule,
  recordingsModule,
  vaultModule,
];
