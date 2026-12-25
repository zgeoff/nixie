import type { WebModule } from '@heynixie/web';
import {
  codeModule,
  conversationModule,
  devicesModule,
  filesModule,
  googleModule,
  memoryModule,
  modelsModule,
  notebookModule,
  placesModule,
  remindersModule,
  rulesModule,
  skillsModule,
  spendingModule,
  tasksModule,
  timeModule,
  vaultModule,
  webPagesModule,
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
  devicesModule,
  filesModule,
  codeModule,
  notebookModule,
  remindersModule,
  tasksModule,
  taskWaits,
  timeModule,
  memoryModule,
  skillsModule,
  rulesModule,
  placesModule,
  modelsModule,
  spendingModule,
  googleModule,
  webPagesModule,
  vaultModule,
];
