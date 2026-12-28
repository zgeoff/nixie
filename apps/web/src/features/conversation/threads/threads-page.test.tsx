import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { buildMockThreadPage } from './test-utils/build-mock-thread-page.ts';
import { buildMockThreadSummary } from './test-utils/build-mock-thread-summary.ts';

function setupTest() {
  const stub = buildStubNixie({
    'conversation.find': {
      items: [
        buildMockThreadSummary({ threadID: 'main', subject: 'Trip', state: 'idle', isMain: true }),
        buildMockThreadSummary({ state: 'waiting' }),
        buildMockThreadSummary({ threadID: 'thread-2', subject: 'Inn', state: 'finished' }),
      ],
      next: null,
    },
    'conversation.history': buildMockThreadPage(),
    'conversation.create': {
      threadID: 'thread-9',
      startMessageID: 'msg-9',
      returnOn: 'none',
    },
    'kernel.actors': [],
  });

  return {
    stub,
    user: userEvent.setup(),
    render: () => renderLivePages({ stub, module: conversationModule, path: '/threads' }),
  };
}

test('it lists your threads with how each check stands', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByRole('link', { name: 'Ferry fares' });

  const rows = rendered
    .getAllByRole('listitem')
    .map((row) => [row.textContent, row.querySelector('a')?.getAttribute('href')]);

  expect(rows).toStrictEqual([
    ['Trip', '/'],
    ['Ferry faresWaiting', '/threads/thread-1'],
    ['InnFinished', '/threads/thread-2'],
  ]);
});

test('it starts a thread with its first message and opens it', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'First message' });

  await ctx.user.type(box, 'Compare the sailings.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Start thread' }));

  await waitFor(() => {
    invariant(
      rendered.router.state.location.pathname === '/threads/thread-9',
      'the new thread has not opened',
    );
  });

  const created = ctx.stub.calls.filter((call) => call.operation === 'conversation.create');

  expect(created).toStrictEqual([
    {
      operation: 'conversation.create',
      input: { message: 'Compare the sailings.', zone: expect.any(String) },
      clientActionID: expect.any(String),
    },
  ]);
});
