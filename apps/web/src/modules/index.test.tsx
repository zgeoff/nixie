import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { AgentsPage } from '../features/agents/agents-page.tsx';
import { buildMockCallsRead } from '../features/calls/test-utils/build-mock-calls-read.ts';
import { ForgottenRuns } from '../features/code/forgotten-runs.tsx';
import { buildMockThreadMessage } from '../features/conversation/test-utils/build-mock-thread-message.ts';
import { buildMockThreadRead } from '../features/conversation/test-utils/build-mock-thread-read.ts';
import { renderConversation } from '../features/conversation/test-utils/render-conversation.tsx';
import { FilesPage } from '../features/files/files-page.tsx';
import { InstructionsPage } from '../features/instructions/instructions-page.tsx';
import { buildMockConnection } from '../features/models/test-utils/build-mock-connection.ts';
import { buildMockProvider } from '../features/models/test-utils/build-mock-provider.ts';
import { MomentPage } from '../features/moments/moment-page.tsx';
import { buildMockMomentRead } from '../features/moments/test-utils/build-mock-moment-read.ts';
import { RulesPage } from '../features/rules/rules-page.tsx';
import { buildMockListedRule } from '../features/rules/test-utils/build-mock-listed-rule.ts';
import { ActionContents } from '../system/activity/action-contents.tsx';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../system/forget/constants.ts';
import { burstQuietMs } from '../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../system/live/live-provider.tsx';
import { collectWatchedOperations } from '../system/modules/collect-watched-operations.ts';
import type { LiveWatch } from '../system/modules/types.ts';
import type { CardOutcome } from '../system/questions/pick-question-cards.ts';
import { QuestionCard } from '../system/questions/question-card.tsx';
import { QuestionsPage } from '../system/questions/questions-page.tsx';
import { buildLiveStreams } from '../system/test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../system/test-utils/build-stub-nixie.ts';
import type { StubNixie } from '../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../system/test-utils/build-stub-timer.ts';
import { renderLivePages } from '../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../system/test-utils/render-with-router.tsx';
import { render } from '../system/test-utils/render.tsx';
import { pickField } from '../system/utils/pick-field.ts';
import {
  agentsModule,
  buildMomentsModule,
  buildNotebookModule,
  buildWalletModule,
  callsModule,
  codeModule,
  computerModule,
  conversationModule,
  filesModule,
  imagesModule,
  instructionsModule,
  mailModule,
  modelsModule,
  placesModule,
  recordingsModule,
  rulesModule,
  scheduledThreadsModule,
  screensModule,
  textsModule,
  threadsModule,
  triggersModule,
} from './index.ts';

function setupTest(selection?: Pick<OutputOf<'recordings.read'>, 'connectionID' | 'model'>) {
  const listener = selection ?? { connectionID: 'willows', model: 'ear' };
  const origin = 'https://orchard.test';

  const models: OutputOf<'models.read'> = {
    providers: [
      buildMockProvider({
        models: [],
        purposes: [
          {
            id: 'pictures',
            origin,
            disclosure: 'Send prompts and reference pictures.',
            allowOperation: 'models.allow',
            models: ['ink'],
          },
          {
            id: 'recordings',
            origin,
            disclosure: 'Upload the whole file temporarily.',
            allowOperation: 'models.allow',
            models: ['ear'],
          },
          {
            id: 'live-speech',
            origin,
            disclosure: 'Send voice, context and tools.',
            allowOperation: 'calls.allow',
            models: ['speaker-1'],
          },
        ],
      }),
    ],
    connections: [
      buildMockConnection({ permissions: ['pictures'] }),
      buildMockConnection({
        label: 'Willows',
        connectionID: 'willows',
        permissions: ['recordings'],
      }),
    ],
    conversation: { choice: null, waiting: null },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
  };

  const calls = buildMockCallsRead({ isConnected: false });

  const stub = buildStubNixie({
    'models.read': models,
    'models.allow': null,
    'models.revoke': null,
    'models.connect': { connectionID: 'mulberry', pending: false },
    'recordings.read': {
      isConnected: true,
      listener: 'Orchard',
      origin,
      connectionID: listener.connectionID,
      model: listener.model,
      provider: 'orchard',
      dollarsPerSecond: 0.1,
      dollarsPerQuestion: 0.5,
    },
    'recordings.change': null,
    'calls.allow': null,
    'calls.change': calls.settings,
    'calls.read': calls,
    'images.read-settings': {
      defaultProfile: 'Lettering',
      profiles: { Lettering: { provider: 'orchard', model: 'ink', connectionID: 'grove' } },
      providers: [{ id: 'orchard', name: 'Orchard', isConnected: true }],
    },
    'images.change-settings': null,
  });

  return {
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
    show: (path: '/recordings' | '/call-settings' | '/drawing-settings' | '/model-providers') =>
      renderLivePages({
        stub,
        path,
        module: {
          '/recordings': recordingsModule,
          '/call-settings': callsModule,
          '/drawing-settings': imagesModule,
          '/model-providers': modelsModule,
        }[path],
        alongside: path === '/model-providers' ? [imagesModule] : [modelsModule],
      }),
  };
}

test('it enables uploads on the account already used for pictures then changes the listener without copying the old rates', async () => {
  const ctx = setupTest();
  const page = ctx.show('/recordings');

  await page.findByRole('option', { name: /Grove/u });

  const form = within(page.getByRole('form', { name: 'Model and prices' }));

  await ctx.user.selectOptions(form.getByLabelText('Account'), 'grove');

  const allow = await page.findByRole('switch', { name: 'Recordings for Grove' });

  expect(allow).toHaveAccessibleDescription(/whole file temporarily/u);

  await ctx.user.click(allow);
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readChanges()).toStrictEqual([
    { operation: 'models.allow', input: { connectionID: 'grove', purpose: 'recordings' } },
    {
      operation: 'recordings.change',
      input: {
        connectionID: 'grove',
        model: 'ear',
        dollarsPerQuestion: null,
        dollarsPerSecond: null,
      },
    },
  ]);
});

test.each([null, 'retired'])(
  'it keeps the custom listener when choosing the same provider from %p',
  async (connectionID) => {
    const ctx = setupTest({ connectionID, model: 'ear-custom' });
    const page = ctx.show('/recordings');

    await page.findByRole('option', { name: /Grove/u });

    const form = within(page.getByRole('form', { name: 'Model and prices' }));

    await ctx.user.selectOptions(form.getByLabelText('Account'), 'grove');

    expect(form.getByLabelText('Model')).toHaveValue('ear-custom');
  },
);

test('it grants speech through calls and keeps the choice separate', async () => {
  const ctx = setupTest();
  const page = ctx.show('/call-settings');

  await page.findByRole('option', { name: /Grove/u });
  await ctx.user.selectOptions(page.getByLabelText('Account'), 'grove');

  const allow = await page.findByRole('switch', { name: 'Live speech for Grove' });

  await ctx.user.click(allow);
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([
      { operation: 'calls.allow', input: { connectionID: 'grove' } },
      { operation: 'calls.change', input: { connectionID: 'grove' } },
    ]);
  });
});

test('it moves a picture profile to another account without granting permission', async () => {
  const ctx = setupTest();
  const page = ctx.show('/drawing-settings');

  const edit = await page.findByRole('button', { name: 'Edit Lettering' });

  await ctx.user.click(edit);

  const form = within(page.getByRole('dialog', { name: 'Edit Lettering' }));

  await ctx.user.selectOptions(form.getByLabelText('Account'), 'willows');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([
      {
        operation: 'images.change-settings',
        input: {
          profiles: { Lettering: { provider: 'orchard', model: 'ink', connectionID: 'willows' } },
        },
      },
    ]);
  });
});

test('it connects another account and adds a profile without overwriting the first one', async () => {
  const ctx = setupTest();
  const page = ctx.show('/model-providers');

  const open = await page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(open);
  await ctx.user.click(page.getByRole('button', { name: 'The orchard' }));
  await ctx.user.type(page.getByLabelText('Account name'), 'Mulberry');
  await ctx.user.type(page.getByLabelText('API key'), 'mulberry-first');

  const connect = within(page.getByRole('dialog', { name: 'Connect The orchard' }));

  await ctx.user.click(connect.getByRole('button', { name: 'Connect' }));

  const allow = await page.findByRole('checkbox', { name: 'Allow pictures' });

  await ctx.user.click(allow);
  await ctx.user.selectOptions(page.getByLabelText('Pictures model'), 'ink');
  await ctx.user.type(page.getByLabelText('New profile name'), 'Sketch');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([
      {
        operation: 'models.connect',
        input: { provider: 'orchard', label: 'Mulberry', key: 'mulberry-first' },
      },
      { operation: 'models.allow', input: { connectionID: 'mulberry', purpose: 'pictures' } },
      {
        operation: 'images.change-settings',
        input: {
          profiles: {
            Lettering: { provider: 'orchard', model: 'ink', connectionID: 'grove' },
            Sketch: { provider: 'orchard', model: 'ink', connectionID: 'mulberry' },
          },
        },
      },
    ]);
  });
});

test.each([
  'conversation.membership-opened',
  'conversation.membership-closed',
  'agents.agent-edited',
  'mail.disconnected',
  'texts.disconnected',
])('it lists the triggers again on %s, which can change whether one can fire', (eventKind) => {
  const watches = [threadsModule, agentsModule, mailModule, textsModule].flatMap<LiveWatch>(
    (module) => module.watches ?? [],
  );

  expect(collectWatchedOperations(watches, eventKind)).toContain('threads.list-waits');
});

test.each([
  { subject: 'computer.desktop', reads: [] },
  { subject: 'agent.thread', reads: [] },
  { subject: 'threads.message', reads: [] },
  { subject: 'kernel.action', reads: [] },
])('it refreshes $reads for an erasure of $subject', (row) => {
  const watches = [...(computerModule.watches ?? []), ...(conversationModule.watches ?? [])];

  expect(collectWatchedOperations(watches, 'events.erased', row.subject)).toStrictEqual(row.reads);
});

test.each([
  { subject: 'moments.moment', reads: ['moments.find', 'moments.read'] },
  { subject: 'moments.tool-use', reads: ['moments.read'] },
  { subject: 'threads.message', reads: ['moments.read'] },
  { subject: 'memory.item', reads: ['moments.read', 'moments.find-items'] },
  { subject: 'kernel.action', reads: [] },
])('it refreshes only moment reads that depend on an erased $subject', (row) => {
  const memory = { module: 'memory', type: 'memory.item', to: '/memory' };
  const watches = buildMomentsModule({ memory }).watches ?? [];

  expect(collectWatchedOperations(watches, 'events.erased', row.subject)).toStrictEqual(row.reads);
});

test.each(['computer.asked', 'computer.taken-over'])(
  'it reads the computer again on a %s event',
  (eventKind) => {
    const watches = computerModule.watches ?? [];

    expect(collectWatchedOperations(watches, eventKind, 'computer.desktop')).toStrictEqual([
      'computer.read',
    ]);
  },
);

test('it refreshes file reads and widget text without refreshing unrelated lists on file erasure', () => {
  const wallet = buildWalletModule({ cardsPage: '/cards' });

  const watches = [
    filesModule,
    screensModule,
    imagesModule,
    callsModule,
    wallet,
  ].flatMap<LiveWatch>((module) => module.watches ?? []);

  expect(collectWatchedOperations(watches, 'events.erased', 'files.file')).toStrictEqual([
    'files.list',
    'files.open',
    'screens.read-widget',
  ]);
});

test("it forgets another thread's message in a moment even when the conversation is installed", async () => {
  const user = userEvent.setup();
  const memory = { module: 'memory', type: 'memory.item', to: '/memory' };

  const stub = buildStubNixie({
    'kernel.actors': [],
    'moments.read': buildMockMomentRead({ threadID: 'thread-1' }),
    'kernel.forget': { erasedEvents: 1 },
  });

  const streams = buildLiveStreams();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <MomentPage memory={memory} momentID="moment-1" />
    </LiveProvider>,
    {
      modules: [conversationModule, buildMomentsModule({ memory })],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  const message = await rendered.findByText('Which bed gets water first?');

  const row = message.closest('li') ?? rendered.container;

  await user.click(within(row).getByRole('button', { name: 'Message actions' }));
  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  expect(stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    {
      operation: 'kernel.forget',
      input: { subject: { type: 'threads.message', id: 'message-1' } },
      clientActionID: expect.any(String),
    },
  ]);
});

test.each([
  { operation: 'notebook.forget', module: buildNotebookModule({ linkedRecords: [] }) },
  { operation: 'texts.forget', module: textsModule },
  { operation: 'screens.forget-widget', module: screensModule },
])('it says older backups keep what $operation erases, on the card that asks about it', (row) => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: row.operation })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: [row.module] },
  );

  expect(rendered.getByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).toBeInTheDocument();
});

test.each<{ readonly title: string; readonly outcome: CardOutcome }>([
  {
    title: 'once you approve its forget',
    outcome: {
      kind: 'answered',
      answer: { kind: 'answered', result: { kind: 'done', actionID: 'action-1', value: null } },
      choice: 'approve',
    },
  },
  { title: 'once its forget was answered on another device', outcome: { kind: 'gone' } },
  {
    title: 'once nixie runs a forget that a pause held',
    outcome: { kind: 'released', choice: 'approve' },
  },
])('it keeps the closed question’s own words $title', async (row) => {
  const rendered = renderWithRouter(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={row.outcome}
      question={buildMockQuestion({
        operation: 'notebook.forget',
        description: {
          kind: 'drawn',
          value: {
            sentence: 'Forget the note Shed keys',
            fields: [{ label: 'Note', value: 'Shed keys' }],
            approveLabel: 'Forget note',
          },
          version: 'version-1',
        },
      })}
    />,
    {
      nixie: buildStubNixie({ 'kernel.actors': [] }).nixie,
      modules: [buildNotebookModule({ linkedRecords: [] })],
    },
  );

  await rendered.findByText('Forget the note Shed keys');

  expect(rendered.getByText('Shed keys')).toBeVisible();
  expect(rendered.queryByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).toBeNull();
});

test('it says that a question came from the conversation by name', async () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled={false}
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'conversation' }] })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: [conversationModule] },
  );

  await expect(rendered.findByText('the conversation')).resolves.toBeInTheDocument();
});

test('it says in the conversation which places the assistant blocked and took off, below that turn', async () => {
  const cause = [{ type: 'threads.thread', id: 'conversation' }];

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      messages: [buildMockThreadMessage({ text: 'No more from the shop.', atMs: 1000 })],
    }),
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-2',
          operation: 'places.remove',
          cause,
          atMs: 3000,
          summary: {
            sentence: 'Take a place off the list',
            fields: [{ label: 'Place', value: 'sam@example.org' }],
          },
        }),
        buildMockActionRecord({
          id: 'action-1',
          operation: 'places.block',
          cause,
          atMs: 2000,
          summary: {
            sentence: 'Block a place',
            fields: [{ label: 'Place', value: 'shop.example' }],
          },
        }),
      ],
      nextAfterSeq: 2,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = renderConversation(stub, { modules: [placesModule] }).rendered;

  await rendered.findAllByRole('listitem', { name: 'place narrowed' });

  const list = within(rendered.getByRole('list', { name: 'Conversation' }));

  expect(list.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
    expect.stringContaining('No more from the shop.'),
    'Blocked shop.example',
    'Removed sam@example.org',
  ]);
});

test('it says nothing of backups on the card that retires a note', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'notebook.retire' })}
    />,
    {
      nixie: buildStubNixie({ 'kernel.actors': [] }).nixie,
      modules: [buildNotebookModule({ linkedRecords: [] })],
    },
  );

  expect(rendered.queryByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).not.toBeInTheDocument();
});

test('it keeps the program off the card that asks to run code until you open it, and shows each edit of the input, and never the result', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.result': {
      result: null,
      input: { kind: 'present', value: { program: 'print(9)' } },
    },
  });

  const user = userEvent.setup();

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <QuestionCard
        areNamesSettled
        onSettled={() => {}}
        outcome={null}
        question={buildMockQuestion({ operation: 'code.run', actionID: 'action-9' })}
      />
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [codeModule],
    },
  );

  const readsBefore = stub.calls.filter((call) => call.operation === 'kernel.result');

  await user.click(rendered.getByText('What nixie will run'));
  await rendered.findByText('print(9)');

  stub.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { program: 'print(10)' } },
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.action-edited' }),
  });

  await rendered.findByText('print(10)');

  stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-9', value: { stdout: 'ten' } },
    input: { kind: 'present', value: { program: 'print(11)' } },
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.action-settled' }),
  });

  await rendered.findByText('print(11)');

  expect(rendered.queryByRole('region', { name: 'Result' })).not.toBeInTheDocument();

  expect({
    readsBefore,
    reads: stub.calls.find((call) => call.operation === 'kernel.result')?.input,
  }).toStrictEqual({ readsBefore: [], reads: { actionID: 'action-9' } });
});

test('it offers to attach a recording in the open conversation before you save a listener key', async () => {
  const read = {
    isConnected: false,
    connectionID: null,
    provider: 'orchard',
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
  };

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'recordings.read': read,
  });

  const rendered = renderConversation(stub, { modules: [recordingsModule] }).rendered;

  const offer = await rendered.findByLabelText('Recording');

  expect(offer).toBeInTheDocument();
});

test('it keeps the thread link on a listed file when its send mark is erased', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'conversation.read-thread': {
      thread: {
        threadID: 'fern-care',
        subject: 'Fern care',
        heartbeatMinutes: null,
        membershipVersion: 1,
        participants: [],
      },
      messages: [],
      next: null,
    },
    'code.read-sent': { sent: [] },
    'files.list': {
      files: [
        {
          file: 'file-1',
          name: 'plan.csv',
          mediaType: 'text/csv',
          bytes: 2048,
          durationMs: null,
          savedAtMs: 0,
          feature: 'code',
          threadID: 'fern-run',
          madeWith: { type: 'code.run', id: 'run-1' },
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <FilesPage kind={undefined} onKind={() => {}} />
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        startTimer: timer.startTimer,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
      modules: [filesModule, codeModule, { ...threadsModule, area: 'Yap' }],
    },
  );

  await rendered.findByRole('listitem', { name: 'plan.csv' });

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await waitFor(() => {
    expect(stub.calls.some((call) => call.operation === 'code.read-sent')).toBe(true);
  });

  const markBefore = rendered.queryByText('Sent to you');

  stub.updateValue('code.read-sent', { sent: ['file-1'] });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ seq: 2, eventKind: 'code.file-sent' }),
  });

  await rendered.findByText('Sent to you');

  stub.updateValue('code.read-sent', { sent: [] });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 3,
      eventKind: 'events.erased',
      subject: { type: 'code.send', id: 'send-1' },
    }),
  });

  await waitFor(() => {
    timer.advance(burstQuietMs);

    expect(rendered.queryByText('Sent to you')).toBeNull();
  });

  const origin = await rendered.findByRole('link', { name: 'View in Yap' });

  expect(rendered.getByRole('listitem', { name: 'plan.csv' })).toHaveTextContent(
    'From “Fern care”',
  );

  expect({ href: origin.getAttribute('href'), markBefore }).toStrictEqual({
    href: '/threads/fern-care',
    markBefore: null,
  });
});

test.each<{
  readonly title: string;
  readonly page: ReactElement;
  readonly updateWords: (stub: StubNixie, words: readonly string[]) => void;
}>([
  {
    title: 'rules',
    page: <RulesPage />,
    updateWords: (stub, words) => {
      stub.updateValue(
        'rules.list',
        words.map((name) =>
          buildMockListedRule({ body: { name, ruling: 'ask' }, words: { words: 'Ask.' } }),
        ),
      );
    },
  },
  {
    title: 'instructions',
    page: <InstructionsPage />,
    updateWords: (stub, words) => {
      stub.updateValue('instructions.read', {
        prompt: 'persona',
        version: null,
        text: words.join(''),
      });
    },
  },
])('it takes what you forgot in another browser off the page of $title', async (row) => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'rules.list-standing': { mandates: [], rules: [] },
    'instructions.list': {
      prompts: [],
      selection: {
        defaultAgentID: 'bee',
        agents: [{ agentID: 'bee', name: 'Bee', threads: [] }],
      },
    },
    'instructions.versions': { versions: [] },
  });

  row.updateWords(stub, ['Tide tables']);

  const rendered = renderWithRouter(<LiveProvider onRefused={() => {}}>{row.page}</LiveProvider>, {
    nixie: {
      ...stub.nixie,
      client: { ...stub.nixie.client, follow: streams.clientFollow },
      startTimer: timer.startTimer,
    },
    modules: [rulesModule, instructionsModule],
  });

  await rendered.findAllByText(/Tide tables/u);

  row.updateWords(stub, []);

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: `${row.title}.item`, id: 'item-1' },
    }),
  });

  await waitFor(() => {
    timer.advance(burstQuietMs);

    expect(rendered.queryAllByText(/Tide tables/u)).toHaveLength(0);
  });
});

test('it forgets only the selected code output from Files and keeps the run', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'files.list': {
      files: [
        {
          file: 'file-1',
          name: 'plan.csv',
          mediaType: 'text/csv',
          bytes: 2048,
          durationMs: null,
          savedAtMs: 0,
          feature: 'code',
          threadID: 'conversation',
          madeWith: { type: 'code.run', id: 'run-1' },
        },
      ],
      next: null,
    },
    'kernel.forget': { erasedEvents: 1 },
    'code.forget': { kind: 'forgotten', erasedEvents: 1 },
  });

  const rendered = renderWithRouter(<FilesPage kind={undefined} onKind={() => {}} />, {
    nixie: stub.nixie,
    modules: [filesModule, codeModule],
  });

  const actions = await rendered.findByRole('button', { name: 'Actions for plan.csv' });

  await user.click(actions);

  expect(rendered.queryByText('Forget run')).toBeNull();

  await user.click(rendered.getByRole('menuitem', { name: 'Forget' }));
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const changes = stub.calls.filter((call) => call.clientActionID !== undefined);

  expect(changes).toStrictEqual([
    {
      operation: 'kernel.forget',
      input: { subject: { type: 'files.file', id: 'file-1' } },
      clientActionID: expect.any(String),
    },
  ]);
});

test('it keeps a tool result open when another tab forgets the run', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.result': {
      input: { kind: 'present', value: {} },
      result: {
        kind: 'done',
        actionID: 'action-1',
        value: { kind: 'ran', run: 'run-1', stdout: 'Nine pots.' },
        sources: [{ type: 'code.run', id: 'run-1' }],
      },
    },
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <ForgottenRuns>
        <ActionContents actionID="action-1" shows="input-and-result" />
      </ForgottenRuns>
    </LiveProvider>,
    {
      modules: [codeModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  await rendered.findByRole('button', { name: 'Forget run' });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'code.run', id: 'run-1' },
    }),
  });

  await rendered.findByText('Run forgotten.');

  expect(rendered.getByText(/Nine pots/u)).toBeVisible();
  expect(rendered.queryByRole('button', { name: 'Forget run' })).toBeNull();
});

test.each([
  {
    title: 'when you forget it',
    result: {
      kind: 'done' as const,
      actionID: 'forget-1',
      value: { kind: 'forgotten', erasedEvents: 1 },
    },
  },
  {
    title: 'when the run is already gone',
    result: {
      kind: 'refused' as const,
      actionID: 'forget-1',
      refusal: { kind: 'not-found' },
      sentence: 'There is no such run.',
    },
  },
])('it stops offering to forget a run from the tool result $title', async (row) => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.result': {
      input: { kind: 'present', value: {} },
      result: {
        kind: 'done',
        actionID: 'action-1',
        value: { kind: 'ran', run: 'run-1', stdout: 'Nine pots.' },
        sources: [
          { type: 'code.run', id: 'another-run' },
          { type: 'code.run', id: 'run-1' },
        ],
      },
    },
  });

  stub.updateResult('code.forget', row.result);

  const actionID = 'action-1';

  const ReopenableResult = (): ReactElement => {
    const [key, setKey] = useState(0);

    return (
      <>
        <button
          type="button"
          onClick={() => {
            setKey(key + 1);
          }}
        >
          Reopen
        </button>
        <ActionContents key={key} actionID={actionID} shows="input-and-result" offersForget />
      </>
    );
  };

  const rendered = render(<ReopenableResult />, { nixie: stub.nixie, modules: [codeModule] });

  const button = await rendered.findByRole('button', { name: 'Forget run' });

  await user.click(button);

  expect(rendered.getByRole('dialog', { name: 'Forget run?' })).toHaveTextContent(
    'Saved files and tool results stay.',
  );

  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('Run forgotten.');
  await user.click(rendered.getByRole('button', { name: 'Reopen' }));
  await rendered.findByText('Run forgotten.');

  expect(rendered.queryByRole('button', { name: 'Forget run' })).toBeNull();
  expect(rendered.getByText(/Nine pots/u)).toBeVisible();

  expect(stub.calls.filter((call) => call.clientActionID !== undefined)).toStrictEqual([
    { operation: 'code.forget', input: { run: 'run-1' }, clientActionID: expect.any(String) },
  ]);
});

test('it says on an open card that its place is blocked now, and stops offering to mark it known, once you block it', async () => {
  const streams = buildLiveStreams();
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.questions': [
      buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows web.fetch',
            credits: [],
            detail: {
              answerTakes: 'none',
              offers: [
                {
                  label: 'Mark harbour.example known',
                  operation: 'places.mark',
                  input: { places: [{ place: 'harbour.example' }] },
                },
              ],
            },
          },
          sendID: null,
        },
      }),
    ],
    'places.list': { places: [], total: 0, nextAfter: null },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [placesModule],
    },
  );

  const line = await rendered.findByRole('button', { name: 'Water the tomato bed' });

  await user.click(line);

  const offer = await rendered.findByRole('button', { name: 'Mark harbour.example known' });

  await waitFor(() => {
    expect(offer).toBeEnabled();
  });

  stub.updateValue('places.list', {
    places: [
      {
        placeID: 'place-1',
        place: 'harbour.example',
        kind: 'site',
        level: 'blocked',
        name: null,
        addedAtMs: 1_800_000_000_000,
      },
    ],
    total: 1,
    nextAfter: null,
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'places.added' }),
  });

  const warning = await rendered.findByRole('alert');

  expect(warning).toHaveTextContent(
    'harbour.example is blocked now. If you approve this, nixie still goes ahead this once.',
  );

  expect(offer).not.toBeInTheDocument();
  expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();

  // the closed card can still be approved with others
  await user.click(line);

  expect(rendered.getByRole('alert')).toBe(warning);
});

test('it takes no approval of a card until it knows how the place it offers to mark known stands', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.questions': [
      buildMockQuestion({
        reason: {
          kind: 'ruling',
          reason: {
            text: 'no rule allows web.fetch',
            credits: [],
            detail: {
              offers: [
                {
                  label: 'Mark harbour.example known',
                  operation: 'places.mark',
                  input: { places: [{ place: 'harbour.example' }] },
                },
              ],
            },
          },
          sendID: null,
        },
      }),
    ],
    'places.list': { places: [], total: 0, nextAfter: null },
  });

  const gate = stub.hold('places.list');

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: stub.nixie,
    modules: [placesModule],
  });

  const line = await rendered.findByRole('button', { name: 'Water the tomato bed' });

  await user.click(line);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await waitFor(() => {
    expect(stub.calls.map((call) => call.operation)).toContain('places.list');
  });

  const isOffBefore = approve.hasAttribute('disabled');

  gate.resolve();

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  expect(isOffBefore).toBeTrue();
});

test('it reads only the newest turns once after a burst during a read', async () => {
  const startMs = 1_800_000_000_000;
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'agent.turns': [],
    'agent.transcript': [],
    'kernel.questions': [],
    'kernel.actors': [],
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  stub.updateValueByInput('conversation.read-thread', (input) => {
    const page =
      isRecord(input) && 'beforeMessageID' in input
        ? {
            messages: [
              buildMockThreadMessage({
                messageID: 'old-0',
                atMs: startMs - 5000,
                text: 'The first word',
              }),
            ],
          }
        : {
            messages: Array.from({ length: 100 }, (_, index) =>
              buildMockThreadMessage({ messageID: `new-${index}`, atMs: startMs + index }),
            ),
            next: 'new-0',
          };

    return buildMockThreadRead(page);
  });

  const page = renderConversation(
    { ...stub, nixie: { ...stub.nixie, startTimer: timer.startTimer } },
    {
      linkedMessageID: 'old-0',
    },
  );

  await page.rendered.findByText('The first word');

  const reads = () =>
    stub.calls.filter((call) => call.operation === 'agent.turns').map((call) => call.input);

  await waitFor(() => {
    expect(reads()).toHaveLength(2);
  });

  const activity = () => stub.calls.filter((call) => call.operation === 'kernel.activity');
  const before = activity().length;
  const turns = stub.hold('agent.turns');

  page.open();

  await waitFor(() => {
    expect(reads()).toHaveLength(4);
  });

  for (let seq = 2; seq < 12; seq += 1) {
    page.tell(
      buildMockWireEvent({
        seq,
        eventKind: 'agent.tool-use-ended',
        subject: { type: 'agent.thread', id: 'conversation' },
      }),
    );
  }

  page.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-2' });

  page.preview({
    kind: 'text-delta',
    threadID: 'conversation',
    turnID: 'turn-2',
    messageID: 'msg-checking',
    text: 'Checking the soil',
  });

  await page.rendered.findByText('Checking the soil');

  timer.advance(2000);

  const held = reads().length;

  turns.resolve();

  await waitFor(() => {
    timer.advance(1000);

    expect(reads()).toHaveLength(5);
  });

  const refreshed = activity()
    .slice(before)
    .map((call) => call.input);

  expect(refreshed.filter((input) => isRecord(input) && 'query' in input)).toHaveLength(1);
  expect(refreshed.filter((input) => isRecord(input) && 'about' in input)).toHaveLength(0);

  expect({ held, trailing: reads().slice(4) }).toStrictEqual({
    held: 4,
    trailing: [{ threadID: 'conversation', sinceMs: startMs }],
  });
});

test('it previews pending approvals, scheduled threads and triggers when you retire an agent', async () => {
  const stub = buildStubNixie({});
  const user = userEvent.setup();

  const collectPresses = () =>
    stub.calls
      .filter((call) => call.clientActionID !== undefined)
      .map((call) => ({ operation: call.operation, input: call.input }));

  const agent = {
    agentID: 'agent-two',
    name: 'Plover',
    state: 'active',

    model: null,
    memory: false,
    tools: [],
    pendingApprovals: [
      { operation: 'notebook.forget', shortID: 'ask_4h7c' },
      { operation: 'garden.water', shortID: 'ask_9w2k' },
    ],
  } as const;

  stub.updateValue('kernel.questions', [
    buildMockQuestion({
      operation: 'notebook.forget',
      shortID: 'ask_4h7c',
      description: {
        kind: 'drawn',
        value: { sentence: 'Forget the note “Spare key”', fields: [] },
        version: 'version-1',
      },
    }),
  ]);

  stub.updateValue('agents.list', { agents: [agent], defaultAgentID: null });

  stub.updateValue('conversation.list-schedules', {
    items: [
      {
        scheduleID: 'schedule-trays',
        agentID: 'agent-two',
        message: 'Check the drying trays.',
        when: { at: 1_800_000_000_000 },
        timing: 'Tomorrow',
        author: { kind: 'user' },
        setBy: { kind: 'user' },
        originThreadID: null,
        nextAtMs: 1_800_000_000_000,
        state: 'scheduled',
        reason: null,
      },
    ],
    next: null,
  });

  stub.updateValue('threads.list-waits', [
    {
      triggerID: 'trigger-own',
      threadID: 'conversation',
      on: 'time.at',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Turn the compost.',
      agentID: 'agent-two',
      setBy: 'Robin',
      waitsFor: 'the kiln time',
      nextAt: null,
    },
    {
      triggerID: 'trigger-thread',
      threadID: 'conversation',
      on: 'time.at',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Water the beans.',
      agentID: null,
      setBy: 'Robin',
      waitsFor: 'the kiln time',
      nextAt: null,
    },
    {
      triggerID: 'trigger-other',
      threadID: 'conversation',
      on: 'time.at',
      match: {},
      windowMinutes: 0,
      until: null,
      setAtMs: 0,
      lastWakeAtMs: null,
      canFire: true,
      broken: null,
      note: 'Sand the edges.',
      agentID: 'agent-one',
      setBy: 'Robin',
      waitsFor: 'the kiln time',
      nextAt: null,
    },
  ]);

  stub.updateValueByInput('agents.retire', () => {
    stub.updateValue('agents.list', {
      agents: [{ ...agent, state: 'retired' }],
      defaultAgentID: null,
    });

    return { agentID: 'agent-two', stoppedTriggers: [] };
  });

  const rendered = renderWithRouter(<AgentsPage />, {
    nixie: stub.nixie,
    modules: [scheduledThreadsModule, triggersModule],
  });

  const actions = await rendered.findByRole('button', { name: 'Actions for Plover' });

  await user.click(actions);
  await user.click(rendered.getByRole('menuitem', { name: 'Retire' }));

  const confirmation = within(rendered.getByRole('dialog', { name: 'Retire Plover?' }));

  await confirmation.findByText('Forget the note “Spare key”');

  const withdrawn = confirmation.getByRole('list', { name: 'Approvals to withdraw' });

  expect(
    within(withdrawn)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual(['Forget the note “Spare key”', 'garden.water (ask_9w2k)']);

  expect(collectPresses()).toStrictEqual([]);

  await confirmation.findByText('Check the drying trays.');

  const triggers = await confirmation.findByRole('list', { name: 'Triggers to stop' });

  expect(triggers.textContent).toBe('Turn the compost.');

  await user.click(confirmation.getByRole('button', { name: 'Retire agent' }));

  const retired = await rendered.findByText('Retired', { exact: true });

  expect(retired).toBeInTheDocument();

  expect(collectPresses()).toStrictEqual([
    { operation: 'agents.retire', input: { agentID: 'agent-two' } },
  ]);
});

test('it finds a linked held schedule across pages and cancels that schedule', async () => {
  const stub = buildStubNixie({
    'agents.list': {
      agents: [{ agentID: 'agent-1', name: 'Finch', state: 'active' }],
      defaultAgentID: 'agent-1',
    },
    'conversation.cancel-schedule': { scheduleID: 'sch_reef' },
  });

  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/threads/scheduled?schedule=sch_reef'] }),
    routeTree: root.addChildren(scheduledThreadsModule.routes?.(root) ?? []),
  });

  const user = userEvent.setup();

  const schedule: OutputOf<'conversation.list-schedules'>['items'][number] = {
    scheduleID: 'sch_reef',
    message: 'Check the reef survey.',
    agentID: 'agent-1',
    author: { kind: 'agent', agentID: 'agent-1' },
    setBy: { kind: 'user' },
    originThreadID: 'conversation',
    when: { at: Date.parse('2032-04-20T09:00:00Z') },
    timing: 'Once on Tuesday at 09:00 (UTC)',
    nextAtMs: null,
    state: 'held',
    reason: 'Finch is unavailable.',
  };

  stub.updateValueByInput('conversation.list-schedules', (input) =>
    pickField(input, 'cursor') === '35'
      ? { items: [schedule], next: null }
      : { items: [], next: '35' },
  );

  const page = render(<RouterProvider router={router} />, {
    nixie: stub.nixie,
    modules: [agentsModule, scheduledThreadsModule],
  });

  const button = await page.findByRole('button', {
    name: 'Schedule actions for Check the reef survey.',
  });

  const row = page.getByRole('listitem');

  await waitFor(() => {
    expect(row).toHaveFocus();
  });

  const source = within(row).getByRole('link', { name: 'Source' });

  const details = await within(row).findByText('You scheduled this for Finch.');

  const author = within(row).getByText('Written by Finch.');

  stub.updateValueByInput('conversation.list-schedules', (input) =>
    pickField(input, 'cursor') === '35'
      ? { items: [{ ...schedule, state: 'cancelled', reason: null }], next: null }
      : { items: [], next: '35' },
  );

  await user.click(button);
  await user.click(page.getByRole('menuitem', { name: 'Cancel schedule' }));
  await user.click(page.getByRole('button', { name: 'Cancel schedule' }));
  await page.findByText('Nothing scheduled.');
  await user.click(page.getByRole('checkbox', { name: 'Show all' }));
  await page.findByText('Cancelled');

  expect({
    source: source.getAttribute('href'),
    details: details.textContent,
    author: author.textContent,
    changes: stub.calls.filter((call) => call.clientActionID !== undefined),
  }).toStrictEqual({
    source: '/',
    details: 'You scheduled this for Finch.',
    author: 'Written by Finch.',
    changes: [
      {
        operation: 'conversation.cancel-schedule',
        clientActionID: expect.any(String),
        input: { scheduleID: 'sch_reef' },
      },
    ],
  });
});
