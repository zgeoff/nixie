import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { QuestionPage } from './question-page.tsx';

function setupTest() {
  return { user: userEvent.setup(), stub: buildStubNixie({ 'kernel.actors': [] }) };
}

test('it shows the one card whole, read by its ID', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ id: 'question-7' })]);

  const rendered = renderWithRouter(<QuestionPage questionID="question-7" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByRole('button', { name: 'Water' });

  const read = ctx.stub.calls.find((call) => call.operation === 'kernel.questions');

  expect({
    input: read?.input,
    hasLine: rendered.queryByRole('button', { name: 'Water the tomato bed' }) !== null,
  }).toStrictEqual({ input: { questionID: 'question-7' }, hasLine: false });
});

test('it shows a card that had closed before you opened the page, with no buttons', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ state: { kind: 'withdrawn', by: { kind: 'asker' }, atMs: 1 } }),
  ]);

  const rendered = renderWithRouter(<QuestionPage questionID="question-1" />, {
    nixie: ctx.stub.nixie,
  });

  const ended = await rendered.findByText(/^It was withdrawn/u);

  expect({
    words: ended.textContent,
    buttons: rendered.queryAllByRole('button').length,
  }).toStrictEqual({
    words: 'It was withdrawn before anyone answered. See Activity for how it ended.',
    buttons: 0,
  });
});

test('it says when the card did not load, and not that nixie has none', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.questions', { kind: 'stopped', hasBegun: false });

  const rendered = renderWithRouter(<QuestionPage questionID="question-7" />, {
    nixie: ctx.stub.nixie,
  });

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe(
    'The action did not load. nixie is stopping or has not started. Try again in a moment.',
  );
});

test('it retries a failed approval link without leaving the page', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.questions', { kind: 'stopped', hasBegun: false });

  const rendered = renderWithRouter(<QuestionPage questionID="question-7" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByRole('alert');

  ctx.stub.updateValue('kernel.questions', [buildMockQuestion({ id: 'question-7' })]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Try again' }));

  const choice = await rendered.findByRole('button', { name: 'Water' });

  expect({ label: choice.textContent, error: rendered.queryByRole('alert') }).toStrictEqual({
    label: 'Water',
    error: null,
  });
});

test('it says so when nixie has no such card', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', []);

  const rendered = renderWithRouter(<QuestionPage questionID="question-9" />, {
    nixie: ctx.stub.nixie,
  });

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    'nixie has no action to approve with this ID.',
  );
});
