import type { WebModule } from '@heynixie/web';
import {
  callsModule,
  codeModule,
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
  skillsModule,
  spendingModule,
  tasksModule,
  timeModule,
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
  conversationModule,
  callsModule,
  devicesModule,
  filesModule,
  codeModule,
  notebookModule,
  remindersModule,
  tasksModule,
  taskWaits,
  timeModule,
  memoryModule,
  instructionsModule,
  skillsModule,
  rulesModule,
  modelsModule,
  spendingModule,
  notificationsModule,
  vaultModule,
];
