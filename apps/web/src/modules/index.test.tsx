import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { FilesPage } from '../features/files/files-page.tsx';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from '../system/forget/constants.ts';
import { LiveProvider } from '../system/live/live-provider.tsx';
import type { CardOutcome } from '../system/questions/pick-question-cards.ts';
import { QuestionCard } from '../system/questions/question-card.tsx';
import { buildLiveStreams } from '../system/test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../system/test-utils/render-with-router.tsx';
import { render } from '../system/test-utils/render.tsx';
import { UnsentProvider } from '../system/unsent/unsent-provider.tsx';
import {
  buildConversationModule,
  codeModule,
  filesModule,
  notebookModule,
  recordingsModule,
  useCanListen,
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
      modules: [buildConversationModule({ useCanListen: () => false })],
    },
  );

  await expect(
    rendered.findByText(/It came from the conversation\./u),
  ).resolves.toBeInTheDocument();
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
      modules: [codeModule],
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
  };

  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'recordings.read': read,
  });

  const conversation = buildConversationModule({ useCanListen });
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

test('it says that the whole code run goes before you forget its file, then forgets the run', async () => {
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
    'code.forget': { kind: 'forgotten', files: 1, erasedEvents: 3, erasedResults: 1 },
  });

  const rendered = renderWithRouter(<FilesPage />, {
    nixie: stub.nixie,
    modules: [filesModule, codeModule],
  });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await rendered.findByText(/nixie forgets the whole run/u);
  await user.click(rendered.getByRole('button', { name: 'Forget for good' }));

  const changes = stub.calls.filter((call) => call.clientActionID !== undefined);

  expect(changes).toStrictEqual([
    { operation: 'code.forget', input: { run: 'run-1' }, clientActionID: expect.any(String) },
  ]);
});
