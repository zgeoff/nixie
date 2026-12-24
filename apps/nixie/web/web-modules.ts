import type { WebModule } from '@heynixie/web';
import {
  backupsModule,
  conversationModule,
  devicesModule,
  filesModule,
  healthModule,
  instructionsModule,
  mcpModule,
  memoryModule,
  modelsModule,
  momentsModule,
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
  momentsModule,
  rulesModule,
  modelsModule,
  mcpModule,
  vaultModule,
  backupsModule,
  healthModule,
];
