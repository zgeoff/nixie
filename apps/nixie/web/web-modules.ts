import type { WebModule } from '@heynixie/web';
import {
  backupsModule,
  buildMomentsModule,
  buildNotebookModule,
  codeModule,
  conversationModule,
  devicesModule,
  filesModule,
  instructionsModule,
  memoryModule,
  modelsModule,
  notificationsModule,
  placesModule,
  remindersModule,
  rulesModule,
  screensModule,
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
  buildNotebookModule({
    linkedRecords: [
      {
        type: 'memory.item',
        words: 'a memory',
        to: '/memory',
        buildSearch: (id) => ({ item: id }),
      },
      { type: 'moments.moment', words: 'a moment', to: '/moments' },
    ],
  }),
  remindersModule,
  tasksModule,
  taskWaits,
  timeModule,
  memoryModule,
  buildMomentsModule({ memory: { module: 'memory', type: 'memory.item', to: '/memory' } }),
  screensModule,
  instructionsModule,
  skillsModule,
  rulesModule,
  placesModule,
  modelsModule,
  spendingModule,
  notificationsModule,
  webPagesModule,
  vaultModule,
  backupsModule,
];
