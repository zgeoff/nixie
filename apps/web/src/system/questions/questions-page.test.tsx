import { expect, mock, test } from 'bun:test';
import type { RenderResult } from '@testing-library/react';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { burstQuietMs } from '../live/create-burst-gatherer.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import type { OfferStanding } from '../modules/types.ts';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import type { WireEvent } from '../types.ts';
import { pickField } from '../utils/pick-field.ts';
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

  const user = userEvent.setup();

  return {
    stub,
    nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    user,

    // each card is one line until you open it
    openCards: async (rendered: RenderResult) => {
      const lines = await rendered.findAllByRole('button', { expanded: false });

      for (const line of lines) {
        await user.click(line);
      }
    },
    pushEvent: (eventKind: string, overrides: Partial<WireEvent> = {}) => {
      streams.opened[0]?.push({
        kind: 'event',
        event: buildMockWireEvent({
          subject: { type: 'kernel.action', id: 'action-1' },
          eventKind,
          ...overrides,
        }),
      });
    },
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),
  };
}

test('it says when what waits did not load, and loads it on a press', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.questions', { kind: 'stopped', hasBegun: false });

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  const again = await rendered.findByRole('button', { name: 'Try again' });

  const alert = rendered.getByRole('alert').textContent;
  const empty = rendered.queryByText('Nothing waits for your approval');

  ctx.stub.updateValue('kernel.questions', []);

  await ctx.user.click(again);
  await rendered.findByText('Nothing waits for your approval');

  expect({ alert, empty, left: rendered.queryByRole('alert') }).toStrictEqual({
    alert:
      'What waits for you did not load. nixie is stopping or has not started. Try again in a moment.',
    empty: null,
    left: null,
  });
});

test('it counts only requests that need an answer now and shows their deadlines before you open them', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      actorID: 'actor-you',
      expiry: { atMs: 1_800_000_000_000, source: 'operation' },
    }),
    buildMockQuestion({ id: 'question-2', laterUntilMs: 3_600_000 }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  const waiting = await rendered.findByText('1 waiting');

  const card = within(rendered.getByRole('group', { name: 'Always asks' }));

  expect({
    count: waiting.textContent,
    deadline: card.getByText(/You asked for this/iu).querySelector('time')?.dateTime,
    folded: card.getByRole('button', { expanded: false }).textContent,
  }).toStrictEqual({
    count: '1 waiting',
    deadline: new Date(1_800_000_000_000).toISOString(),
    folded: 'Water the tomato bed',
  });
});

test('it puts a card you answered after the one that waits', async () => {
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

  await ctx.openCards(rendered);

  const [approve] = await rendered.findAllByRole('button', { name: 'Water' });

  invariant(approve !== undefined, 'the first card has an approve button');

  ctx.stub.updateValue('kernel.questions', [second]);

  await ctx.user.click(approve);
  await rendered.findByText('Approved. nixie ran it.');

  expect(
    rendered.getAllByRole('region', { name: /^Question/u }).map((card) => card.textContent),
  ).toStrictEqual([
    expect.stringMatching(/^Water the bean bed/u),
    expect.stringMatching(/^Water the tomato bed.*Approved\. nixie ran it\.$/u),
  ]);
});

test('it answers the second question from its card after the first is answered elsewhere', async () => {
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

  await ctx.openCards(rendered);
  await rendered.findAllByRole('button', { name: 'Water' });

  ctx.stub.updateValue('kernel.questions', [second, third]);
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    expect(rendered.getAllByRole('button', { name: 'Water' })).toHaveLength(2);
  });

  const [card] = rendered.getAllByRole('region', { name: /^Question/u });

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

  await ctx.openCards(rendered);
  await rendered.findByRole('button', { name: 'Water' });

  ctx.stub.updateValue('kernel.questions', []);
  ctx.pushEvent('kernel.question-withdrawn');

  const ended = await rendered.findByRole('status');

  expect({
    // this DOM lays nothing out, as in a tab that was never drawn, so no height is known to keep
    height: rendered.getByRole('region', { name: /^Question/u }).style.height,
    words: ended.textContent,
    link: within(ended).getByRole('link').getAttribute('href'),
    buttons: rendered.queryAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({
    height: '',
    words: 'This no longer waits for you. See Activity for how it ended.',
    link: '/activity',
    buttons: ['Water the tomato bed'],
  });
});

test('it shows only what a read since the page opened holds, when you come back to it', async () => {
  const ctx = setupTest();
  const answered = buildMockQuestion({ id: 'question-1' });

  const open = buildMockQuestion({
    id: 'question-2',
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the bean bed', fields: [] },
      version: 'version-1',
    },
  });

  ctx.stub.updateValue('kernel.questions', [answered, open]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  await rendered.findByText('Water the bean bed');

  ctx.stub.updateValue('kernel.questions', [
    {
      ...open,
      description: {
        kind: 'drawn',
        value: { sentence: 'Water every bed', fields: [] },
        version: 'version-2',
      },
    },
  ]);

  // Another path mounts the page again, over the list it read before.
  await act(() => rendered.router.navigate({ to: '/approvals' }));

  await rendered.findByRole('button', { name: 'Water every bed' });

  const cards = rendered
    .getAllByRole('region', { name: /^Question/u })
    .map((card) => card.textContent);

  expect(cards).toStrictEqual([expect.stringMatching(/^Water every bed/u)]);
});

test('it draws an open card again when it changes, with each changed line before and after, and sends the new version', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await ctx.openCards(rendered);

  const card = await rendered.findByRole('region', { name: /^Question/u });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Water the tomato bed',
          fields: [{ label: 'Bed', value: 'Tomatoes and beans' }],
        },
        version: 'version-2',
      },
    }),
  ]);

  // nixie draws the card anew on each read, so its words can change on an event that names no change
  ctx.pushEvent('kernel.question-seen', {
    subject: { type: 'kernel.question', id: 'question-1' },
    clear: { atMs: 1_800_000_000_000 },
  });

  const changed = await within(card).findByRole('alert', { name: 'What changed' });

  const change = changed.textContent;

  await ctx.user.click(within(card).getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect({ change, answers: ctx.readAnswers() }).toStrictEqual({
    change:
      'This changed after you opened it. Check it before you answer.BedBefore: TomatoesNow: Tomatoes and beans',
    answers: [{ questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-2' }],
  });
});

test('it rejects an approved action from its card while the approval is held', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);
  ctx.stub.updateValue('kernel.answer', { kind: 'held', by: [] });

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await ctx.user.click(approve);
  await rendered.findByText('Approved. nixie runs it once the hold ends.');
  await ctx.openCards(rendered);

  const cancel = await rendered.findByRole('button', { name: 'Cancel approved action' });

  ctx.stub.updateValue('kernel.answer', {
    kind: 'answered',
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'owner' },
  });

  await ctx.user.click(cancel);
  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
      { questionID: 'question-1', choice: 'reject', seenDescriptionVersion: 'version-1' },
    ]);
  });
});

test('it asks again on the open page when nixie drops the approval it held of a card that changed', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);
  ctx.stub.updateValue('kernel.answer', { kind: 'held', by: [] });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  await ctx.user.click(approve);
  await rendered.findByRole('status');

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      description: {
        kind: 'drawn',
        value: { sentence: 'Water every bed', fields: [] },
        version: 'version-2',
      },
    }),
  ]);

  ctx.pushEvent('kernel.held-answer-dropped');

  await rendered.findByRole('button', { name: 'Water every bed' });
  await ctx.openCards(rendered);

  const changed = rendered.getByRole('alert', { name: 'What changed' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(2);
  });

  expect(changed).toHaveTextContent(
    'This changed after you opened it. Check it before you answer.',
  );

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-2' },
  ]);
});

test('it keeps the buttons off after a stale answer until the card shows the new version', async () => {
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

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  const gate = ctx.stub.hold('kernel.questions');

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      description: {
        kind: 'drawn',
        value: { sentence: 'Water every bed', fields: [] },
        version: 'version-2',
      },
    }),
  ]);

  await ctx.user.click(approve);
  await rendered.findByRole('alert', { name: 'What changed' });

  const enabledEarly = rendered
    .getAllByRole('button')
    .filter((button) => !button.matches(':disabled, [aria-disabled=true]'))
    .map((button) => button.textContent);

  gate.resolve();

  await rendered.findByRole('button', { name: 'Water every bed' });

  expect(enabledEarly).toStrictEqual(['Water the tomato bed']);
  expect(rendered.getByRole('button', { name: 'Water' })).toBeEnabled();
});

test('it turns the buttons on again after a stale answer when nixie has changed the action back', async () => {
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

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  const gate = ctx.stub.hold('kernel.questions');

  await ctx.user.click(approve);
  await rendered.findByRole('alert', { name: 'What changed' });

  const isOffEarly = approve.matches(':disabled, [aria-disabled=true]');

  gate.resolve();

  await waitFor(() => {
    expect(approve).not.toHaveAttribute('aria-disabled', 'true');
  });

  expect(isOffEarly).toBe(true);
  expect(approve).toBeEnabled();
});

test('it shows no buttons, takes no more words and names no ending when a question leaves the list before the reply to your answer', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.answer');

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      choices: [
        { choice: 'approve', label: 'Water', takesEdits: true },
        { choice: 'reject', label: 'Reject' },
      ],
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Water the tomato bed',
          fields: [{ label: 'Bed', value: 'Tomatoes', edit: { path: ['bed'], kind: 'text' } }],
        },
        version: 'version-1',
      },
    }),
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Bed' }), ' and peas');
  await ctx.user.click(approve);

  // Would throw the words away while the answer that holds them is on its way.
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel edit' }));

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

  const [, card] = rendered.getAllByRole('region', { name: /^Question/u });

  invariant(card !== undefined, 'the answered card is there');

  const early = rendered.queryByRole('status');

  const buttons = within(card)
    .queryAllByRole('button')
    .map((button) => button.textContent);

  await ctx.user.type(within(card).getByRole('textbox', { name: 'Bed' }), ' and beans');

  gate.resolve();

  const ended = await rendered.findByRole('status');

  expect({ early, buttons, ended: ended.textContent }).toStrictEqual({
    early: null,
    buttons: ['Water the tomato bed'],
    ended: 'Approved. nixie ran it.',
  });

  await ctx.user.click(within(card).getByRole('button', { name: 'Water the tomato bed' }));

  expect(within(card).getByText('Tomatoes and peas', { selector: 'dd' })).toBeInTheDocument();
  expect(within(card).queryByRole('textbox')).toBeNull();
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

  await ctx.openCards(rendered);

  const readEnabled = () =>
    rendered.getAllByRole('region', { name: /^Question/u }).map((card) =>
      within(card)
        .getAllByRole('button')
        .slice(1)
        .map((button) => !button.hasAttribute('disabled')),
    );

  await waitFor(() => {
    expect(rendered.getAllByRole('button', { name: 'Water' })[0]).toBeEnabled();
  });

  const loading = readEnabled();

  bed.resolve('the tomato bed');

  await rendered.findByText('the tomato bed');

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

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  const isOffWhileLoading = approve.hasAttribute('disabled');

  bed.reject(new Error('the shed is locked'));

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  expect({
    isOffWhileLoading,
    card: rendered.getByRole('region', { name: /^Question/u }).textContent,
  }).toStrictEqual({
    isOffWhileLoading: true,
    card: expect.stringContaining('Source recordsgarden.bed bed-1'),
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

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  const isOffWhileLoading = approve.hasAttribute('disabled');
  const early = rendered.getByRole('region', { name: /^Question/u }).textContent;

  gate.resolve();

  await rendered.findByText('The assistant asked for this');

  expect(approve).toBeEnabled();

  expect({ isOffWhileLoading, early }).toStrictEqual({
    isOffWhileLoading: true,
    early: expect.stringContaining('Watering waits for the owner.Asked'),
  });
});

test('it keeps the names a card showed when its buttons came on, when later reads bring longer ones', async () => {
  const ctx = setupTest();
  const question = buildMockQuestion({ cause: [{ type: 'garden.bed', id: 'bed-1' }] });

  const readName = mock<() => Promise<string>>()
    .mockRejectedValueOnce(new Error('the shed is locked'))
    .mockResolvedValue('the tomato bed by the south wall');

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'garden',
          watches: [{ eventKindPrefix: 'garden.', operations: ['kernel.actors'] }],
          subjects: { types: ['garden.bed'], name: readName },
        },
      ],
    },
  );

  await ctx.openCards(rendered);

  const approve = await rendered.findByRole('button', { name: 'Water' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  ctx.stub.updateValue('kernel.actors', [
    { id: 'actor-assistant', role: 'assistant', label: 'the assistant' },
  ]);

  ctx.stub.updateValue('kernel.questions', [question, { ...question, id: 'question-2' }]);
  ctx.pushEvent('garden.renamed');
  ctx.pushEvent('kernel.question-raised');

  await ctx.openCards(rendered);

  await waitFor(() => {
    expect(rendered.getAllByRole('region', { name: /^Question/u })[1]).toHaveTextContent(
      /The assistant asked for this.*the tomato bed by the south wall/u,
    );
  });

  const [first] = rendered.getAllByRole('region', { name: /^Question/u });

  expect(first).toHaveTextContent(/Asked by an unknown actor.*garden\.bed bed-1/u);
  expect(approve).toBeEnabled();
});

test.each([true, false])(
  'it drops the name of a forgotten thing from an open card, name read fails: %s',
  async (fails) => {
    const ctx = setupTest();
    const timer = buildStubTimer();
    const question = buildMockQuestion({ cause: [{ type: 'garden.bed', id: 'bed-1' }] });

    const readName = mock<() => Promise<string | null>>()
      .mockResolvedValueOnce('the tomato bed')
      .mockResolvedValue(null);

    if (fails) {
      readName.mockRejectedValue(new Error('the shed is locked'));
    }

    ctx.stub.updateValue('kernel.questions', [question]);

    const rendered = renderWithRouter(
      <LiveProvider onRefused={() => {}}>
        <QuestionsPage />
      </LiveProvider>,
      {
        nixie: { ...ctx.nixie, startTimer: timer.startTimer },
        modules: [
          {
            name: 'garden',
            watches: [
              { eventKindPrefix: 'events.erased', operations: ['kernel.actors'] },
              { eventKindPrefix: 'garden.', operations: ['kernel.actors'] },
            ],
            subjects: { types: ['garden.bed'], name: readName },
          },
        ],
      },
    );

    await ctx.openCards(rendered);
    await rendered.findByText('the tomato bed');

    const approve = rendered.getByRole('button', { name: 'Water' });

    await waitFor(() => {
      expect(approve).toBeEnabled();
    });

    ctx.pushEvent('events.erased');

    await waitFor(() => {
      act(() => {
        timer.advance(burstQuietMs);
      });

      expect(rendered.queryByText('the tomato bed')).toBeNull();
      expect(rendered.getByText('garden.bed bed-1')).toBeInTheDocument();
      expect(approve).toBeEnabled();
    });

    readName.mockResolvedValue('a much longer name for the new bed');

    const before = readName.mock.calls.length;

    ctx.pushEvent('garden.renamed');

    await waitFor(() => {
      expect(readName.mock.calls.length).toBeGreaterThan(before);
    });

    expect(rendered.getByText('garden.bed bed-1')).toBeInTheDocument();

    expect({
      isOff: approve.hasAttribute('disabled'),
      old: rendered.queryByText('the tomato bed'),
    }).toStrictEqual({ isOff: false, old: null });
  },
);

test.each(['threads.message', 'files.file', 'notebook.note', 'memory.item'])(
  'it refreshes an open drawing after erasing a %s without losing the edit',
  async (type) => {
    const ctx = setupTest();
    const timer = buildStubTimer();

    const question = buildMockQuestion({
      choices: [
        { choice: 'approve', label: 'Water', takesEdits: true },
        { choice: 'reject', label: 'Reject' },
      ],
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Water the tomato bed',
          fields: [{ label: 'Bed', value: 'Tomatoes', edit: { path: ['bed'], kind: 'text' } }],
        },
        version: 'version-1',
      },
    });

    ctx.stub.updateValue('kernel.questions', [question]);

    const rendered = renderWithRouter(
      <LiveProvider onRefused={() => {}}>
        <QuestionsPage />
      </LiveProvider>,
      { nixie: { ...ctx.nixie, startTimer: timer.startTimer } },
    );

    await ctx.openCards(rendered);
    await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
    await ctx.user.type(rendered.getByRole('textbox', { name: 'Bed' }), ' and peas');

    invariant(question.description.kind === 'drawn');

    ctx.stub.updateValue('kernel.questions', [
      {
        ...question,
        description: {
          kind: 'drawn',
          value: { ...question.description.value, sentence: 'Water the remaining bed' },
          version: 'version-2',
        },
      },
    ]);

    ctx.pushEvent('events.erased', { subject: { type, id: 'removed' } });

    await waitFor(() => {
      act(() => {
        timer.advance(burstQuietMs);
      });

      expect(rendered.getByRole('region', { name: /^Question/u })).toHaveTextContent(
        'Water the remaining bed',
      );
    });

    expect(rendered.getByRole('textbox', { name: 'Bed' })).toHaveValue('Tomatoes and peas');
  },
);

test('it keeps an answered question’s description, reason and credits after its action is forgotten', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  const question = buildMockQuestion({
    reason: {
      kind: 'ruling',
      reason: {
        text: 'watering waits for the owner',
        credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 1 }],
      },
      sendID: null,
    },
  });

  ctx.stub.updateValue('kernel.result', { input: { kind: 'damaged' }, result: null });
  ctx.stub.updateValue('kernel.questions', [question]);

  ctx.stub.updateValue('kernel.answer', {
    kind: 'answered',
    result: { kind: 'rejected', actionID: 'action-1', byActorID: 'actor-you' },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: { ...ctx.nixie, startTimer: timer.startTimer } },
  );

  await ctx.openCards(rendered);

  const reject = rendered.getByRole('button', { name: 'Reject' });

  await waitFor(() => {
    expect(reject).toBeEnabled();
  });

  await ctx.user.click(reject);
  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));

  ctx.stub.updateValueByInput('kernel.questions', (input) =>
    pickField(input, 'questionID') === undefined
      ? []
      : [
          {
            ...question,
            state: {
              kind: 'answered',
              byActorID: 'actor-you',
              choice: 'reject',
              atMs: 1_800_000_000_500,
              presence: null,
              answeredFrom: null,
            },
          },
        ],
  );

  await rendered.findByText('Rejected. nixie did not run it.');
  await ctx.openCards(rendered);
  await rendered.findByText('Tomatoes');

  const readResult = mock(() => ({ input: { kind: 'forgotten' }, result: null }) as const);

  ctx.stub.updateValueByInput('kernel.result', readResult);
  ctx.pushEvent('events.erased');

  await waitFor(() => {
    act(() => {
      timer.advance(burstQuietMs);
    });

    expect(readResult).toHaveBeenCalled();
  });

  expect(rendered.getByText('Tomatoes')).toBeVisible();

  const text = rendered.getByRole('region', { name: /^Question/u }).textContent;

  expect({
    hasSentence: text.includes('Water the tomato bed'),
    hasReason: /watering waits for the owner/iu.test(text),
    hasCredit: text.includes('garden.rule'),
    hasMark: text.includes('Always asks'),
    ending: rendered.getByRole('status').textContent,
  }).toStrictEqual({
    hasSentence: true,
    hasReason: true,
    hasCredit: true,
    hasMark: true,
    ending: 'Rejected. nixie did not run it.',
  });
});

test('it clears a changed drawing from the selected set and leaves new requests unchecked', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  const first = buildMockQuestion({ id: 'first', reason });
  const second = buildMockQuestion({ id: 'second', reason });

  ctx.stub.updateValue('kernel.questions', [first, second]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const select = await rendered.findByRole('button', { name: 'Select all 2' });

  await waitFor(() => {
    expect(select).toBeEnabled();
  });

  await ctx.user.click(select);

  expect(ctx.readAnswers()).toHaveLength(0);
  expect(rendered.getAllByRole('checkbox', { checked: true })).toHaveLength(2);

  ctx.stub.updateValue('kernel.questions', [
    {
      ...first,
      description: {
        kind: 'drawn',
        value: { sentence: 'Water the silver birch', fields: [] },
        version: 'version-2',
      },
    },
    second,
    buildMockQuestion({ id: 'third', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('button', { name: 'Water the silver birch' });

  await waitFor(() => {
    expect(rendered.getAllByRole('checkbox', { checked: true })).toHaveLength(1);
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Approve selected' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'second', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ]);
  });
});

test('it selects all requests with no passkey requirement before approving them, and leaves the rest', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2' }),
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await ctx.openCards(rendered);

  const select = await rendered.findByRole('button', { name: 'Select all 2' });

  await waitFor(() => {
    expect(select).toBeEnabled();
  });

  await ctx.user.click(select);
  await ctx.user.click(rendered.getByRole('button', { name: 'Approve selected' }));

  await waitFor(() => {
    expect(rendered.getAllByText('Approved. nixie ran it.')).toHaveLength(2);
  });

  expect({
    answers: ctx.readAnswers(),
    waiting: rendered.getAllByRole('button', { name: 'Water' }).length,
  }).toStrictEqual({
    answers: [
      { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
      { questionID: 'question-3', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ],
    waiting: 1,
  });
});

test('it leaves a routine card out of a group approval while you choose when to answer', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      id: 'question-1',
      reason,
      choices: [
        { choice: 'approve', label: 'Water' },
        { choice: 'later', label: 'Later' },
      ],
    }),
    buildMockQuestion({ id: 'question-2', reason }),
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  await ctx.openCards(rendered);
  await ctx.user.click(rendered.getByRole('button', { name: 'Later' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note (optional)' }), 'After lunch');
  await ctx.user.click(rendered.getByRole('button', { name: 'Select all 2' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Approve selected' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toStrictEqual([
      { questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' },
      { questionID: 'question-3', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ]);
  });
});

test('it keeps the group controls in place when only one routine request remains eligible', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2', reason }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  await ctx.openCards(rendered);

  const controls = await rendered.findByRole('button', { name: 'Select all 2' });

  const [reject] = rendered.getAllByRole('button', { name: 'Reject' });

  invariant(reject !== undefined, 'the first card has a reject button');

  await ctx.user.click(reject);

  expect({
    shown: controls.isConnected,
    disabled: controls.hasAttribute('disabled'),
  }).toStrictEqual({ shown: true, disabled: true });
});

test('it leaves a routine card out of the press while you edit it', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      id: 'question-1',
      reason,
      choices: [
        { choice: 'approve', label: 'Water', takesEdits: true },
        { choice: 'reject', label: 'Reject' },
      ],
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Water the tomato bed',
          fields: [{ label: 'Bed', value: 'Tomatoes', edit: { path: ['bed'], kind: 'text' } }],
        },
        version: 'version-1',
      },
    }),
    buildMockQuestion({ id: 'question-2', reason }),
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await ctx.openCards(rendered);
  await rendered.findByRole('button', { name: 'Select all 3' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  expect(rendered.getByRole('button', { name: 'Select all 2' })).toBeInTheDocument();
});

test('it lists a card you put off among those that wait once its time has passed, and approves it with the other routine ones', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: 'asks', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      id: 'question-1',
      reason,
      laterUntilMs: 1_700_000_000_000,
      description: {
        kind: 'drawn',
        value: { sentence: 'Water the tomato bed', fields: [] },
        version: 'version-1',
      },
    }),
    buildMockQuestion({
      id: 'question-2',
      reason,
      raisedAtMs: 1_800_000_100_000,
      description: {
        kind: 'drawn',
        value: { sentence: 'Water the bean bed', fields: [] },
        version: 'version-1',
      },
    }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  await rendered.findByText('Water the bean bed');

  expect({
    cards: rendered.getAllByRole('region', { name: /^Question/u }).map((card) => card.textContent),
    approvesBoth: rendered.queryByRole('button', { name: 'Select all 2' }) !== null,
  }).toStrictEqual({
    cards: [
      expect.stringMatching(/^Water the tomato bed/u),
      expect.stringMatching(/^Water the bean bed/u),
    ],
    approvesBoth: true,
  });

  await ctx.openCards(rendered);
});

test('it counts a returning question as waiting while you write a note in its original group', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ laterUntilMs: 90_000 })]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  const group = await rendered.findByText('Put off (1)');

  await ctx.user.click(group);
  await ctx.openCards(rendered);
  await ctx.user.click(rendered.getByRole('button', { name: 'Reject' }));
  await ctx.user.type(rendered.getByLabelText('Note (optional)'), 'The soil is wet.');

  act(() => {
    timer.advance(90_000);
  });

  expect({
    count: rendered.getByText('1 waiting').textContent,
    note: rendered.getByLabelText('Note (optional)'),
  }).toStrictEqual({
    count: '1 waiting',
    note: expect.objectContaining({ value: 'The soil is wet.' }),
  });
});

test('it drops the time you put a card off to from an open page the moment the card returns', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ laterUntilMs: 90_000 })]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  await ctx.openCards(rendered);
  await rendered.findByText(/Put off until/u);

  act(() => {
    timer.advance(89_999);
  });

  const early = rendered.queryByText(/Put off until/u);

  act(() => {
    timer.advance(1);
  });

  expect({
    isPutOffBefore: early !== null,
    isPutOffAfter: rendered.queryByText(/Put off until/u) !== null,
  }).toStrictEqual({ isPutOffBefore: true, isPutOffAfter: false });
});

test('it offers the choices of a card you put off here again the moment the card returns', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  const question = buildMockQuestion({
    choices: [
      { choice: 'approve', label: 'Water' },
      { choice: 'later', label: 'Later' },
    ],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  ctx.stub.updateValue('kernel.answer', {
    kind: 'answered',
    result: { kind: 'asked', actionID: 'action-1', questionID: question.id, shortID: 'q1' },
  });

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  await ctx.openCards(rendered);

  const later = await rendered.findByRole('button', { name: 'Later' });

  await ctx.user.click(later);

  ctx.stub.updateValue('kernel.questions', [{ ...question, laterUntilMs: 3_600_000 }]);

  const inAnHour = await rendered.findByRole('button', { name: 'In 1 hour' });

  await ctx.user.click(inAnHour);

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Water' })).toBeNull();
  });

  act(() => {
    timer.advance(3_600_000);
  });

  await ctx.openCards(rendered);

  const water = await rendered.findByRole('button', { name: 'Water' });

  expect(water).toBeEnabled();
});

test('it groups cards by their named subject and folds the cards you put off with a count', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'asks' }),
    buildMockQuestion({ id: 'bed', reason, cause: [{ type: 'garden.bed', id: 'bed-1' }] }),
    buildMockQuestion({ id: 'alone', reason }),
    buildMockQuestion({ id: 'off', laterUntilMs: 9_000_000_000_000 }),
    buildMockQuestion({
      id: 'sent',
      reason: { kind: 'unknown-send', sendID: 'send-1', attempts: 1, why: 'no-retry', probes: [] },
    }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'garden',
        subjects: { types: ['garden.bed'], name: () => Promise.resolve('the tomato bed') },
      },
    ],
  });

  await rendered.findByRole('heading', { name: 'The tomato bed' });

  const parts = rendered.getAllByRole('group', { name: /.+/u }).map((part) => ({
    name: part.getAttribute('aria-label'),
    cards: within(part).getAllByRole('region', { hidden: true, name: /^Question/u }).length,
  }));

  expect({
    parts,
    putOff: rendered.getByText(/^Put off/u).textContent,
    headings: rendered.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
  }).toStrictEqual({
    parts: [
      { name: 'Did it happen?', cards: 1 },
      { name: 'Always asks', cards: 1 },
      { name: 'No passkey needed', cards: 2 },
      { name: 'Put off', cards: 1 },
    ],
    putOff: 'Put off (1)',
    headings: ['The tomato bed'],
  });
});

test('it lists an approved action that waits for your passkey first, with what it does, and lets it go on', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        summary: {
          sentence: 'Open the shed',
          fields: [{ label: 'Shed', value: 'The one by the pond' }],
        },
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'asks' }),
    buildMockQuestion({
      id: 'waits',
      reason: {
        kind: 'ruling',
        reason: { text: 'It opens with a passkey.', credits: [] },
        sendID: 'send-1',
      },
      choices: [
        { choice: 'approve', label: 'Answer', takesEdits: true },
        { choice: 'reject', label: 'Reject' },
      ],
      description: {
        kind: 'drawn',
        value: { sentence: 'It opens with a passkey.', fields: [] },
        version: 'send-1/1',
      },
    }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  const resume = await rendered.findByRole('button', { name: 'Tap and resume' });

  await waitFor(() => {
    expect(resume).toBeEnabled();
  });

  const waiting = rendered.getByRole('group', { name: 'Waiting for a tap' }).textContent;

  const parts = rendered
    .getAllByRole('group', { name: /.+/u })
    .map((part) => part.getAttribute('aria-label'));

  await ctx.user.click(resume);

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect({ waiting, parts, answers: ctx.readAnswers() }).toMatchObject({
    waiting: expect.stringMatching(/Open the shed.*It opens with a passkey.*The one by the pond/u),
    parts: ['Waiting for a tap', 'Always asks'],
    answers: [{ questionID: 'waits', choice: 'approve' }],
  });
});

test('it folds a card once you answered it, below the one that waits, and opens it again on a press', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1' }),
    buildMockQuestion({ id: 'question-2' }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  await ctx.openCards(rendered);

  const readOpen = () =>
    rendered
      .getAllByRole('button', { name: 'Water the tomato bed' })
      .map((line) => line.getAttribute('aria-expanded'));

  const [first, second] = await rendered.findAllByRole('button', { name: 'Water' });

  invariant(first !== undefined && second !== undefined, 'both cards are open');

  await waitFor(() => {
    expect(second).toBeEnabled();
  });

  await ctx.user.click(first);

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(1);
  });

  const folded = readOpen();
  const [, line] = rendered.getAllByRole('button', { name: 'Water the tomato bed' });

  invariant(line !== undefined, 'the answered card has a line');

  await ctx.user.click(line);

  expect({ folded, reopened: readOpen() }).toStrictEqual({
    folded: ['true', 'false'],
    reopened: ['true', 'true'],
  });
});

test('it puts a card that comes while the page is open in the part it belongs to', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ id: 'routine', reason })]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('group', { name: 'No passkey needed' });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'asks' }),
    buildMockQuestion({ id: 'routine', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('group', { name: 'Always asks' });

  expect(
    rendered.getAllByRole('group', { name: /.+/u }).map((part) => part.getAttribute('aria-label')),
  ).toStrictEqual(['Always asks', 'No passkey needed']);
});

test('it approves only the routine cards you tick, one answer each, and lists each answer that changed nothing', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2', reason }),
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  ctx.stub.updateValue('kernel.answer', {
    kind: 'answered',
    result: { kind: 'failed', actionID: 'action-1', reason: 'the tap is stuck' },
  });

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  const ticks = await rendered.findAllByRole('checkbox');

  const selected = rendered.getByRole('button', { name: 'Approve selected' });
  const isOffWithNone = selected.hasAttribute('disabled');

  invariant(ticks[0] !== undefined && ticks[2] !== undefined, 'each routine card has a checkbox');

  await ctx.user.click(ticks[0]);
  await ctx.user.click(ticks[2]);
  await ctx.user.click(selected);

  const list = await rendered.findByRole('status', { name: 'Answers that changed nothing' });

  await waitFor(() => {
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  expect({
    isOffWithNone,
    answers: ctx.readAnswers(),
    line: within(list).getAllByRole('listitem')[0]?.textContent,
  }).toStrictEqual({
    isOffWithNone: true,
    answers: [
      { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
      { questionID: 'question-3', choice: 'approve', seenDescriptionVersion: 'version-1' },
    ],
    line: expect.stringMatching(/^Water the tomato bed: .*the tap is stuck/u),
  });
});

test('it approves a routine card that comes while the page is open with the others', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  const first = [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2', reason }),
  ];

  ctx.stub.updateValue('kernel.questions', first);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findByRole('button', { name: 'Select all 2' });

  ctx.stub.updateValue('kernel.questions', [
    ...first,
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  const select = await rendered.findByRole('button', { name: 'Select all 3' });

  await waitFor(() => {
    expect(select).toBeEnabled();
  });

  await ctx.user.click(select);
  await ctx.user.click(rendered.getByRole('button', { name: 'Approve selected' }));

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(3);
  });

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-3', choice: 'approve', seenDescriptionVersion: 'version-1' },
  ]);
});

test('it locks the selected checkboxes until the group finishes', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2', reason }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, { nixie: ctx.nixie });

  const ticks = await rendered.findAllByRole('checkbox');

  invariant(ticks[0] !== undefined && ticks[1] !== undefined, 'each routine card has a checkbox');

  await ctx.user.click(ticks[0]);
  await ctx.user.click(ticks[1]);

  const gate = ctx.stub.hold('kernel.answer');

  await ctx.user.click(rendered.getByRole('button', { name: 'Approve selected' }));

  const locked = ticks.map((tick) => tick.hasAttribute('disabled'));

  gate.resolve();

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(2);
  });

  expect(locked).toStrictEqual([true, true]);
});

test('it sends an answer for exactly the routine cards that stood there, when one comes between the press and the request', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  const first = [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2', reason }),
  ];

  ctx.stub.updateValue('kernel.questions', first);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const select = await rendered.findByRole('button', { name: 'Select all 2' });

  await waitFor(() => {
    expect(select).toBeEnabled();
  });

  const gate = ctx.stub.hold('kernel.answer');

  await ctx.user.click(select);
  await ctx.user.click(rendered.getByRole('button', { name: 'Approve selected' }));

  ctx.stub.updateValue('kernel.questions', [
    ...first,
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  await waitFor(() => {
    expect(rendered.getAllByRole('region', { name: /^Question/u })).toHaveLength(3);
  });

  gate.resolve();

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(2);
  });

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' },
  ]);
});

test('it moves a card you put off here to those put off, and back to its part once its time comes', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  const choices = [
    { choice: 'approve', label: 'Water' },
    { choice: 'later', label: 'Later' },
  ];

  const [first, ...rest] = ['question-1', 'question-2', 'question-3'].map((id) =>
    buildMockQuestion({ id, reason, choices }),
  );

  invariant(first !== undefined, 'three questions wait');

  ctx.stub.updateValue('kernel.questions', [first, ...rest]);

  ctx.stub.updateValue('kernel.answer', {
    kind: 'answered',
    result: { kind: 'asked', actionID: 'action-1', questionID: first.id, shortID: 'q1' },
  });

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  const [line] = await rendered.findAllByRole('button', { name: 'Water the tomato bed' });

  invariant(line !== undefined, 'the first card has a line');

  await ctx.user.click(line);

  const later = await rendered.findByRole('button', { name: 'Later' });

  await ctx.user.click(later);

  ctx.stub.updateValue('kernel.questions', [{ ...first, laterUntilMs: 3_600_000 }, ...rest]);

  const inAnHour = await rendered.findByRole('button', { name: 'In 1 hour' });

  await ctx.user.click(inAnHour);
  await rendered.findByRole('button', { name: 'Select all 2' });

  act(() => {
    timer.advance(3_600_000);
  });

  const approveAll = await rendered.findByRole('button', { name: 'Select all 3' });

  expect({
    cards: within(rendered.getByRole('group', { name: 'No passkey needed' })).getAllByRole(
      'region',
      { name: /^Question/u },
    ).length,
    isPutOffShown: rendered.queryByRole('group', { name: 'Put off' }) !== null,
    approves: approveAll.textContent,
  }).toStrictEqual({ cards: 3, isPutOffShown: false, approves: 'Select all 3' });
});

test('it reads again how an offer stands when a change comes during the first read', async () => {
  const ctx = setupTest();
  const late = Promise.withResolvers<OfferStanding>();

  const readStanding = mock((): Promise<OfferStanding> =>
    Promise.resolve({ isOffered: false, warning: 'It is blocked.' }),
  );

  readStanding.mockImplementationOnce(() => late.promise);

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      reason: {
        kind: 'ruling',
        reason: {
          text: '',
          credits: [],
          detail: {
            offers: [
              { label: 'Mark it known', operation: 'rules.end-mandate', input: { mandate: 'm' } },
            ],
          },
        },
        sendID: null,
      },
    }),
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'garden',
          watches: [{ eventKindPrefix: 'garden.', operations: ['kernel.actors'] }],
          cardOfferCheck: { operation: 'rules.end-mandate', readStanding },
        },
      ],
    },
  );

  await waitFor(() => {
    expect(readStanding).toHaveBeenCalledTimes(1);
  });

  ctx.pushEvent('garden.fenced');

  // the change has started the read over before the first one answers from before the change
  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.actors')).toHaveLength(2);
  });

  late.resolve({ isOffered: true, warning: null });

  const warning = await rendered.findByRole('alert');

  expect(warning).toHaveTextContent('It is blocked.');
});

test('it keeps an offer that you pressed on the card, turned off, to say why it failed', async () => {
  const ctx = setupTest();
  const standing = { isOffered: true, warning: null };

  ctx.stub.updateResult('rules.end-mandate', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the disk is full',
  });

  const gate = ctx.stub.hold('rules.end-mandate');

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      reason: {
        kind: 'ruling',
        reason: {
          text: '',
          credits: [],
          detail: {
            offers: [
              { label: 'Mark it known', operation: 'rules.end-mandate', input: { mandate: 'm' } },
            ],
          },
        },
        sendID: null,
      },
    }),
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    {
      nixie: ctx.nixie,
      modules: [
        {
          name: 'garden',
          watches: [{ eventKindPrefix: 'garden.', operations: ['kernel.actors'] }],
          cardOfferCheck: {
            operation: 'rules.end-mandate',
            readStanding: () => Promise.resolve({ ...standing }),
          },
        },
      ],
    },
  );

  await ctx.openCards(rendered);

  const offer = await rendered.findByRole('button', { name: 'Mark it known' });

  await waitFor(() => {
    expect(offer).toBeEnabled();
  });

  await ctx.user.click(offer);

  standing.isOffered = false;

  ctx.pushEvent('garden.fenced');

  await waitFor(() => {
    expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.actors')).toHaveLength(2);
  });

  const isKept = offer.isConnected;

  gate.resolve();

  const alert = await rendered.findByRole('alert');

  expect({ isKept, isOn: offer.matches(':enabled'), text: alert.textContent }).toStrictEqual({
    isKept: true,
    isOn: false,
    text: expect.stringContaining('That did not happen, so this still waits.'),
  });
});

test('it says why a send you approved failed, on the open card, once the send ends', async () => {
  const ctx = setupTest();
  const sending = { kind: 'sending', actionID: 'action-1', sendID: 'send-1' } as const;

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);
  ctx.stub.updateValue('kernel.answer', { kind: 'answered', result: sending });

  ctx.stub.updateValue('kernel.result', {
    result: sending,
    input: { kind: 'present', value: { bed: 'Tomatoes' } },
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await ctx.openCards(rendered);

  const water = await rendered.findByRole('button', { name: 'Water' });

  await ctx.user.click(water);

  ctx.stub.updateValue('kernel.questions', []);

  await rendered.findByText('Approved. nixie is sending it.');

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the pump is offline' },
    },
    input: { kind: 'present', value: { bed: 'Tomatoes' } },
  });

  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    expect(rendered.getByRole('status')).toHaveTextContent(
      'Approved, but sending it failed: the pump is offline.',
    );
  });
});
