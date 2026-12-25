import { expect, onTestFinished, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { StubThreadPage } from '../test-utils/stub-thread-page.tsx';
import { pickField } from '../utils/pick-field.ts';
import { PopupThreadsProvider } from './popup-threads-provider.tsx';
import { QuestionPopup } from './question-popup.tsx';
import type { Question } from './types.ts';

function setupTest() {
  onTestFinished(() => {
    globalThis.sessionStorage.clear();
  });

  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
  });

  const nixie = {
    ...stub.nixie,
    startTimer: timer.startTimer,
    client: { ...stub.nixie.client, follow: streams.clientFollow },
  };

  return {
    stub,
    user: userEvent.setup(),
    renderThread: () =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <PopupThreadsProvider>
            <QuestionPopup />
            <StubThreadPage threadID="thread-1" />
          </PopupThreadsProvider>
        </LiveProvider>,
        {
          nixie,
          modules: [{ name: 'garden', popsUpAnywhere: (threadID) => threadID === 'garden/walk-1' }],
        },
      ),

    // Passes the time that the buttons of a new front card wait.
    passWait: () => {
      act(() => {
        timer.advance(700);
      });
    },
    pushEvent: (eventKind: string) => {
      streams.opened.at(-1)?.push({ kind: 'event', event: buildMockWireEvent({ eventKind }) });
    },

    // Closes a question for every read from now on, as an answer given in another browser does.
    closeQuestion: (question: Question, choice: string) => {
      const state = {
        kind: 'answered',
        choice,
        byActorID: 'actor-you',
        atMs: 1_800_000_000_000,
        presence: null,
        answeredFrom: null,
      } as const;

      stub.updateValueByInput('kernel.questions', (input) =>
        pickField(input, 'questionID') === question.id ? [{ ...question, state }] : [],
      );
    },
    countListReads: () =>
      stub.calls.filter(
        (call) =>
          call.operation === 'kernel.questions' && pickField(call.input, 'state') === 'open',
      ).length,
    readAnswers: () =>
      stub.calls.filter((call) => call.operation === 'kernel.answer').map((call) => call.input),
  };
}

test('it shows the newest card of the thread whole, and counts the others that wait in it', async () => {
  const ctx = setupTest();
  const cause = [{ type: 'threads.thread', id: 'thread-1' }];

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', cause, raisedAtMs: 1 }),
    buildMockQuestion({ id: 'question-2', cause, raisedAtMs: 3 }),
    buildMockQuestion({ id: 'question-3', cause, raisedAtMs: 2 }),
  ]);

  const rendered = ctx.renderThread();

  const approve = await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  const link = rendered.getByRole('link', { name: 'Approvals (2 more)' });

  await ctx.user.click(approve);

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect({ to: link.getAttribute('href'), answers: ctx.readAnswers() }).toStrictEqual({
    to: '/approvals',
    answers: [{ questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' }],
  });
});

test('it takes no press on the next card for a moment, so a double press answers one card', async () => {
  const ctx = setupTest();
  const cause = [{ type: 'threads.thread', id: 'thread-1' }];

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', cause, raisedAtMs: 1 }),
    buildMockQuestion({ id: 'question-2', cause, raisedAtMs: 2 }),
  ]);

  const rendered = ctx.renderThread();

  await rendered.findByRole('link', { name: 'Approvals (1 more)' });

  ctx.passWait();

  await ctx.user.click(rendered.getByRole('button', { name: 'Dismiss' }));

  const buttons = ['Dismiss', 'Water', 'Reject'].map((name) =>
    rendered.getByRole('button', { name }),
  );

  const areOffAtFirst = buttons.map((button) => button.closest('[disabled]') !== null);

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  const early = ctx.readAnswers();

  ctx.passWait();

  await ctx.user.click(rendered.getByRole('button', { name: 'Water' }));

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  expect({ areOffAtFirst, early, answers: ctx.readAnswers() }).toStrictEqual({
    areOffAtFirst: [true, true, true],
    early: [],
    answers: [{ questionID: 'question-1', choice: 'approve', seenDescriptionVersion: 'version-1' }],
  });
});

test('it shows no card that came from another thread, or from none', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', cause: [{ type: 'threads.thread', id: 'thread-2' }] }),
    buildMockQuestion({ id: 'question-2' }),
  ]);

  const rendered = ctx.renderThread();

  await rendered.findByText('the thread');

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('kernel.questions');
  });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-3', cause: [{ type: 'threads.thread', id: 'thread-1' }] }),
    buildMockQuestion({ id: 'question-1', cause: [{ type: 'threads.thread', id: 'thread-2' }] }),
    buildMockQuestion({ id: 'question-2' }),
  ]);

  ctx.pushEvent('kernel.question-raised');

  // Only the card of this thread shows, with no others counted.
  await rendered.findByRole('link', { name: 'Approvals' });

  expect(rendered.getAllByRole('region', { hidden: true })).toHaveLength(1);
});

test('it takes away the card of a thread once you leave the page, and shows it whole when you are back', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'thread-1' }] }),
  ]);

  const rendered = ctx.renderThread();

  await rendered.findByRole('complementary', { name: 'Approval' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Change pages' }));

  const isShownElsewhere = rendered.queryByRole('complementary') !== null;

  await ctx.user.click(rendered.getByRole('button', { name: 'Change pages' }));

  const back = await rendered.findByRole('button', { name: 'Water' });

  expect({ isShownElsewhere, back: back.textContent }).toStrictEqual({
    isShownElsewhere: false,
    back: 'Water',
  });
});

test('it keeps a card that pops up above every page as you change pages, with what you typed', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'garden/walk-1' }] }),
  ]);

  const rendered = ctx.renderThread();

  const reject = await rendered.findByRole('button', { name: 'Reject' });

  ctx.passWait();

  await ctx.user.click(reject);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note (optional)' }), 'Not today');
  await ctx.user.click(rendered.getByRole('button', { name: 'Change pages' }));
  await rendered.findByText('another page');

  expect(rendered.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('Not today');
});

test('it keeps an answered card above every page, with what became of it, until you dismiss it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'garden/walk-1' }] }),
  ]);

  const rendered = ctx.renderThread();

  const approve = await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();
  ctx.stub.updateValue('kernel.questions', []);

  await ctx.user.click(approve);

  const ended = await rendered.findByRole('status');

  const text = ended.textContent;

  await ctx.user.click(rendered.getByRole('button', { name: 'Change pages' }));

  const stays = rendered.queryByRole('status') !== null;

  await ctx.user.click(rendered.getByRole('button', { name: 'Dismiss' }));

  expect({ text, stays, isShown: rendered.queryByRole('complementary') !== null }).toStrictEqual({
    text: 'Approved. nixie ran it.',
    stays: true,
    isShown: false,
  });
});

test('it shows what became of a card again when you come back from the page of approvals', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'garden/walk-1' }] }),
  ]);

  const rendered = ctx.renderThread();

  await rendered.findByRole('button', { name: 'Water' });

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  const approve = await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();
  ctx.stub.updateValue('kernel.questions', []);

  await ctx.user.click(approve);
  await rendered.findByRole('status');
  await ctx.user.click(rendered.getByRole('link', { name: 'Approvals' }));

  await waitFor(() => {
    expect(rendered.queryByRole('complementary')).toBeNull();
  });

  await act(() => rendered.router.navigate({ to: '/garden' }));

  const ended = await rendered.findByRole('status');

  expect(ended).toHaveTextContent('Approved. nixie ran it.');
});

test.each([
  { title: 'the page of approvals', path: '/approvals' },
  { title: 'its own page', path: '/approvals/question-1' },
])(
  'it shows again what became of a card answered in another browser when you come back from $title',
  async (row) => {
    const ctx = setupTest();

    const question = buildMockQuestion({
      cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
    });

    ctx.stub.updateValue('kernel.questions', [question]);

    const rendered = ctx.renderThread();

    // Every path but the first keeps the pop-up mounted, as every path of the app does.
    await act(() => rendered.router.navigate({ to: '/garden' }));

    await rendered.findByRole('button', { name: 'Water' });

    ctx.closeQuestion(question, 'reject');
    ctx.pushEvent('kernel.question-answered');

    await rendered.findByText(/It was already answered: rejected\./u);

    await act(() => rendered.router.navigate({ to: row.path }));

    const isShownThere = rendered.queryByRole('complementary') !== null;

    await act(() => rendered.router.navigate({ to: '/files' }));

    const popup = await rendered.findByRole('complementary');

    expect({ isShownThere, text: popup.textContent }).toStrictEqual({
      isShownThere: false,
      text: expect.stringContaining('It was already answered: rejected.'),
    });
  },
);

test('it shows what became of a card you answered on the page of approvals itself', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  await rendered.findByRole('button', { name: 'Water' });

  await act(() => rendered.router.navigate({ to: '/approvals' }));

  const readsBefore = ctx.countListReads();

  ctx.closeQuestion(question, 'reject');
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(readsBefore);
  });

  await act(() => rendered.router.navigate({ to: '/files' }));

  const ended = await rendered.findByText(/It was already answered: rejected\./u);

  expect(ended).toHaveRole('status');
});

test('it shows what became of your answer when the reply comes on the page of approvals', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  const approve = await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();

  const reply = ctx.stub.hold('kernel.answer');

  await ctx.user.click(approve);

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  await act(() => rendered.router.navigate({ to: '/approvals' }));

  const readsBefore = ctx.countListReads();

  ctx.stub.updateValue('kernel.questions', []);
  reply.resolve();

  // The page reads the list again once the reply is in.
  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(readsBefore);
  });

  await act(() => rendered.router.navigate({ to: '/files' }));

  const ended = await rendered.findByRole('status');

  expect(ended).toHaveTextContent('Approved. nixie ran it.');
});

test('it shows what became of your answer when the reply comes after you left the page of approvals', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  const approve = await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();

  const reply = ctx.stub.hold('kernel.answer');

  await ctx.user.click(approve);

  await waitFor(() => {
    expect(ctx.readAnswers()).toHaveLength(1);
  });

  await act(() => rendered.router.navigate({ to: '/approvals' }));
  await act(() => rendered.router.navigate({ to: '/files' }));

  await rendered.findByRole('complementary');

  ctx.stub.updateValue('kernel.questions', []);
  reply.resolve();

  const ended = await rendered.findByText(/Approved\. nixie ran it\./u);

  expect(ended).toHaveRole('status');
});

test('it shows a card that still waits again when you come back from the page of approvals', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  await rendered.findByRole('button', { name: 'Water' });

  await act(() => rendered.router.navigate({ to: '/approvals' }));

  await waitFor(() => {
    expect(rendered.queryByRole('complementary')).toBeNull();
  });

  await act(() => rendered.router.navigate({ to: '/files' }));

  const approve = await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();

  expect(approve).toBeEnabled();
});

test('it never shows a card that came and was answered while you were on the page of approvals', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
  });

  ctx.stub.updateValue('kernel.questions', []);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));
  await act(() => rendered.router.navigate({ to: '/approvals' }));

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(0);
  });

  const readsBefore = ctx.countListReads();

  ctx.stub.updateValue('kernel.questions', [question]);
  ctx.pushEvent('kernel.question-raised');

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(readsBefore);
  });

  const readsWithCard = ctx.countListReads();

  ctx.closeQuestion(question, 'reject');
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(readsWithCard);
  });

  await act(() => rendered.router.navigate({ to: '/files' }));

  expect(rendered.queryByRole('complementary')).toBeNull();
});

test('it never shows a card you put off before this page opened, once it is answered on the page of approvals', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
    laterUntilMs: 1_800_000_600_000,
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(0);
  });

  await act(() => rendered.router.navigate({ to: '/approvals' }));

  const readsBefore = ctx.countListReads();

  ctx.closeQuestion(question, 'approve');
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(readsBefore);
  });

  await act(() => rendered.router.navigate({ to: '/files' }));

  expect(rendered.queryByRole('complementary')).toBeNull();
});

test('it keeps a card you dismissed away when it is answered on the page of approvals', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'garden/walk-1' }],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  await rendered.findByRole('button', { name: 'Water' });

  ctx.passWait();

  await ctx.user.click(rendered.getByRole('button', { name: 'Dismiss' }));

  await act(() => rendered.router.navigate({ to: '/approvals' }));

  const readsBefore = ctx.countListReads();

  ctx.closeQuestion(question, 'approve');
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    expect(ctx.countListReads()).toBeGreaterThan(readsBefore);
  });

  await act(() => rendered.router.navigate({ to: '/files' }));

  expect(rendered.queryByRole('complementary')).toBeNull();
});

test('it shows what became of a card of a thread over that thread alone, once you are back on it', async () => {
  const ctx = setupTest();

  const question = buildMockQuestion({
    cause: [{ type: 'threads.thread', id: 'thread-1' }],
  });

  ctx.stub.updateValue('kernel.questions', [question]);

  const rendered = ctx.renderThread();

  // Every path but the first keeps the pop-up mounted, as every path of the app does.
  await act(() => rendered.router.navigate({ to: '/garden' }));

  await rendered.findByRole('button', { name: 'Water' });

  ctx.closeQuestion(question, 'reject');
  ctx.pushEvent('kernel.question-answered');

  await rendered.findByText(/It was already answered: rejected\./u);
  await ctx.user.click(rendered.getByRole('button', { name: 'Change pages' }));

  const isShownElsewhere = rendered.queryByRole('complementary') !== null;

  await ctx.user.click(rendered.getByRole('button', { name: 'Change pages' }));

  const ended = await rendered.findByText(/It was already answered: rejected\./u);

  expect({ isShownElsewhere, role: ended.getAttribute('role') }).toStrictEqual({
    isShownElsewhere: false,
    role: 'status',
  });
});

test('it shows no card over the page of approvals, which holds it already', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'garden/walk-1' }] }),
  ]);

  const rendered = ctx.renderThread();

  const approvals = await rendered.findByRole('link', { name: 'Approvals' });

  await ctx.user.click(approvals);

  await waitFor(() => {
    expect(rendered.router.state.location.pathname).toBe('/approvals');
  });

  expect(rendered.queryByRole('complementary')).toBeNull();
});

test('it keeps the card in front while it waits, with what you typed, when a newer one comes', async () => {
  const ctx = setupTest();
  const cause = [{ type: 'threads.thread', id: 'thread-1' }];
  const older = buildMockQuestion({ id: 'question-1', cause, raisedAtMs: 1 });

  const newer = buildMockQuestion({
    id: 'question-2',
    cause,
    raisedAtMs: 2,
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the bean bed', fields: [] },
      version: 'version-1',
    },
  });

  ctx.stub.updateValue('kernel.questions', [older]);

  const rendered = ctx.renderThread();

  const reject = await rendered.findByRole('button', { name: 'Reject' });

  ctx.passWait();

  await ctx.user.click(reject);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note (optional)' }), 'Not today');

  ctx.stub.updateValue('kernel.questions', [older, newer]);
  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('link', { name: 'Approvals (1 more)' });

  expect({
    sentences: rendered.getAllByRole('region').map((card) => card.textContent),
    note: rendered.getByRole('textbox', { name: 'Note (optional)' }),
  }).toStrictEqual({
    sentences: [expect.stringMatching(/^Water the tomato bed/u)],
    note: expect.objectContaining({ value: 'Not today' }),
  });
});

test('it keeps what you typed in a card while another is in front', async () => {
  const ctx = setupTest();
  const cause = [{ type: 'threads.thread', id: 'thread-1' }];
  const older = buildMockQuestion({ id: 'question-1', cause, raisedAtMs: 1 });
  const newer = buildMockQuestion({ id: 'question-2', cause, raisedAtMs: 2 });

  ctx.stub.updateValue('kernel.questions', [older]);

  const rendered = ctx.renderThread();

  const reject = await rendered.findByRole('button', { name: 'Reject' });

  ctx.passWait();

  await ctx.user.click(reject);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Note (optional)' }), 'Not today');

  // It ends on another device, so the newer one comes to the front.
  ctx.stub.updateValue('kernel.questions', [newer]);
  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('button', { name: 'Water' });

  // nixie asks about the first one again.
  ctx.stub.updateValue('kernel.questions', [older, newer]);
  ctx.pushEvent('kernel.question-raised');

  await rendered.findByRole('link', { name: 'Approvals (1 more)' });

  ctx.passWait();

  await ctx.user.click(rendered.getByRole('button', { name: 'Dismiss' }));

  const note = await rendered.findByRole('textbox', { name: 'Note (optional)' });

  expect(note).toHaveValue('Not today');
});

test('it hides a card you dismiss through a reload, answers nothing, and shows the next', async () => {
  const ctx = setupTest();
  const cause = [{ type: 'threads.thread', id: 'thread-1' }];

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', cause, raisedAtMs: 1 }),
    buildMockQuestion({ id: 'question-2', cause, raisedAtMs: 2 }),
  ]);

  const rendered = ctx.renderThread();

  await rendered.findByRole('link', { name: 'Approvals (1 more)' });

  ctx.passWait();

  await ctx.user.click(rendered.getByRole('button', { name: 'Dismiss' }));

  const isNextShown = rendered.queryByRole('link', { name: 'Approvals' }) !== null;

  rendered.unmount();

  const reloaded = ctx.renderThread();

  await reloaded.findByRole('link', { name: 'Approvals' });

  ctx.passWait();

  await ctx.user.click(reloaded.getByRole('button', { name: 'Dismiss' }));

  expect({
    isNextShown,
    isShown: reloaded.queryByRole('complementary') !== null,
    answers: ctx.readAnswers(),
  }).toStrictEqual({ isNextShown: true, isShown: false, answers: [] });
});

test('it shows the next card once you answered the one in front, and what became of one when none waits', async () => {
  const ctx = setupTest();
  const cause = [{ type: 'threads.thread', id: 'thread-1' }];

  const older = buildMockQuestion({
    id: 'question-1',
    cause,
    raisedAtMs: 1,
    description: {
      kind: 'drawn',
      value: { sentence: 'Water the bean bed', fields: [] },
      version: 'version-1',
    },
  });

  const newer = buildMockQuestion({ id: 'question-2', cause, raisedAtMs: 2 });

  ctx.stub.updateValue('kernel.questions', [older, newer]);

  const rendered = ctx.renderThread();

  const popup = await rendered.findByRole('complementary', { name: 'Approval' });

  const first = within(popup).getByRole('button', { name: 'Water' });

  ctx.passWait();

  await waitFor(() => {
    expect(first).toBeEnabled();
  });

  ctx.stub.updateValue('kernel.questions', [older]);

  await ctx.user.click(first);

  const next = await within(popup).findByText('Water the bean bed');

  const isEndedHidden = within(popup).queryByRole('status') === null;

  ctx.passWait();

  await waitFor(() => {
    expect(within(popup).getByRole('button', { name: 'Water' })).toBeEnabled();
  });

  ctx.stub.updateValue('kernel.questions', []);

  await ctx.user.click(within(popup).getByRole('button', { name: 'Water' }));

  const ended = await within(popup).findByRole('status');

  expect({ next: next.tagName, isEndedHidden, ended: ended.textContent }).toStrictEqual({
    next: 'P',
    isEndedHidden: true,
    ended: 'Approved. nixie ran it.',
  });

  // An undo on the ended card takes no press meant for the card before it.
  expect(ended.closest('fieldset')).toBeDisabled();

  ctx.passWait();

  expect(ended.closest('fieldset')).toBeEnabled();
});
