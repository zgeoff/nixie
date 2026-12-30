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
import { ForgottenRuns } from '../features/code/forgotten-runs.tsx';
import { Conversation } from '../features/conversation/conversation.tsx';
import { OutboxProvider } from '../features/conversation/outbox-provider.tsx';
import { buildMockMessage } from '../features/conversation/test-utils/build-mock-message.ts';
import { renderConversation } from '../features/conversation/test-utils/render-conversation.tsx';
import { FilesPage } from '../features/files/files-page.tsx';
import { InstructionsPage } from '../features/instructions/instructions-page.tsx';
import { MomentPage } from '../features/moments/moment-page.tsx';
import { buildMockMomentRead } from '../features/moments/test-utils/build-mock-moment-read.ts';
import { RemindersPage } from '../features/reminders/reminders-page.tsx';
import { RulesPage } from '../features/rules/rules-page.tsx';
import { buildMockListedRule } from '../features/rules/test-utils/build-mock-listed-rule.ts';
import { TasksPage } from '../features/tasks/tasks-page.tsx';
import { buildMockTask } from '../features/tasks/test-utils/build-mock-task.ts';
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
import { renderWithRouter } from '../system/test-utils/render-with-router.tsx';
import { render } from '../system/test-utils/render.tsx';
import { UnsentProvider } from '../system/unsent/unsent-provider.tsx';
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
  placesModule,
  recordingsModule,
  remindersModule,
  rulesModule,
  scheduledThreadsModule,
  screensModule,
  tasksModule,
  textsModule,
  threadsModule,
} from './index.ts';

test.each([
  { subject: 'computer.desktop', reads: [] },
  { subject: 'agent.thread', reads: ['agent.turns'] },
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
  const wallet = buildWalletModule({ cardsPage: '/cards', linkPayer: () => null });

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

test('it forgets a task message in a moment even when the conversation is installed', async () => {
  const user = userEvent.setup();
  const memory = { module: 'memory', type: 'memory.item', to: '/memory' };

  const stub = buildStubNixie({
    'kernel.actors': [],
    'moments.read': buildMockMomentRead({ threadID: 'tasks/task-1' }),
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

  await user.click(within(row).getByRole('button', { name: 'Forget' }));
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
    'conversation.read': [buildMockMessage({ text: 'No more from the shop.', atMs: 1000 })],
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

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    { nixie: stub.nixie, modules: [conversationModule, placesModule] },
  );

  await rendered.findAllByRole('listitem', { name: 'place narrowed' });

  const list = within(rendered.getByRole('list', { name: 'Conversation' }));

  expect(list.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
    expect.stringContaining('No more from the shop.'),
    'Lowered shop.example to blocked',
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
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
  };

  const stub = buildStubNixie({
    'conversation.read': [],
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'recordings.read': read,
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      nixie: stub.nixie,
      modules: [conversationModule, recordingsModule],
    },
  );

  const offer = await rendered.findByLabelText('Recording');

  expect(offer).toBeInTheDocument();
});

test('it refreshes the task label and send mark independently on a listed file', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'tasks.list': { tasks: [buildMockTask()], otherWork: [] },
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
          threadID: 'tasks/task-1/run-1',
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
      modules: [filesModule, codeModule, tasksModule],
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

  await rendered.findByText('From the task “Water the ferns”');

  stub.updateValue('tasks.list', { tasks: [], otherWork: [] });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 4,
      eventKind: 'events.erased',
      subject: { type: 'tasks.task', id: 'task-1' },
    }),
  });

  await waitFor(() => {
    timer.advance(burstQuietMs);

    expect(rendered.getByText('From a task that was since forgotten')).toBeVisible();
  });

  expect(rendered.queryByText('From the task “Water the ferns”')).toBeNull();
  expect(markBefore).toBeNull();
});

test.each<{
  readonly title: string;
  readonly page: ReactElement;
  readonly updateWords: (stub: StubNixie, words: readonly string[]) => void;
}>([
  {
    title: 'tasks',
    page: <TasksPage onState={() => {}} state={undefined} />,
    updateWords: (stub, words) => {
      stub.updateValue('tasks.list', {
        otherWork: [],
        tasks: words.map((name) => buildMockTask({ name })),
      });
    },
  },
  {
    title: 'reminders',
    page: <RemindersPage />,
    updateWords: (stub, words) => {
      stub.updateValue('reminders.list', {
        reminders: words.map((name) => ({
          reminderID: 'reminder-1',
          name,
          note: '',
          timing: 'every Friday at 08:00 (Europe/Lisbon)',
          state: 'scheduled',
          nextAtMs: null,
          cameAtMs: [],
        })),
        next: null,
      });
    },
  },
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
    'tasks.read-wake-limit': { times: 20, isDamaged: false },
    'rules.list-standing': { mandates: [], rules: [] },
    'instructions.list': { prompts: [] },
    'instructions.versions': { versions: [] },
  });

  row.updateWords(stub, ['Tide tables']);

  const rendered = renderWithRouter(<LiveProvider onRefused={() => {}}>{row.page}</LiveProvider>, {
    nixie: {
      ...stub.nixie,
      client: { ...stub.nixie.client, follow: streams.clientFollow },
      startTimer: timer.startTimer,
    },
    modules: [tasksModule, remindersModule, rulesModule, instructionsModule],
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

test.each([
  {
    button: 'Forget',
    operation: 'kernel.forget',
    input: { subject: { type: 'files.file', id: 'file-1' } },
  },
  { button: 'Forget run', operation: 'code.forget', input: { run: 'run-1' } },
])('it uses only $operation when you press $button on a code output', async (row) => {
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

  const forget = await rendered.findByRole('button', { name: row.button });

  await user.click(forget);
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  if (row.operation === 'code.forget') {
    await waitFor(() => {
      expect(rendered.queryByRole('button', { name: 'Forget run' })).toBeNull();
    });

    expect(rendered.getByRole('listitem', { name: 'plan.csv' })).toBeVisible();
  }

  const changes = stub.calls.filter((call) => call.clientActionID !== undefined);

  expect(changes).toStrictEqual([
    {
      operation: row.operation,
      input: row.input,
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

  expect(rendered.getByRole('group', { name: 'Forget run' })).toHaveTextContent(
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

test('it reads only the newest turns and the notices once after a burst during a read', async () => {
  const startMs = 1_800_000_000_000;
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'tasks.notices': { notices: [] },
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

  stub.updateValueByInput('conversation.read', (input) =>
    isRecord(input) && input['newest'] === true
      ? Array.from({ length: 100 }, (_, index) =>
          buildMockMessage({ messageID: `new-${index}`, atMs: startMs + index }),
        )
      : [buildMockMessage({ messageID: 'old-0', atMs: startMs - 5000, text: 'The first word' })],
  );

  const page = renderConversation(
    { ...stub, nixie: { ...stub.nixie, startTimer: timer.startTimer } },
    {
      linkedMessageID: 'old-0',
      modules: [tasksModule],
    },
  );

  await page.rendered.findByText('The first word');

  const reads = () =>
    stub.calls
      .filter((call) => call.operation === 'agent.turns' || call.operation === 'tasks.notices')
      .map((call) => call.input);

  await waitFor(() => {
    expect(reads()).toHaveLength(3);
  });

  const activity = () => stub.calls.filter((call) => call.operation === 'kernel.activity');
  const before = activity().length;
  const turns = stub.hold('agent.turns');
  const notices = stub.hold('tasks.notices');

  page.open();

  await waitFor(() => {
    expect(reads()).toHaveLength(6);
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
    text: 'Checking the soil',
  });

  await page.rendered.findByText('Checking the soil');

  timer.advance(2000);

  const held = reads().length;

  turns.resolve();
  notices.resolve();

  await waitFor(() => {
    timer.advance(1000);

    expect(reads()).toHaveLength(8);
  });

  const refreshed = activity()
    .slice(before)
    .map((call) => call.input);

  expect(refreshed.filter((input) => isRecord(input) && 'query' in input)).toHaveLength(1);
  expect(refreshed.filter((input) => isRecord(input) && 'about' in input)).toHaveLength(1);

  expect({ held, trailing: reads().slice(6) }).toStrictEqual({
    held: 6,
    trailing: expect.toIncludeSameMembers([
      { threadID: 'conversation', sinceMs: startMs },
      { limit: 100 },
    ]),
  });
});

test('it previews pending approvals and scheduled threads when you retire an agent', async () => {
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
    isOriginal: false,
    model: null,
    memory: false,
    tools: [],
    pendingApprovals: [{ operation: 'notebook.forget', shortID: 'ask_4h7c' }],
  } as const;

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

  stub.updateValueByInput('agents.retire', () => {
    stub.updateValue('agents.list', {
      agents: [{ ...agent, state: 'retired' }],
      defaultAgentID: null,
    });

    return { agentID: 'agent-two' };
  });

  const rendered = renderWithRouter(<AgentsPage />, {
    nixie: stub.nixie,
    modules: [remindersModule, scheduledThreadsModule],
  });

  const retire = await rendered.findByRole('button', { name: 'Retire Plover' });

  await user.click(retire);

  const confirmation = within(rendered.getByRole('group', { name: 'Retire Plover' }));

  expect(confirmation.getByRole('list', { name: 'Approvals to withdraw' })).toHaveTextContent(
    'notebook.forget (ask_4h7c)',
  );

  expect(collectPresses()).toStrictEqual([]);

  await confirmation.findByText('Check the drying trays.');

  expect(confirmation.queryByRole('list', { name: 'Reminders to cancel' })).toBeNull();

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
      agents: [{ agentID: 'agent-1', name: 'Finch', state: 'active', isOriginal: true }],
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

  const button = await page.findByRole('button', { name: 'Cancel schedule' });

  const row = page.getByRole('listitem');

  await waitFor(() => {
    expect(row).toHaveFocus();
  });

  const source = within(row).getByRole('link', { name: 'Opening message source' });

  const details = await within(row).findByText('Opens for Finch · Written by Finch · Set by You');

  stub.updateValueByInput('conversation.list-schedules', (input) =>
    pickField(input, 'cursor') === '35'
      ? { items: [{ ...schedule, state: 'cancelled', reason: null }], next: null }
      : { items: [], next: '35' },
  );

  await user.click(button);
  await page.findByText(/^Cancelled ·/u);

  expect({
    source: source.getAttribute('href'),
    details: details.textContent,
    changes: stub.calls.filter((call) => call.clientActionID !== undefined),
  }).toStrictEqual({
    source: '/',
    details: 'Opens for Finch · Written by Finch · Set by You',
    changes: [
      {
        operation: 'conversation.cancel-schedule',
        clientActionID: expect.any(String),
        input: { scheduleID: 'sch_reef' },
      },
    ],
  });
});

test('it tells you why a reminder is held and lets you cancel it', async () => {
  const stub = buildStubNixie({
    'reminders.list': {
      reminders: [
        {
          reminderID: 'reminder-1',
          name: 'Glaze',
          note: 'Check the glaze samples.',
          timing: 'every Friday at 08:00 (Europe/Lisbon)',
          state: 'held',
          heldReason: 'The thread is unavailable.',
          threadID: 'thread-1',
          nextAtMs: null,
          cameAtMs: [],
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(<RemindersPage />, {
    nixie: stub.nixie,
    modules: [remindersModule, threadsModule],
  });

  const row = await rendered.findByRole('listitem', { name: 'Glaze' });

  expect({
    thread: within(row).getByRole('link', { name: 'Open thread' }).getAttribute('href'),
    text: row.textContent,
    canCancel: !within(row).getByRole<HTMLButtonElement>('button', { name: 'Cancel' }).disabled,
  }).toStrictEqual({
    thread: '/threads/thread-1',
    text: expect.stringContaining('Held · The thread is unavailable.'),
    canCancel: true,
  });
});
