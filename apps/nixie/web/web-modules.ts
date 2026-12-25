import type { WebModule } from '@heynixie/web';
import {
  callsModule,
  conversationModule,
  devicesModule,
  filesModule,
  instructionsModule,
  memoryModule,
  modelsModule,
  notebookModule,
  notificationsModule,
  remindersModule,
  rulesModule,
  spendingModule,
  tasksModule,
  vaultModule,
} from '@heynixie/web/modules';

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  conversationModule,
  callsModule,
  devicesModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  instructionsModule,
  rulesModule,
  modelsModule,
  spendingModule,
  notificationsModule,
  vaultModule,
];
