import { expect, test } from 'bun:test';
import { render, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { SignedInApp } from '../../../system/shell/signed-in-app.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildStubLock } from '../../../system/test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { buildMockThreadPage } from './test-utils/build-mock-thread-page.ts';
import { buildMockThreadSummary } from './test-utils/build-mock-thread-summary.ts';

function setupTest() {
  const stub = buildStubNixie({
    'conversation.find': {
      items: [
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
    'conversation.read': [],
    'agent.transcript': [],
    'agent.turns': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'kernel.status': { holds: [], failing: [], leftOut: [], refusedPlaces: [] },
  });

  const user = userEvent.setup();

  return {
    stub,
    user,
    render: () => renderLivePages({ stub, module: conversationModule, path: '/threads' }),

    // The whole signed-in app, on the home page. The test's browser has no address, so the app first
    // offers a link there.
    openApp: async () => {
      const rendered = render(
        <SignedInApp
          client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
          lock={buildStubLock().lock}
          modules={[conversationModule]}
          now={() => 600_000}
          onSignedOut={() => {}}
          sessionID="session-1"
          sessionSignal={stub.nixie.sessionSignal}
          you={{ id: 'actor-you', label: 'You' }}
        />,
      );

      const home = await rendered.findByRole('link', { name: 'Go to the first page' });

      await user.click(home);

      return rendered;
    },
  };
}

test('it lists the original conversation among your threads, with how each check stands', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  await rendered.findByRole('link', { name: 'Ferry fares' });

  const rows = rendered
    .getAllByRole('listitem')
    .map((row) => [row.textContent, row.querySelector('a')?.getAttribute('href')]);

  expect(rows).toStrictEqual([
    ['Conversation', '/'],
    ['Ferry faresWaiting', '/threads/thread-1'],
    ['InnFinished', '/threads/thread-2'],
  ]);
});

test('it lists the original conversation once when nixie finds it too', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.find', {
    items: [
      buildMockThreadSummary(),
      buildMockThreadSummary({ threadID: 'conversation', subject: 'Your chat', state: 'idle' }),
    ],
    next: null,
  });

  const rendered = ctx.render();

  await rendered.findByRole('link', { name: 'Ferry fares' });

  const links = within(rendered.getByRole('list', { name: 'Threads' })).getAllByRole('link');

  expect(links.map((link) => link.getAttribute('href'))).toStrictEqual(['/', '/threads/thread-1']);
});

test('it keeps one row for the original conversation as you show more threads', async () => {
  const ctx = setupTest();

  ctx.stub.updateValueByInput('conversation.find', (input) =>
    isRecord(input) && input['cursor'] === '40'
      ? { items: [buildMockThreadSummary({ threadID: 'thread-2', subject: 'Inn' })], next: null }
      : { items: [buildMockThreadSummary()], next: '40' },
  );

  const rendered = ctx.render();

  const more = await rendered.findByRole('button', { name: 'Show more threads' });

  await ctx.user.click(more);
  await rendered.findByRole('link', { name: 'Inn' });

  expect(rendered.getAllByRole('link').map((link) => link.textContent)).toStrictEqual([
    'Conversation',
    'Ferry fares',
    'Inn',
  ]);
});

test('it lists the original conversation alone until you start another thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.find', { items: [], next: null });

  const rendered = ctx.render();

  await rendered.findByText('No other threads yet.');

  expect(rendered.getByRole('listitem')).toHaveTextContent('Conversation');
});

test('it still opens the original conversation when the other threads do not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.find', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unavailable' },
  });

  const rendered = ctx.render();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The other threads did not load.');
  expect(rendered.getByRole('link', { name: 'Conversation' })).toHaveAttribute('href', '/');
});

test('it opens on the original conversation, under the one Threads entry of the bar', async () => {
  const ctx = setupTest();

  const rendered = await ctx.openApp();

  await rendered.findByRole('textbox', { name: 'Message' });

  const [bar] = rendered.getAllByRole('navigation', { name: 'Main' });

  invariant(bar !== undefined, 'the app has a bar');

  const entries = within(bar)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('aria-current')]);

  expect(entries).toStrictEqual([
    ['Threads', 'page'],
    ['Approvals', null],
    ['Activity', null],
  ]);
});

test('it switches from the original conversation to another thread and back through the list', async () => {
  const ctx = setupTest();

  const rendered = await ctx.openApp();

  await rendered.findByText('No messages yet. Write to nixie below.');
  await ctx.user.click(rendered.getByRole('link', { name: 'Threads' }));

  const other = await rendered.findByRole('link', { name: 'Ferry fares' });

  await ctx.user.click(other);
  await rendered.findByRole('heading', { name: 'Ferry fares' });

  const back = within(rendered.getByRole('main')).getByRole('link', { name: 'Threads' });

  await ctx.user.click(back);

  const original = await rendered.findByRole('link', { name: 'Conversation' });

  await ctx.user.click(original);

  await expect(
    rendered.findByText('No messages yet. Write to nixie below.'),
  ).resolves.toBeInTheDocument();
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

test('it says why a thread did not start, and keeps your message in the box', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.create', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unavailable' },
    sentence: "You can't start a thread from here.",
  });

  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'First message' });

  await ctx.user.type(box, 'Compare the sailings.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Start thread' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent("The thread did not start. You can't start a thread from here.");
  expect(box).toHaveValue('Compare the sailings.');
});

test.each([
  ['kernel.question-raised', 'waiting', 'Ferry faresWaiting'],
  ['agent.turn-ended', 'failed', 'Ferry faresFailed'],
  ['threads.finished', 'finished', 'Ferry faresFinished'],
  ['threads.interrupted', 'stopped', 'Ferry faresStopped'],
] as const)('it moves a row of the list on after %s', async (eventKind, state, row) => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.find', { items: [buildMockThreadSummary()], next: null });

  const rendered = ctx.render();

  await rendered.findByRole('link', { name: 'Ferry fares' });

  ctx.stub.updateValue('conversation.find', {
    items: [buildMockThreadSummary({ state })],
    next: null,
  });

  await rendered.readAgainAfter(eventKind, 'conversation.find');

  await waitFor(() => {
    expect(rendered.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
      'Conversation',
      row,
    ]);
  });
});
