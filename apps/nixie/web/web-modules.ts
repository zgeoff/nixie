import {
  conversationModule,
  filesModule,
  memoryModule,
  notebookModule,
  remindersModule,
  rulesModule,
  tasksModule,
} from '@heynixie/web';
import type { WebModule } from '@heynixie/web';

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
