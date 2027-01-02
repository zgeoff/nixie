import type { WebModule } from '@heynixie/web';
import {
  AutoLock,
  BrowserPermissions,
  IncomingCalls,
  IncomingCallsShortcut,
  QuietHours,
  ThreadSettings,
  buildAgentsModule,
  buildMomentsModule,
  buildNotebookModule,
  buildRulesModule,
  buildVaultModule,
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
  scheduledThreadsModule,
  screensModule,
  skillsModule,
  spendingModule,
  textsModule,
  threadsModule,
  timeModule,
  triggersModule,
  webPagesModule,
} from '@heynixie/web/modules';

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

const scriptsModule: WebModule<'scripts'> = {
  name: 'scripts',
  javascriptInput: { operation: 'scripts.run', field: 'code' },
};

const general = { label: 'General', to: '/general', group: 'Assistant' };
const browser = { label: 'This browser', to: '/this-browser', group: 'Devices and sign-in' };

type PlaceSource = NonNullable<Parameters<typeof buildRulesModule>[0]['places']>;

// The places that an agent's access and a rule's form offer to pick from.
const places: PlaceSource = {
  operation: 'places.list',
  read: async (read) => {
    const choices = [];
    let after: string | null = null;

    do {
      const input: { after?: string } = after === null ? {} : { after };

      const page = await read('places.list', input);

      for (const entry of page.places) {
        if (
          entry.level === 'blocked' ||
          entry.place === null ||
          (entry.kind !== 'site' && entry.kind !== 'address')
        ) {
          continue;
        }

        const kind = entry.kind === 'site' ? 'host' : 'address';

        choices.push({
          value: `${kind} ${entry.place}`,
          label: entry.name ?? entry.place,
          ...(entry.name === null ? {} : { detail: entry.place }),
          group: entry.kind === 'site' ? 'Sites' : 'Email addresses',
        });
      }

      after = page.nextAfter;
    } while (after !== null);

    return choices;
  },
};

// The standard build groups the pages its modules contribute.
export const webModules: readonly WebModule<string>[] = [
  { ...conversationModule, area: 'Yap' },
  {
    ...threadsModule,
    area: 'Yap',
    settingsGroup: 'Assistant',
    glanceOrder: 1,
    settingsPanels: [
      {
        page: general,
        from: '/thread-settings',
        words: 'Thread settings, agent wake limit, messages between agents',
        Content: ThreadSettings,
        order: 3,
      },
    ],
  },
  { ...scheduledThreadsModule, glanceOrder: 4 },
  {
    ...callsModule,
    settingsGroup: 'Assistant',
    SessionControl: IncomingCallsShortcut,
    settingsPanels: [
      { page: general, words: 'Incoming calls, do not disturb', Content: IncomingCalls, order: 1 },
    ],
  },
  {
    ...devicesModule,
    area: 'Tinker',
    group: 'Devices and sign-in',
    settingsPanels: [
      { page: browser, words: 'Auto-lock, inactivity', Content: AutoLock, order: 2 },
    ],
  },
  { ...filesModule, area: 'Stuff', glanceOrder: 3 },
  codeModule,
  scriptsModule,
  { ...imagesModule, area: 'Stuff', settingsGroup: 'Assistant' },
  {
    area: 'Stuff',
    ...buildNotebookModule({
      linkedRecords: [
        {
          type: 'memory.item',
          words: 'a memory',
          to: '/memory',
          buildSearch: (id) => ({ item: id }),
        },
        { type: 'conversation.message', words: 'a message' },
        { type: 'moments.moment', words: 'a moment', to: '/moments' },
      ],
    }),
  },
  { ...triggersModule, area: 'Yap' },
  { ...codingModule, area: 'Stuff', settingsGroup: 'Connections' },
  timeModule,
  { ...computerModule, area: 'Stuff', glanceOrder: 2 },
  { ...memoryModule, area: 'Brain' },
  {
    area: 'Brain',
    ...buildMomentsModule({ memory: { module: 'memory', type: 'memory.item', to: '/memory' } }),
  },
  { ...screensModule, area: 'Tinker', group: 'Displays' },
  {
    area: 'Friends',
    ...buildAgentsModule({
      instructionsPage: '/instructions',
      model: {
        operation: 'models.read',
        read: async (read) => {
          const models = await read('models.read', {});

          return models.conversation.choice?.model ?? null;
        },
      },
      accounts: {
        operation: 'google.list-accounts',
        read: async (read) => {
          const result = await read('google.list-accounts', {});

          const connected = result.accounts.filter((account) => account.isOn);

          return connected.map((account) => {
            const unique =
              connected.filter((other) => other.address === account.address).length === 1;

            const label = unique ? account.address : `${account.address} (${account.shortID})`;

            return {
              label,
              value: unique ? account.address : account.accountID,
              detail: account.state === 'working' ? undefined : 'Check the connection',
            };
          });
        },
      },
      skills: {
        operation: 'skills.list',
        read: async (read) => {
          const result = await read('skills.list', {});

          return result.skills
            .filter((skill) => skill.state === 'in-force')
            .map((skill) => ({
              value: skill.name,
              label: skill.name,
              detail: skill.description,
              group: skill.isOn ? 'Enabled' : 'Switched off',
            }));
        },
      },
      places,
    }),
  },
  { ...instructionsModule, area: 'Friends' },
  { ...skillsModule, area: 'Friends' },
  { ...buildRulesModule({ places }), area: 'Tinker', group: 'Access' },
  { ...placesModule, area: 'Tinker', group: 'Access' },
  { ...textsModule, area: 'Tinker', group: 'Connections' },
  { ...modelsModule, area: 'Friends', settingsGroup: 'Assistant' },
  { ...mcpModule, area: 'Tinker', group: 'Connections' },
  { ...spendingModule, area: 'Tinker', group: 'Costs and health' },
  { ...recordingsModule, area: 'Tinker', group: 'Connections' },
  { ...googleModule, area: 'Tinker', group: 'Connections' },
  {
    ...notificationsModule,
    area: 'Tinker',
    group: 'Devices and sign-in',
    settingsPanels: [
      {
        page: general,
        from: '/notices',
        words: 'Quiet hours, notices, notifications',
        Content: QuietHours,
        order: 2,
      },
      {
        page: browser,
        from: '/permissions',
        words: 'Device permissions, notifications, microphone',
        Content: BrowserPermissions,
        order: 1,
      },
    ],
  },
  { ...webPagesModule, area: 'Tinker', group: 'Connections' },
  { ...mailModule, area: 'Stuff', settingsGroup: 'Connections' },
  { ...buildVaultModule({ passkeysPage: '/passkeys' }), area: 'Tinker', group: 'Access' },
  { area: 'Tinker', group: 'Costs and health', ...buildWalletModule({ cardsPage: '/vault' }) },
  walletCards,
  { ...healthModule, area: 'Tinker', group: 'Costs and health' },
];
