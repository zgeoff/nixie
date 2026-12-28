import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { buildMockMessage } from '../test-utils/build-mock-message.ts';
import { buildMockThreadPage } from './test-utils/build-mock-thread-page.ts';
import { buildMockThreadSummary } from './test-utils/build-mock-thread-summary.ts';
import type { ThreadSummary } from './types.ts';

// The main conversation's page, holding one request that started a check.
function setupTest(check: Partial<ThreadSummary>) {
  const summary = {
    origin: { threadID: 'conversation', messageID: 'msg-asked' },
    ...check,
  };

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ messageID: 'msg-asked', text: 'Compare them.' })],
    'conversation.find': { items: [buildMockThreadSummary(summary)], next: null },
    'kernel.actors': [],
  });

  return {
    stub,
    user: userEvent.setup(),
    render: () => renderLivePages({ stub, module: conversationModule, path: '/', isFramed: true }),

    // nixie holds the check like this from the next read on.
    changeCheck: (change: Partial<ThreadSummary>) => {
      stub.updateValue('conversation.find', {
        items: [buildMockThreadSummary({ ...summary, ...change })],
        next: null,
      });
    },
  };
}

test('it shows how a check stands beside the request that started it', async () => {
  const ctx = setupTest({ state: 'waiting' });
  const rendered = ctx.render();

  const open = await rendered.findByRole('link', { name: 'Open' });

  const shown = {
    line: open.closest('li')?.textContent,
    href: open.getAttribute('href'),
    asked: ctx.stub.calls.find((call) => call.operation === 'conversation.find')?.input,
  };

  expect(shown).toStrictEqual({
    line: 'Ferry fares · Waiting Open',
    href: '/threads/thread-1',
    asked: { originThreadID: 'conversation' },
  });
});

test('it links the status of a finished check to its answer', async () => {
  const ctx = setupTest({ state: 'finished', messageID: 'msg-answer' });
  const rendered = ctx.render();

  const answer = await rendered.findByRole('link', { name: 'Open the answer' });

  expect(answer).toHaveAttribute('href', '/threads/thread-1?message=msg-answer');
});

test('it says that checks did not load when the history of one does not', async () => {
  const ctx = setupTest({ state: 'waiting' });

  ctx.stub.updateResult('conversation.history', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale' },
  });

  const rendered = ctx.render();

  await expect(
    rendered.findByText('The status of checks did not load.', { exact: false }),
  ).resolves.toBeInTheDocument();
});

test('it stays quiet about a check forgotten since it was found', async () => {
  const ctx = setupTest({ state: 'waiting' });

  ctx.stub.updateResult('conversation.history', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  const rendered = ctx.render();

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('conversation.history');
  });

  await rendered.findByRole('link', { name: 'Open' });

  expect(rendered.queryByText('The status of checks did not load.', { exact: false })).toBeNull();
});

test('it follows a check in the line under your request', async () => {
  const ctx = setupTest({ state: 'active' });
  const rendered = ctx.render();

  const open = await rendered.findByRole('link', { name: 'Open' });

  const working = open.closest('li')?.textContent;

  ctx.changeCheck({ state: 'waiting' });

  await rendered.readAgainAfter('kernel.question-raised', 'conversation.find');

  await waitFor(() => {
    expect(rendered.getByRole('link', { name: 'Open' }).closest('li')?.textContent).toBe(
      'Ferry fares · Waiting Open',
    );
  });

  ctx.changeCheck({ state: 'finished', messageID: 'msg-answer' });

  await rendered.readAgainAfter('threads.finished', 'conversation.find');

  const answer = await rendered.findByRole('link', { name: 'Open the answer' });

  expect({ working, finished: answer.closest('li')?.textContent }).toStrictEqual({
    working: 'Ferry fares · Working Open',
    finished: 'Ferry fares · Finished Open the answer',
  });
});

test('it moves on to the card of the check that your approval started', async () => {
  const ctx = setupTest({ state: 'waiting' });

  ctx.stub.updateValue('conversation.find', { items: [], next: null });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      id: 'question-start',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
      choices: [{ choice: 'approve', label: 'Start' }],
    }),
  ]);

  ctx.stub.updateValueByInput('kernel.answer', () => {
    // the check's card names the thread the check runs on, which only its history leads to
    ctx.stub.updateValue('kernel.questions', [
      buildMockQuestion({
        id: 'question-read',
        cause: [{ type: 'threads.thread', id: 'thread-inbox-7' }],
        choices: [{ choice: 'approve', label: 'Read' }],
      }),
    ]);

    ctx.stub.updateValue(
      'conversation.history',
      buildMockThreadPage({ state: 'waiting', questionIDs: ['question-read'] }),
    );

    ctx.changeCheck({});

    return { kind: 'answered', result: { kind: 'done', actionID: 'action-1', value: null } };
  });

  const rendered = ctx.render();

  const start = await rendered.findByRole('button', { name: 'Start' });

  rendered.passTime(700);

  await waitFor(() => {
    expect(start).toBeEnabled();
  });

  await ctx.user.click(start);
  await rendered.readAgainAfter('kernel.question-raised', 'conversation.find');

  const next = await rendered.findByRole('button', { name: 'Read' });

  expect({
    isNextShown: next.closest('[hidden]') === null,
    isAnsweredShown: rendered.queryByRole('button', { name: 'Start' }) !== null,
    link: rendered.getByRole('link', { name: 'Approvals' }).getAttribute('href'),
  }).toStrictEqual({ isNextShown: true, isAnsweredShown: false, link: '/approvals' });
});
