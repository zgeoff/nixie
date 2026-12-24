import type { WebModule } from '@heynixie/web';
import {
  backupsModule,
  conversationModule,
  devicesModule,
  filesModule,
  healthModule,
  instructionsModule,
  memoryModule,
  modelsModule,
  notebookModule,
  remindersModule,
  rulesModule,
  skillsModule,
  tasksModule,
  vaultModule,
} from '@heynixie/web/modules';

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  conversationModule,
  devicesModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  instructionsModule,
  skillsModule,
  rulesModule,
  modelsModule,
  vaultModule,
  backupsModule,
  healthModule,
];
