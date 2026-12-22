import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { QuestionsPage } from './questions-page.tsx';

function setupTest() {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
  });

  return {
    stub,
    nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    user: userEvent.setup(),
    pushEvent: (eventKind: string) => {
      streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ eventKind }) });
    },
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),
  };
}

test('it keeps a card above the next one once you answer it', async () => {
  const ctx = setupTest();

  const first = buildMockQuestion({
    id: 'question-1',
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the tomato bed', fields: [] },
      version: 'version-1',
    },
  });

  const second = buildMockQuestion({
    id: 'question-2',
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the bean bed', fields: [] },
      version: 'version-1',
    },
  });

  ctx.stub.updateValue('kernel.questions', [first, second]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const [approve] = await rendered.findAllByRole('button', { name: 'Water' });

  invariant(approve !== undefined, 'the first card has an approve button');

  ctx.stub.updateValue('kernel.questions', [second]);

  await ctx.user.click(approve);
  await rendered.findByText('Approved. nixie ran it.');

  expect(rendered.getAllByRole('region').map((card) => card.textContent)).toStrictEqual([
    expect.stringMatching(/^Water the tomato bed.*Approved\. nixie ran it\.$/u),
    expect.stringMatching(/^Water the bean bed/u),
  ]);
});

test('it answers the second question with a press on the place of its card after the first is answered elsewhere', async () => {
  const ctx = setupTest();
  const first = buildMockQuestion({ id: 'question-1' });
  const second = buildMockQuestion({ id: 'question-2' });
  const third = buildMockQuestion({ id: 'question-3' });

  ctx.stub.updateValue('kernel.questions', [first, second, third]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findAllByRole('button', { name: 'Water' });

  ctx.stub.updateValue('kernel.questions', [second, third]);
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    expect(rendered.getAllByRole('button', { name: 'Water' })).toHaveLength(2);
  });

  const [, card] = rendered.getAllByRole('region');

  invariant(card !== undefined, 'the second card is there');

  await ctx.user.click(within(card).getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' },
  ]);
});

test('it keeps the card of a question that ended elsewhere, with no buttons and where to see how', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('button', { name: 'Water' });

  ctx.stub.updateValue('kernel.questions', []);
  ctx.pushEvent('kernel.question-withdrawn');

  const ended = await rendered.findByRole('status');

  expect({
    words: ended.textContent,
    link: within(ended).getByRole('link').getAttribute('href'),
    buttons: rendered.queryAllByRole('button'),
  }).toStrictEqual({
    words:
      'This no longer waits: it was answered elsewhere, withdrawn, or it expired. Activity shows which.',
    link: '/activity',
    buttons: [],
  });
});

test('it sends the version the card first showed after an unseen change, then the new one once nixie says stale', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  ctx.stub.updateValue('kernel.answer', {
    kind: 'stale',
    current: { sentence: 'Water every bed', fields: [] },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('button', { name: 'Water' });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      description: {
        kind: 'drawn',
        value: { sentence: 'Water every bed', fields: [] },
        version: 'version-2',
      },
    }),
  ]);

  ctx.pushEvent('kernel.question-redrawn');

  await rendered.findByText('Water every bed');
  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(2);
  });

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-2' },
  ]);
});

test('it names no ending while the reply to your answer is still to come', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.answer');

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await ctx.user.click(approve);

  const added = buildMockQuestion({
    id: 'question-2',
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the bean bed', fields: [] },
      version: 'version-1',
    },
  });

  ctx.stub.updateValue('kernel.questions', [added]);
  ctx.pushEvent('kernel.question-answered');

  await rendered.findByText('Water the bean bed');

  const early = rendered.queryByRole('status');

  gate.resolve();

  const ended = await rendered.findByRole('status');

  expect({ early, ended: ended.textContent }).toStrictEqual({
    early: null,
    ended: 'Approved. nixie ran it.',
  });
});

test('it keeps the buttons off until the names on the card and on the cards above it have loaded', async () => {
  const ctx = setupTest();
  const bed = Promise.withResolvers<string>();
  const rule = Promise.withResolvers<string>();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1' }),
    buildMockQuestion({
      id: 'question-2',
      cause: [{ type: 'garden.bed', id: 'bed-1' }],
      reason: {
        kind: 'ruling',
        reason: {
          text: 'watering waits for the owner',
          credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 1 }],
        },
        sendID: null,
      },
    }),
    buildMockQuestion({ id: 'question-3' }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'garden',
        subjects: {
          types: ['garden.bed', 'garden.rule'],
          name: (subject) => (subject.type === 'garden.bed' ? bed.promise : rule.promise),
        },
      },
    ],
  });

  const readEnabled = () =>
    rendered.getAllByRole('region').map((card) =>
      within(card)
        .getAllByRole('button')
        .map((button) => !button.hasAttribute('disabled')),
    );

  await waitFor(() => {
    expect(rendered.getAllByRole('button')[0]).toBeEnabled();
  });

  const loading = readEnabled();

  bed.resolve('the tomato bed');

  await rendered.findByText(/It came from the tomato bed/u);

  const halfLoaded = readEnabled();

  rule.resolve('the rule “Ask before watering”');

  await rendered.findByText('Asked because of the rule “Ask before watering”.');

  expect({ loading, halfLoaded, loaded: readEnabled() }).toStrictEqual({
    loading: [
      [true, true],
      [false, false],
      [false, false],
    ],
    halfLoaded: [
      [true, true],
      [false, false],
      [false, false],
    ],
    loaded: [
      [true, true],
      [true, true],
      [true, true],
    ],
  });
});

test('it turns the buttons on once a name has failed, and shows it by its type and ID', async () => {
  const ctx = setupTest();
  const bed = Promise.withResolvers<string>();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'garden.bed', id: 'bed-1' }] }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: ctx.nixie,
    modules: [{ name: 'garden', subjects: { types: ['garden.bed'], name: () => bed.promise } }],
  });

  const approve = await rendered.findByRole('button', { name: 'Water' });

  const isOffWhileLoading = approve.hasAttribute('disabled');

  bed.reject(new Error('the shed is locked'));

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  expect({ isOffWhileLoading, card: rendered.getByRole('region').textContent }).toStrictEqual({
    isOffWhileLoading: true,
    card: expect.stringContaining('It came from garden.bed bed-1.'),
  });
});

test('it keeps the buttons off until it knows who asked', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.actors');

  ctx.stub.updateValue('kernel.actors', [
    { id: 'actor-assistant', role: 'assistant', label: 'the assistant' },
  ]);

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  const approve = await rendered.findByRole('button', { name: 'Water' });

  const isOffWhileLoading = approve.hasAttribute('disabled');

  gate.resolve();

  await rendered.findByText(/the assistant asked for this/u);

  expect(approve).toBeEnabled();
  expect(isOffWhileLoading).toBe(true);
});
