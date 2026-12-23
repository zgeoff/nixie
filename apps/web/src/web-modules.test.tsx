import { expect, test } from 'bun:test';
import { readOperationNames } from '@heynixie/contract/test-utils';
import { userEvent } from '@testing-library/user-event';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from './system/forget/constants.ts';
import { LiveProvider } from './system/live/live-provider.tsx';
import type { CardOutcome } from './system/questions/pick-question-cards.ts';
import { QuestionCard } from './system/questions/question-card.tsx';
import { buildLiveStreams } from './system/test-utils/build-live-streams.ts';
import { buildMockQuestion } from './system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from './system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from './system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from './system/test-utils/render-with-router.tsx';
import { render } from './system/test-utils/render.tsx';
import { webModules } from './web-modules.ts';

test('it lists every operation that erases your text, so its card says older backups keep it', async () => {
  const names = await readOperationNames();

  const listed = new Set<string>(webModules.flatMap((module) => module.erasingOperations ?? []));

  // the kernel's own forget belongs to no feature
  const missing = names
    .filter((name) => name.endsWith('.forget') && name !== 'kernel.forget' && !listed.has(name))
    .map(
      (name) =>
        `add ${name} to erasingOperations in the web module of its feature, under apps/web/src/features/`,
    );

  expect(missing).toStrictEqual([]);
});

test('it says older backups keep a note on the card that forgets it', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'notebook.forget' })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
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
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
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
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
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
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
  );

  expect(rendered.queryByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).not.toBeInTheDocument();
});

test('it says nothing of backups when approving a forget changes nothing', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        operation: 'notebook.forget',
        description: {
          kind: 'drawn',
          value: { sentence: 'Forget a note', fields: [], approvingChangesNothing: true },
          version: 'version-1',
        },
      })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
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
      modules: webModules,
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
