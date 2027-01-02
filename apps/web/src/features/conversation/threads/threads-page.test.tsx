import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../../system/utils/pick-field.ts';
import { conversationModule } from '../conversation-module.tsx';
import { scheduledThreadsModule } from '../schedule/scheduled-threads-module.ts';
import { threadsModule } from './threads-module.tsx';
import { ThreadsPage } from './threads-page.tsx';

test('it finds a subject and opens the public thread address', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
    'conversation.find': {
      items: [
        {
          threadID: 'river-plants',
          subject: 'River plants',
          heartbeatMinutes: null,
          messageID: 'first-message',
          membershipVersion: 1,
          participants: [],
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  const search = await rendered.findByRole('searchbox', { name: 'Thread subject' });

  await user.type(search, 'plants');
  await user.click(rendered.getByRole('button', { name: 'Find threads' }));

  const thread = await rendered.findByRole('link', { name: 'River plants' });

  await user.click(thread);

  await waitFor(() => {
    expect({
      path: rendered.router.state.location.pathname,
      inputs: stub.calls
        .filter((call) => call.operation === 'conversation.find')
        .map((call) => call.input),
    }).toStrictEqual({ path: '/threads/river-plants', inputs: [{ query: 'plants' }] });
  });
});

test('it reads the title of the main conversation again when you ask, after it did not load', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: 'earlier' },
  });

  stub.updateResult('conversation.read-thread', {
    kind: 'unreachable',
    operation: 'conversation.read-thread',
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The title did not load.');

  stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'conversation',
      subject: 'The long walk',
      hasCustomTitle: true,
      heartbeatMinutes: null,
      membershipVersion: 1,
      participants: [],
    },
    messages: [],
    next: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Try again' }));

  const home = await rendered.findByRole('link', { name: 'The long walk' });

  expect(home).toHaveAttribute('href', '/');
  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it saves the requested limit and shows if the limit has already changed again', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
    'conversation.read-wake-limit': { times: 10, isDamaged: false },
    'conversation.set-wake-limit': null,
  });

  const rendered = renderLivePages({ module: threadsModule, path: '/threads', stub });
  const user = userEvent.setup();

  const settings = await rendered.findByRole('link', { name: 'Thread settings' });

  expect(stub.calls.some((call) => call.operation === 'conversation.read-wake-limit')).toBe(false);

  await user.click(settings);

  const limit = await rendered.findByRole('textbox', {
    name: 'Wake limit',
  });

  expect(rendered.router.state.location.pathname).toBe('/thread-settings');

  await user.clear(limit);
  await user.type(limit, '12');

  stub.updateValue('conversation.read-wake-limit', { times: 13, isDamaged: false });

  await user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('The limit changed again. Check the current value above.');

  expect(rendered.queryByText('Saved.')).toBeNull();

  expect({
    writes: stub.calls
      .filter((call) => call.operation === 'conversation.set-wake-limit')
      .map((call) => call.input),
  }).toStrictEqual({ writes: [{ times: 12 }] });

  expect(limit).toHaveValue('13');

  await user.click(rendered.getByRole('link', { name: 'Back to threads' }));
  await rendered.findByRole('heading', { name: 'Threads' });

  expect(rendered.router.state.location.pathname).toBe('/threads');
});

test('it opens scheduled threads from the thread list', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [scheduledThreadsModule],
  });

  const user = userEvent.setup();

  const scheduled = await rendered.findByRole('link', { name: 'Scheduled threads' });

  await user.click(scheduled);

  await waitFor(() => {
    expect(rendered.router.state.location.pathname).toBe('/threads/scheduled');
  });
});

test('it shows the conversation once the threads load, so its link never moves under your click', async () => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': { items: [], next: null },
  });

  const gate = stub.hold('conversation.list');

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  await rendered.findByText('Loading threads…');

  const early = rendered.queryByRole('link', { name: 'Conversation' });

  gate.resolve();

  const link = await rendered.findByRole('link', { name: 'Conversation' });

  expect({ early, loading: rendered.queryByText('Loading threads…') }).toStrictEqual({
    early: null,
    loading: null,
  });

  expect(link).toHaveAttribute('href', '/');
});

test('it keeps the main conversation first as you load older threads', async () => {
  const recent = {
    threadID: 'dunes',
    subject: 'Sand dunes',
    heartbeatMinutes: null,
    membershipVersion: 1,
    messageID: null,
    participants: [],
  };

  const stub = buildStubNixie({
    'conversation.list': { items: [recent], next: 'before-dunes' },
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Sand dunes' });

  stub.updateValue('conversation.list', {
    items: [
      { ...recent, threadID: 'tidal', subject: 'Tidal pools' },
      { ...recent, threadID: 'conversation', subject: 'Conversation' },
    ],
    next: null,
  });

  await user.click(rendered.getByRole('button', { name: 'Show more threads' }));
  await rendered.findByRole('link', { name: 'Tidal pools' });

  const rows = within(rendered.getByRole('list', { name: 'Threads' }));

  expect(rows.getAllByRole('link').map((link) => link.getAttribute('href'))).toStrictEqual([
    '/',
    '/threads/dunes',
    '/threads/tidal',
  ]);
});

test('it asks for the page that failed when you try again', async () => {
  const item = {
    threadID: 'dunes',
    subject: 'Sand dunes',
    heartbeatMinutes: null,
    membershipVersion: 1,
    messageID: null,
    participants: [],
  };

  const stub = buildStubNixie({
    'conversation.list': { items: [item], next: 'before-dunes' },
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Sand dunes' });

  stub.updateResult('conversation.list', { kind: 'stopped', hasBegun: false });

  await user.click(rendered.getByRole('button', { name: 'Show more threads' }));

  const failure = await rendered.findByText(/^More threads did not load\./u);

  stub.updateValue('conversation.list', {
    items: [{ ...item, threadID: 'tidal', subject: 'Tidal pools' }],
    next: null,
  });

  const readsBefore = stub.calls.filter((call) => call.operation === 'conversation.list').length;

  await user.click(rendered.getByRole('button', { name: 'Show more threads' }));
  await rendered.findByRole('link', { name: 'Tidal pools' });

  expect(failure).not.toBeInTheDocument();
  expect(rendered.getByRole('link', { name: 'Sand dunes' })).toBeVisible();

  expect(
    stub.calls
      .filter((call) => call.operation === 'conversation.list')
      .slice(readsBefore)
      .map((call) => pickField(call.input, 'cursor')),
  ).toStrictEqual(['before-dunes']);
});

test('it shows pins from beyond the first page and lets you search across all threads and return', async () => {
  const earlier = {
    threadID: 'pond',
    subject: 'Lily pond',
    heartbeatMinutes: null,
    membershipVersion: 1,
    participants: [],
  };

  const recent = { ...earlier, threadID: 'hedge', subject: 'Beech hedge', messageID: null };

  const stub = buildStubNixie({
    'conversation.list': { items: [recent], next: 'older' },
    'conversation.find': { items: [recent], next: null },
  });

  const home = {
    ...earlier,
    threadID: 'conversation',
    subject: 'Kitchen plans',
    hasCustomTitle: true as const,
  };

  stub.updateValueByInput('conversation.read-thread', (input) => {
    const thread = pickField(input, 'threadID') === 'conversation' ? home : earlier;

    return { thread, messages: [], next: null };
  });

  stub.nixie.storage.write('nixie:thread-pin:actor-you:pond', '1');

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Beech hedge' });
  await user.click(rendered.getByRole('button', { name: 'Pinned' }));

  const pin = await rendered.findByRole('link', { name: 'Lily pond' });

  expect(pin).toHaveAttribute('href', '/threads/pond');
  expect(rendered.queryByRole('link', { name: 'Beech hedge' })).toBeNull();
  expect(rendered.queryByRole('button', { name: 'Show more threads' })).toBeNull();

  const search = rendered.getByRole('searchbox', { name: 'Thread subject' });

  await user.type(search, 'hedge{Enter}');
  await rendered.findByRole('link', { name: 'Beech hedge' });

  expect(rendered.queryByRole('link', { name: 'Lily pond' })).toBeNull();

  await user.keyboard('{Escape}');

  const unpin = await rendered.findByRole('button', { name: 'Unpin Lily pond' });

  await user.click(unpin);
  await rendered.findByText(/No pinned threads/u);

  expect(rendered.getByRole('button', { name: 'Pinned' })).toHaveAttribute('aria-pressed', 'true');

  await user.click(rendered.getByRole('button', { name: 'All' }));
  await rendered.findByRole('link', { name: 'Beech hedge' });

  const restoredHome = await rendered.findByRole('link', { name: 'Kitchen plans' });

  expect(restoredHome).toHaveAttribute('href', '/');
  expect(rendered.queryByRole('link', { name: 'Lily pond' })).toBeNull();
});

test('it reads only the next group of older pins when you ask to see more', async () => {
  const stub = buildStubNixie({
    'conversation.list': { items: [], next: null },
  });

  const pins = Array.from({ length: 11 }, (_, index) => `plan-${index}`);

  for (const id of pins) {
    stub.nixie.storage.write(`nixie:thread-pin:actor-you:${id}`, '1');
  }

  stub.updateValueByInput('conversation.read-thread', (input) => {
    const threadID = String(pickField(input, 'threadID'));

    return {
      thread: {
        threadID,
        subject: `Building ${threadID}`,
        heartbeatMinutes: null,
        membershipVersion: 1,
        participants: [],
      },
      messages: [],
      next: null,
    };
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Conversation' });
  await user.click(rendered.getByRole('button', { name: 'Pinned' }));
  await rendered.findByRole('link', { name: 'Building plan-9' });

  expect(stub.calls.filter((call) => call.operation === 'conversation.read-thread')).toHaveLength(
    10,
  );

  expect(rendered.queryByRole('link', { name: 'Building plan-10' })).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Show more pins' }));
  await rendered.findByRole('link', { name: 'Building plan-10' });

  expect(rendered.queryByRole('button', { name: 'Show more pins' })).toBeNull();
});

test('it lets you remove a pin for a thread you can no longer open', async () => {
  const stub = buildStubNixie(
    { 'conversation.list': { items: [], next: null } },
    {
      'conversation.read-thread': {
        kind: 'failed',
        actionID: 'read-lost',
        reason: 'Thread missing',
      },
    },
  );

  stub.nixie.storage.write('nixie:thread-pin:actor-you:lost', '1');

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Conversation' });
  await user.click(rendered.getByRole('button', { name: 'Pinned' }));

  const remove = await rendered.findByRole('button', { name: 'Unpin Unavailable thread' });

  expect(rendered.queryByRole('link', { name: 'Unavailable thread' })).toBeNull();

  await user.click(remove);
  await rendered.findByText(/No pinned threads/u);

  expect(stub.nixie.storage.listKeys('nixie:thread-pin:')).toStrictEqual([]);
});

test('it omits the main conversation in both lists when home belongs to another module', async () => {
  const home = {
    threadID: 'conversation',
    subject: 'Conversation',
    heartbeatMinutes: null,
    membershipVersion: 1,
    messageID: null,
    participants: [],
  };

  const row = { ...home, threadID: 'market', subject: 'Market day' };

  const stub = buildStubNixie({
    'conversation.list': { items: [row], next: null },
    'conversation.find': { items: [home], next: null },
  });

  const rendered = renderWithRouter(<ThreadsPage />, {
    nixie: stub.nixie,
    modules: [threadsModule],
  });

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Market day' });

  expect(rendered.queryByRole('link', { name: 'Conversation' })).toBeNull();

  await user.type(
    rendered.getByRole('searchbox', { name: 'Thread subject' }),
    'Conversation{Enter}',
  );

  await rendered.findByText('No threads found.');

  expect(rendered.queryByRole('link', { name: 'Conversation' })).toBeNull();
});

test('it describes each same-named thread using its participants and model', async () => {
  const items = ['elm', 'spruce'].map((threadID) => ({
    threadID,
    subject: 'Path survey',
    heartbeatMinutes: null,
    membershipVersion: 1,
    messageID: null,
    participants: [
      { threadID, inboxID: threadID, agentID: threadID, membershipID: threadID, model: threadID },
    ],
  }));

  const stub = buildStubNixie({ 'conversation.list': { items, next: null } });
  const rendered = renderWithRouter(<ThreadsPage />, { nixie: stub.nixie });

  const links = await rendered.findAllByRole('link', { name: 'Path survey' });

  expect(links[0]).toHaveAccessibleDescription('Agent · elm');
  expect(links[1]).toHaveAccessibleDescription('Agent · spruce');
});
