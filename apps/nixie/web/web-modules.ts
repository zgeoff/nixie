import type { WebModule } from '@heynixie/web';
import {
  agentsModule,
  buildMomentsModule,
  buildNotebookModule,
  buildWalletModule,
  callsModule,
  codeModule,
  codingModule,
  computerModule,
  conversationModule,
  devicesModule,
  filesModule,
  googleModule,
  healthModule,
  imagesModule,
  instructionsModule,
  mailModule,
  mcpModule,
  memoryModule,
  modelsModule,
  notificationsModule,
  placesModule,
  recordingsModule,
  remindersModule,
  rulesModule,
  scheduledThreadsModule,
  screensModule,
  skillsModule,
  spendingModule,
  tasksModule,
  textsModule,
  threadsModule,
  timeModule,
  vaultModule,
  webPagesModule,
} from '@heynixie/web/modules';
import { linkPayerThread } from './link-payer-thread.ts';

const WAIT_READS = ['tasks.list', 'tasks.read', 'tasks.runs'] as const;

// The pages of tasks show when each wait comes next and which times went by, and only the feature that
// keeps a time says so. Neither feature knows the other, so the distribution joins them here.
const taskWaits: WebModule<string> = {
  name: 'task-waits',
  watches: [
    { eventKindPrefix: 'time.', operations: WAIT_READS },

    // a time that came late or was skipped has no event but the end of its timer
    { eventKindPrefix: 'timers.fired', operations: WAIT_READS },
    { eventKindPrefix: 'conversation.quiet-', operations: WAIT_READS },

    // a wait on a screen names it, until you remove the screen
    { eventKindPrefix: 'screens.removed', operations: WAIT_READS },
  ],
};

// The tasks page shows the coding sessions beside the tasks, and only an event of coding says that one
// changed.
const taskSessions: WebModule<string> = {
  name: 'task-sessions',
  watches: [{ eventKindPrefix: 'coding.', operations: ['tasks.list'] }],
};

// The list of moments shows the current name of each task that kept one.
const momentTasks: WebModule<string> = {
  name: 'moment-tasks',
  watches: [
    { eventKindPrefix: 'tasks.changed', operations: ['moments.find'] },
    { eventKindPrefix: 'tasks.undone', operations: ['moments.find'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['tasks.task'],
      operations: ['moments.find'],
    },
  ],
};

// The Wallet page lists the cards, which only the vault adds, locks and forgets.
const walletCards: WebModule<string> = {
  name: 'wallet-cards',
  watches: [
    { eventKindPrefix: 'vault.', operations: ['wallet.read'] },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['vault.entry'],
      operations: ['wallet.read'],
    },
  ],
};

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule<string>[] = [
  { ...conversationModule, nav: [] },
  threadsModule,
  scheduledThreadsModule,
  callsModule,
  devicesModule,
  filesModule,
  codeModule,
  imagesModule,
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
  codingModule,
  taskSessions,
  timeModule,
  computerModule,
  memoryModule,
  buildMomentsModule({ memory: { module: 'memory', type: 'memory.item', to: '/memory' } }),
  momentTasks,
  screensModule,
  instructionsModule,
  agentsModule,
  skillsModule,
  rulesModule,
  placesModule,
  textsModule,
  modelsModule,
  mcpModule,
  spendingModule,
  recordingsModule,
  googleModule,
  notificationsModule,
  webPagesModule,
  mailModule,
  vaultModule,
  buildWalletModule({ cardsPage: '/vault', linkPayer: linkPayerThread }),
  walletCards,
  healthModule,
];
