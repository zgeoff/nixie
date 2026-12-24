import type { WebModule } from '@heynixie/web';
import {
  conversationModule,
  devicesModule,
  filesModule,
  imagesModule,
  memoryModule,
  modelsModule,
  notebookModule,
  remindersModule,
  rulesModule,
  spendingModule,
  tasksModule,
  vaultModule,
} from '@heynixie/web/modules';

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  conversationModule,
  devicesModule,
  filesModule,
  imagesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  rulesModule,
  modelsModule,
  spendingModule,
  vaultModule,
];
