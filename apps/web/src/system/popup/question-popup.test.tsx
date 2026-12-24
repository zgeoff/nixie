import { expect, onTestFinished, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { QuestionPopup } from './question-popup.tsx';

function setupTest() {
  onTestFinished(() => {
    globalThis.sessionStorage.clear();
  });

  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.answer': {
      kind: 'answered',
      result: { kind: 'done', actionID: 'action-1', value: null },
    },
  });

  return {
    stub,
    timer,
    user: userEvent.setup(),
    nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer },
    home: [{ name: 'garden', nav: [{ label: 'Garden', to: '/', component: () => null }] }],
  };
}

test('it shows the newest card on a page of your own, and takes a press only once it has stood a moment', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ id: 'question-1', raisedAtMs: 1 }),
    buildMockQuestion({ id: 'question-2', raisedAtMs: 2 }),
  ]);

  const rendered = renderWithRouter(<QuestionPopup />, { nixie: ctx.nixie, modules: ctx.home });

  const approve = await rendered.findByRole('button', { name: 'Water' });

  act(() => {
    ctx.timer.advance(699);
  });

  const isOffEarly = approve.hasAttribute('disabled');

  act(() => {
    ctx.timer.advance(1);
  });

  await waitFor(() => {
    expect(approve).toBeEnabled();
  });

  await ctx.user.click(approve);
  await rendered.findByText('Approved. nixie ran it.');

  const answers = ctx.stub.calls.filter((call) => call.operation === 'kernel.answer');

  expect({
    isOffEarly,
    others: rendered.queryByRole('link', { name: 'Approvals (1 more action)' }) !== null,
    next: rendered.queryByRole('button', { name: 'Next' }) !== null,
    answers: answers.map((call) => call.input),
  }).toStrictEqual({
    isOffEarly: true,
    others: true,
    next: true,
    answers: [{ questionID: 'question-2', choice: 'approve', seenDescriptionVersion: 'version-1' }],
  });
});

test('it hides a card you dismiss through a reload, and answers nothing', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  const rendered = renderWithRouter(<QuestionPopup />, { nixie: ctx.nixie, modules: ctx.home });

  const dismiss = await rendered.findByRole('button', { name: 'Dismiss' });

  const isOffEarly = dismiss.hasAttribute('disabled');

  act(() => {
    ctx.timer.advance(700);
  });

  await waitFor(() => {
    expect(dismiss).toBeEnabled();
  });

  await ctx.user.click(dismiss);

  const isShown = rendered.queryByRole('complementary') !== null;

  rendered.unmount();

  const reads = ctx.stub.calls.length;
  const reloaded = renderWithRouter(<QuestionPopup />, { nixie: ctx.nixie, modules: ctx.home });

  await waitFor(() => {
    expect(ctx.stub.calls.length).toBeGreaterThan(reads);
  });

  expect({
    isOffEarly,
    isShown,
    isShownAfterReload: reloaded.queryByRole('complementary') !== null,
    answers: ctx.stub.calls.filter((call) => call.operation === 'kernel.answer'),
  }).toStrictEqual({ isOffEarly: true, isShown: false, isShownAfterReload: false, answers: [] });
});

test('it pops up a card you put off when its time comes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ laterUntilMs: 90_000 })]);

  const rendered = renderWithRouter(<QuestionPopup />, { nixie: ctx.nixie, modules: ctx.home });

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('kernel.questions');
  });

  act(() => {
    ctx.timer.advance(89_999);
  });

  const early = rendered.queryByRole('complementary');

  await waitFor(() => {
    act(() => {
      ctx.timer.advance(1);
    });

    expect(rendered.getByRole('complementary')).toBeInTheDocument();
  });

  expect(early).toBeNull();
});

test('it stays away from the page that lists the cards', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion()]);

  const rendered = renderWithRouter(
    <>
      <p>the page</p>
      <QuestionPopup />
    </>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('the page');

  expect(ctx.stub.calls).toStrictEqual([]);
});
