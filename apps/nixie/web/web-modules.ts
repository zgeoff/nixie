import type { WebModule } from '@heynixie/web';
import {
  conversationModule,
  filesModule,
  memoryModule,
  notebookModule,
  remindersModule,
  rulesModule,
  tasksModule,
} from '@heynixie/web/modules';

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule[] = [
  conversationModule,
  filesModule,
  notebookModule,
  remindersModule,
  tasksModule,
  memoryModule,
  rulesModule,
];
