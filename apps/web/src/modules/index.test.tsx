import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isMatching } from 'ts-pattern';
import { ActivityPage } from '../system/activity/activity-page.tsx';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../system/forget/constants.ts';
import { LiveProvider } from '../system/live/live-provider.tsx';
import type { CardOutcome } from '../system/questions/pick-question-cards.ts';
import { QuestionCard } from '../system/questions/question-card.tsx';
import { buildLiveStreams } from '../system/test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../system/test-utils/render-with-router.tsx';
import { render } from '../system/test-utils/render.tsx';
import { UnsentProvider } from '../system/unsent/unsent-provider.tsx';
import {
  buildConversationModule,
  filesModule,
  notebookModule,
  recordingsModule,
  useTakesRecordings,
} from './index.ts';

test('it says older backups keep a note on the card that forgets it', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'notebook.forget' })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: [notebookModule] },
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
])('it takes the words nixie erased off the card $title', async (row) => {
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
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: [notebookModule] },
  );

  await expect(rendered.findByText('Forget note')).resolves.toBeInTheDocument();

  expect(rendered.queryByText(/Shed keys/u)).toBeNull();
});

test('it forgets a private code run whole once you open its result again, after you opened it too early', async () => {
  const streams = buildLiveStreams();
  const run = { type: 'code.run', id: 'run-1' };

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-1',
          operation: 'code.run',
          summary: { sentence: 'Run a program', fields: [] },
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': { result: null, input: { kind: 'private' }, card: null },
    'files.list': {
      files: [
        {
          file: 'file-1',
          name: 'herons.csv',
          mediaType: 'text/csv',
          bytes: 9,
          durationMs: null,
          savedAtMs: 0,
          feature: 'code',
          threadID: null,
          madeWith: run,
        },
      ],
      next: null,
    },
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage actionID={null} />
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [filesModule],
    },
  );

  const opener = await rendered.findByRole('button', { name: /^Run a program/u });

  await user.click(opener);

  const early = await rendered.findByRole('button', { name: 'Show private' });

  await user.click(early);
  await rendered.findByRole('button', { name: 'Hide private' });

  stub.updateValue('kernel.result', {
    result: { kind: 'failed', actionID: 'action-1', reason: 'it is private', isPrivate: true },
    input: { kind: 'private' },
    card: null,
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.action-settled' }),
  });

  // the words from before the end close by themselves
  const show = await rendered.findByRole('button', { name: 'Show private' });

  expect(rendered.queryByText('This has not finished.')).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Forget' }));
  await rendered.findByText(/The result of this run is private/u);

  stub.updateValue('kernel.result', {
    result: {
      kind: 'done',
      actionID: 'action-1',
      value: { kind: 'ran', run: run.id },
      isPrivate: true,
    },
    input: { kind: 'present', value: { program: 'cat note.md' } },
    card: null,
  });

  await user.click(show);
  await rendered.findByText('herons.csv');
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  await waitFor(() => {
    expect(stub.calls.find((call) => call.operation === 'code.forget')?.input).toStrictEqual({
      run: 'run-1',
    });
  });

  // nixie notes each opening, so only your two presses may open the words
  expect(
    stub.calls.filter(
      (call) => call.operation === 'kernel.result' && isMatching({ showPrivate: true }, call.input),
    ),
  ).toBeArrayOfSize(2);
});

test('it says that a question came from the conversation by name', async () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled={false}
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'conversation' }] })}
    />,
    {
      nixie: buildStubNixie({ 'kernel.actors': [] }).nixie,
      modules: [buildConversationModule({ useTakesRecordings: () => false })],
    },
  );

  await expect(rendered.findByText('the conversation')).resolves.toBeInTheDocument();
});

test('it says nothing of backups on the card that retires a note', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'notebook.retire' })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: [notebookModule] },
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
      card: null,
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
      modules: [filesModule],
    },
  );

  const readsBefore = stub.calls.filter((call) => call.operation === 'kernel.result');

  await user.click(rendered.getByText('What nixie will run'));
  await rendered.findByText('print(9)');

  stub.updateValue('kernel.result', {
    result: null,
    input: { kind: 'present', value: { program: 'print(10)' } },
    card: null,
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.action-edited' }),
  });

  await rendered.findByText('print(10)');

  stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-9', value: { stdout: 'ten' } },
    input: { kind: 'present', value: { program: 'print(11)' } },
    card: null,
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

test('it offers to attach a recording in the open conversation once you save a key, and takes the offer back with the key', async () => {
  const streams = buildLiveStreams();

  const read = {
    isConnected: false,
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
    leastDollarsPerQuestion: 0.009,
  };

  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'recordings.read': read,
  });

  const conversation = buildConversationModule({ useTakesRecordings });
  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ['/'] }),
    routeTree: root.addChildren([...(conversation.routes?.(root) ?? [])]),
  });

  const Provider = conversation.Provider ?? (() => null);

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <Provider onSignedOut={() => {}}>
          <RouterProvider router={router} />
        </Provider>
      </UnsentProvider>
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [conversation, recordingsModule],
    },
  );

  await rendered.findByLabelText('Photos');

  const offerBefore = rendered.queryByLabelText('Recording');

  stub.updateValue('recordings.read', { ...read, isConnected: true });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'recordings.connected' }),
  });

  const offer = await rendered.findByLabelText('Recording');

  stub.updateValue('recordings.read', read);

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'recordings.disconnected' }),
  });

  await waitFor(() => {
    expect(offer).not.toBeInTheDocument();
  });

  expect(offerBefore).toBeNull();
});
