import type { WebModule } from '@heynixie/web';
import {
  backupsModule,
  buildNotebookModule,
  buildWalletModule,
  codeModule,
  computerModule,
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
import { linkPayerThread } from './link-payer-thread.ts';

// The list of tasks shows when each wait comes next, and only the feature that keeps that time says
// when it moves. Neither feature knows the other, so the distribution joins them here.
const taskWaits: WebModule<string> = {
  name: 'task-waits',
  watches: [
    { eventKindPrefix: 'time.', operations: ['tasks.list'] },
    { eventKindPrefix: 'conversation.quiet-', operations: ['tasks.list'] },
  ],
};

// The Wallet page lists the cards, which only the vault adds, locks and forgets.
const walletCards: WebModule<string> = {
  name: 'wallet-cards',
  watches: [{ eventKindPrefix: 'vault.', operations: ['wallet.read'] }],
};

// The pages of the standard distribution, in the order the bar lists them.
export const webModules: readonly WebModule<string>[] = [
  conversationModule,
  devicesModule,
  filesModule,
  codeModule,
  buildNotebookModule({
    linkedRecords: [
      { type: 'memory.item', words: 'a memory', to: '/memory' },
      { type: 'moments.moment', words: 'a moment' },
    ],
  }),
  remindersModule,
  tasksModule,
  taskWaits,
  timeModule,
  computerModule,
  memoryModule,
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
  buildWalletModule({ cardsPage: '/vault', linkPayer: linkPayerThread }),
  walletCards,
  backupsModule,
];
