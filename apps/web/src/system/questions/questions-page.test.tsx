import { expect, mock, test } from 'bun:test';
import type { RenderResult } from '@testing-library/react';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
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

  await ctx.openCards(rendered);

  const [approve] = await rendered.findAllByRole('button', { name: 'Water' });

  invariant(approve !== undefined, 'the first card has an approve button');

  ctx.stub.updateValue('kernel.questions', [second]);

  await ctx.user.click(approve);
  await rendered.findByText('Approved. nixie ran it.');

  expect(rendered.getAllByRole('region').map((card) => card.textContent)).toStrictEqual([
    expect.stringMatching(
      /^Water the tomato bed.*Approved\. nixie ran it\. See it in Activity\.$/u,
    ),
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

  await ctx.openCards(rendered);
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

  await ctx.openCards(rendered);
  await rendered.findByRole('button', { name: 'Water' });

  ctx.stub.updateValue('kernel.questions', []);
  ctx.pushEvent('kernel.question-withdrawn');

  const ended = await rendered.findByRole('status');

  expect({
    // this DOM lays nothing out, as in a tab that was never drawn, so no height is known to keep
    height: rendered.getByRole('region').style.height,
    words: ended.textContent,
    link: within(ended).getByRole('link').getAttribute('href'),
    buttons: rendered.queryAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({
    height: '',
    words: 'This no longer waits for you. See Activity for how it ended.',
    link: '/activity?action=action-1',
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

  const cards = rendered.getAllByRole('region').map((card) => card.textContent);

  expect(cards).toStrictEqual([expect.stringMatching(/^Water every bed/u)]);
});

test('it changes nothing on a card nixie redraws until a press on it is refused as stale, then shows and sends the new version', async () => {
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

  const card = await rendered.findByRole('region');

  await waitFor(() => {
    expect(within(card).getByRole('button', { name: 'Water' })).toBeEnabled();
  });

  const opened = card.textContent;

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      description: {
        kind: 'drawn',
        value: { sentence: 'Water every bed', fields: [] },
        version: 'version-2',
      },
    }),
    buildMockQuestion({
      id: 'question-2',
      description: {
        kind: 'drawn',
        value: { sentence: 'Water the bean bed', fields: [] },
        version: 'version-1',
      },
    }),
  ]);

  ctx.pushEvent('kernel.question-redrawn');

  await rendered.findByText('Water the bean bed');

  const redrawn = card.textContent;

  await ctx.user.click(within(card).getByRole('button', { name: 'Water' }));

  const changed = await within(card).findByRole('alert', { name: 'What changed' });

  await within(card).findByRole('button', { name: 'Water every bed' });

  await ctx.user.click(within(card).getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(2);
  });

  expect(redrawn).toBe(opened);

  expect(changed).toHaveTextContent(
    'This changed after you opened it. Check it before you answer.',
  );

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-2' },
  ]);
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
    .filter((button) => !button.hasAttribute('disabled'))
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

  const isOffEarly = approve.hasAttribute('disabled');

  gate.resolve();

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  expect(isOffEarly).toBe(true);
});

test('it shows no buttons, takes no more words and names no ending when a question leaves the list before the reply to your answer', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('kernel.answer');

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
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

  const [card] = rendered.getAllByRole('region');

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
    ended: 'Approved. nixie ran it. See it in Activity.',
  });

  await ctx.user.click(within(card).getByRole('button', { name: 'Water the tomato bed' }));

  expect(within(card).getByRole('definition')).toHaveTextContent(/^Tomatoes and peas$/u);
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
    rendered.getAllByRole('region').map((card) =>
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

  expect({ isOffWhileLoading, card: rendered.getByRole('region').textContent }).toStrictEqual({
    isOffWhileLoading: true,
    card: expect.stringContaining('How this came aboutgarden.bed bed-1'),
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
  const early = rendered.getByRole('region').textContent;

  gate.resolve();

  await rendered.findByText(/Watering waits for the owner\. The assistant asked for this at/u);

  expect(approve).toBeEnabled();

  expect({ isOffWhileLoading, early }).toStrictEqual({
    isOffWhileLoading: true,
    early: expect.stringContaining('Watering waits for the owner. Asked at '),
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
    expect(rendered.getAllByRole('region')[1]).toHaveTextContent(
      /The assistant asked for this.*the tomato bed by the south wall/u,
    );
  });

  const [first] = rendered.getAllByRole('region');

  expect(first).toHaveTextContent(/Asked by an unknown actor.*garden\.bed bed-1/u);
  expect(approve).toBeEnabled();
});

test('it approves every routine question with one press, each by its own answer, and leaves the rest', async () => {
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

  const approve = await rendered.findByRole('button', { name: 'Approve all 2 routine' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  await ctx.user.click(approve);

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
  await rendered.findByRole('button', { name: 'Approve all 3 routine' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));

  expect(rendered.getByRole('button', { name: 'Approve all 2 routine' })).toBeInTheDocument();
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
    cards: rendered.getAllByRole('region').map((card) => card.textContent),
    approvesBoth: rendered.queryByRole('button', { name: 'Approve all 2 routine' }) !== null,
  }).toStrictEqual({
    cards: [
      expect.stringMatching(/^Water the tomato bed/u),
      expect.stringMatching(/^Water the bean bed/u),
    ],
    approvesBoth: true,
  });

  await ctx.openCards(rendered);
});

test('it drops the time you put a card off to from an open page the moment the card returns', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ laterUntilMs: 90_000 })]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  await ctx.openCards(rendered);
  await rendered.findByText(/You put it off until/u);

  act(() => {
    timer.advance(89_999);
  });

  const early = rendered.queryByText(/You put it off until/u);

  act(() => {
    timer.advance(1);
  });

  expect({
    isPutOffBefore: early !== null,
    isPutOffAfter: rendered.queryByText(/You put it off until/u) !== null,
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

test('it lists the cards in parts, with the cards of one task under its name and those put off folded with a count', async () => {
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

  const parts = rendered.getAllByRole('group').map((part) => ({
    name: part.getAttribute('aria-label'),
    cards: within(part).getAllByRole('region', { hidden: true }).length,
  }));

  expect({
    parts,
    putOff: rendered.getByText(/^Put off/u).textContent,
    headings: rendered.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
  }).toStrictEqual({
    parts: [
      { name: 'Did it happen?', cards: 1 },
      { name: 'Always asks', cards: 1 },
      { name: 'Routine', cards: 2 },
      { name: 'Put off', cards: 1 },
    ],
    putOff: 'Put off (1)',
    headings: ['The tomato bed', 'Not part of a task'],
  });
});

test('it folds a card once you answered it, and keeps it open while a card below it is open', async () => {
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

  const openAfterFirst = readOpen();

  await ctx.user.click(second);

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(2);
  });

  expect({ openAfterFirst, openAfterSecond: readOpen() }).toStrictEqual({
    openAfterFirst: ['true', 'true'],
    openAfterSecond: ['true', 'false'],
  });
});

test('it puts a card that comes while the page is open after the others', async () => {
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

  await rendered.findByRole('group', { name: 'Routine' });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'asks' }),
    buildMockQuestion({ id: 'routine', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('group', { name: 'New since you opened this page' });

  expect(
    rendered.getAllByRole('group').map((part) => part.getAttribute('aria-label')),
  ).toStrictEqual(['Routine', 'New since you opened this page']);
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

test('it leaves a routine card that comes while the page is open out of the press that approves them all', async () => {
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

  await rendered.findByRole('button', { name: 'Approve all 2 routine' });

  ctx.stub.updateValue('kernel.questions', [
    ...first,
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('group', { name: 'New since you opened this page' });

  const approve = rendered.getByRole('button', { name: 'Approve all 2 routine' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  await ctx.user.click(approve);

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(2);
  });

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' },
  ]);
});

test('it keeps the place of a card that came back, so no line below it moves', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', laterUntilMs: 90_000 }),
    buildMockQuestion({ id: 'question-2', laterUntilMs: 900_000 }),
  ]);

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  const putOff = await rendered.findByRole('group', { name: 'Put off' });

  act(() => {
    timer.advance(90_000);
  });

  await rendered.findByRole('group', { name: 'New since you opened this page' });

  const lines = [...(putOff.querySelector('summary + div')?.children ?? [])];

  expect({
    lines: lines.map((line) => line.textContent.startsWith('This came back.')),
    count: rendered.getByText(/^Put off/u).textContent,
  }).toStrictEqual({
    lines: [true, false],
    count: 'Put off (1)',
  });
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

  const approve = await rendered.findByRole('button', { name: 'Approve all 2 routine' });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  const gate = ctx.stub.hold('kernel.answer');

  await ctx.user.click(approve);

  ctx.stub.updateValue('kernel.questions', [
    ...first,
    buildMockQuestion({ id: 'question-3', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('group', { name: 'New since you opened this page' });

  gate.resolve();

  await waitFor(() => {
    expect(rendered.getAllByRole('status')).toHaveLength(2);
  });

  expect(ctx.readAnswers()).toStrictEqual([
    { questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' },
    { questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' },
  ]);
});

test('it counts the new actions on a page that opened with none, and takes you to them', async () => {
  const ctx = setupTest();

  const reason = {
    kind: 'ruling',
    reason: { text: '', credits: [], detail: { answerTakes: 'none' } },
    sendID: null,
  } as const;

  ctx.stub.updateValue('kernel.questions', []);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('Nothing waits for your approval.');

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ id: 'question-1', reason })]);
  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('button', { name: '1 new action' });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', reason }),
    buildMockQuestion({ id: 'question-2', reason }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  const count = await rendered.findByRole('button', { name: '2 new actions' });

  await ctx.user.click(count);

  const part = rendered.getByRole('group', { name: 'New since you opened this page' });

  expect({
    isThere: document.activeElement === part,
    approves: rendered.queryByRole('button', { name: /^Approve/u }) !== null,
  }).toStrictEqual({ isThere: true, approves: false });
});

test('it moves a card you put off here to the new ones once it returns, and leaves it out of the press for all', async () => {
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
  await rendered.findByRole('button', { name: 'Approve all 2 routine' });

  act(() => {
    timer.advance(3_600_000);
  });

  const part = await rendered.findByRole('group', { name: 'New since you opened this page' });

  expect({
    cards: within(part).getAllByRole('region').length,
    leavesLine:
      within(rendered.getByRole('group', { name: 'Routine' })).queryByText(/^This came back\./u) !==
      null,
    approves: rendered.getByRole('button', { name: /^Approve all/u }).textContent,
  }).toStrictEqual({ cards: 1, leavesLine: true, approves: 'Approve all 2 routine' });
});

test('it holds the place of the count for a moment after it goes, so a press meant for it lands on nothing else', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  ctx.stub.updateValue('kernel.questions', []);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <QuestionsPage />
    </LiveProvider>,
    { nixie: { ...ctx.nixie, now: timer.now, startTimer: timer.startTimer } },
  );

  await rendered.findByText('Nothing waits for your approval.');

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);
  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('button', { name: '1 new action' });

  // It ends on another device.
  ctx.stub.updateValue('kernel.questions', []);
  ctx.pushEvent('kernel.question-raised');

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: '1 new action' })).toBeNull();
  });

  const isHeld = rendered.queryByText('1 new action') !== null;

  act(() => {
    timer.advance(700);
  });

  expect({ isHeld, isHeldAfter: rendered.queryByText('1 new action') !== null }).toStrictEqual({
    isHeld: true,
    isHeldAfter: false,
  });
});
