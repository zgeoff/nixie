import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { agentsModule } from '../../../modules/index.ts';
import { YouContext } from '../../../system/actors/you-context.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { buildStubDevice } from '../../../system/test-utils/build-stub-device.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { scheduledThreadsModule } from '../schedule/scheduled-threads-module.ts';
import { ThreadSidebar } from './thread-sidebar.tsx';
import { threadsModule } from './threads-module.tsx';
import { ThreadsPage } from './threads-page.tsx';

test('it shows home once, alongside recent threads and scheduled openings', async () => {
  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'conversation',
          subject: 'Original',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
        {
          threadID: 'bridge',
          subject: 'Bridge repairs',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(<ThreadSidebar />, {
    nixie: stub.nixie,
    modules: [conversationModule, scheduledThreadsModule],
  });

  await rendered.findByRole('link', { name: 'Bridge repairs' });

  expect(rendered.getAllByRole('link').map((link) => link.getAttribute('href'))).toStrictEqual([
    '/threads/new',
    '/',
    '/threads/bridge',
    '/threads',
    '/threads/scheduled',
  ]);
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

  const rendered = renderWithRouter(<ThreadSidebar />, {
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

test('it names home after the agent in its inbox even when another agent is the default', async () => {
  const stub = buildStubNixie({
    'agents.list': {
      agents: [
        { agentID: 'spruce', name: 'Spruce', state: 'active' },
        { agentID: 'cedar', name: 'Cedar', state: 'active' },
      ],
      defaultAgentID: 'spruce',
    },
    'conversation.list': { items: [], next: 'earlier' },
    'conversation.read-thread': {
      thread: {
        threadID: 'conversation',
        subject: 'Main conversation',
        heartbeatMinutes: null,
        membershipVersion: 2,
        participants: [
          {
            agentID: 'spruce',
            inboxID: 'second',
            membershipID: 'two',
            threadID: 'conversation',
            model: null,
          },
          {
            agentID: 'cedar',
            inboxID: 'conversation',
            membershipID: 'one',
            threadID: 'conversation',
            model: null,
          },
        ],
      },
      messages: [],
      next: null,
    },
  });

  const page = renderWithRouter(<ThreadSidebar />, {
    nixie: stub.nixie,
    modules: [conversationModule, agentsModule],
  });

  const home = await page.findByRole('link', { name: 'Cedar' });

  expect(home).toHaveAttribute('href', '/');
});

test('it shows a custom home title in the sidebar and archive even beyond the recent threads', async () => {
  const stub = buildStubNixie({
    'conversation.list': { items: [], next: 'earlier' },
    'conversation.read-thread': {
      thread: {
        threadID: 'conversation',
        subject: 'Morning plans',
        heartbeatMinutes: null,
        hasCustomTitle: true,
        membershipVersion: 1,
        participants: [],
      },
      messages: [],
      next: null,
    },
  });

  const rendered = renderWithRouter(
    <>
      <ThreadSidebar />
      <ThreadsPage />
    </>,
    { nixie: stub.nixie, modules: [conversationModule] },
  );

  const links = await rendered.findAllByRole('link', { name: 'Morning plans' });

  expect(links.map((link) => link.getAttribute('href'))).toStrictEqual(['/', '/']);
});

test('it refreshes an older pin after another tab renames the thread', async () => {
  const streams = buildLiveStreams();

  const thread = {
    threadID: 'clay',
    subject: 'Clay types',
    heartbeatMinutes: 20,
    membershipVersion: 1,
    participants: [],
  };

  const stub = buildStubNixie({
    'conversation.list': { items: [], next: 'earlier' },
    'conversation.read-thread': { thread, messages: [], next: null },
  });

  stub.nixie.storage.write('nixie:thread-pin:actor-you:clay', '1');

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ThreadSidebar />
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [threadsModule],
    },
  );

  await rendered.findByRole('link', { name: 'Clay types' });

  stub.updateValue('conversation.read-thread', {
    thread: { ...thread, subject: 'Clay for plates', hasCustomTitle: true },
    messages: [],
    next: null,
  });

  streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'clay-feed' });

  await rendered.findByRole('link', { name: 'Clay for plates' });

  stub.updateValue('conversation.read-thread', {
    thread: { ...thread, subject: 'Clay for bowls', hasCustomTitle: true },
    messages: [],
    next: null,
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.thread-renamed',
      subject: { type: 'conversation.thread', id: 'clay' },
      clear: { reset: false },
    }),
  });

  const pin = await rendered.findByRole('link', { name: 'Clay for bowls' });

  expect(pin).toHaveAttribute('href', '/threads/clay');
});

test('it pins a thread from the full list without writing the subject to storage', async () => {
  const device = buildStubDevice();

  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'loft',
          subject: 'Loft drawings',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(
    <>
      <ThreadSidebar />
      <ThreadsPage />
    </>,
    {
      nixie: { ...stub.nixie, storage: device.buildTab() },
    },
  );

  const user = userEvent.setup();

  const list = await rendered.findByRole('main');
  const button = await within(list).findByRole('button', { name: 'Pin Loft drawings' });

  await user.click(button);

  const pinned = await rendered.findByRole('list', { name: 'Pinned' });

  expect(within(pinned).getByRole('link', { name: 'Loft drawings' })).toHaveAttribute(
    'href',
    '/threads/loft',
  );

  expect([...device.texts]).toStrictEqual([['nixie:thread-pin:actor-you:loft', '1']]);
  expect(within(rendered.getByRole('list', { name: 'Recent' })).queryByRole('link')).toBeNull();
});

test('it updates the desktop sidebar when you pin in the mobile drawer', async () => {
  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'draft',
          subject: 'Postcard draft',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(
    <>
      <nav aria-label="Desktop">
        <ThreadSidebar />
      </nav>
      <nav aria-label="Mobile">
        <ThreadSidebar />
      </nav>
    </>,
    { nixie: stub.nixie },
  );

  const user = userEvent.setup();

  const mobile = await rendered.findByRole('navigation', { name: 'Mobile' });
  const pin = await within(mobile).findByRole('button', { name: 'Pin Postcard draft' });

  await user.click(pin);

  const desktop = rendered.getByRole('navigation', { name: 'Desktop' });

  const list = await within(desktop).findByRole('list', { name: 'Pinned' });

  expect(within(list).getByRole('link', { name: 'Postcard draft' })).toHaveAttribute(
    'href',
    '/threads/draft',
  );
});

test('it reads a pinned subject outside the first page and lets you unpin it', async () => {
  const stub = buildStubNixie({
    'conversation.list': { items: [], next: 'earlier' },
    'conversation.read-thread': {
      thread: {
        threadID: 'arch',
        subject: 'Arch measurements',
        heartbeatMinutes: null,
        participants: [],
        membershipVersion: 1,
      },
      messages: [],
      next: null,
    },
  });

  stub.nixie.storage.write('nixie:thread-pin:actor-you:arch', '1');

  const rendered = renderWithRouter(<ThreadSidebar />, { nixie: stub.nixie });
  const user = userEvent.setup();

  const button = await rendered.findByRole('button', { name: 'Unpin Arch measurements' });

  await user.click(button);

  expect(rendered.queryByRole('list', { name: 'Pinned' })).toBeNull();
  expect(stub.nixie.storage.listKeys('nixie:thread-pin:')).toStrictEqual([]);
});

test('it keeps an older pin and offers to read it again when its next read fails', async () => {
  const streams = buildLiveStreams();

  const thread = {
    threadID: 'clay',
    subject: 'Clay types',
    heartbeatMinutes: 20,
    membershipVersion: 1,
    participants: [],
  };

  const stub = buildStubNixie({
    'conversation.list': { items: [], next: 'earlier' },
    'conversation.read-thread': { thread, messages: [], next: null },
  });

  stub.nixie.storage.write('nixie:thread-pin:actor-you:clay', '1');

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ThreadSidebar />
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [threadsModule],
    },
  );

  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Clay types' });

  stub.updateResult('conversation.read-thread', { kind: 'stopped', hasBegun: false });
  streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'clay-feed' });
  const pinned = within(rendered.getByRole('list', { name: 'Pinned' }));

  const retry = await pinned.findByRole('button', { name: 'Try again' });

  expect(pinned.getByRole('link', { name: 'Clay types' })).toBeVisible();

  stub.updateValue('conversation.read-thread', {
    thread: { ...thread, subject: 'Clay for plates' },
    messages: [],
    next: null,
  });

  await user.click(retry);
  await pinned.findByRole('link', { name: 'Clay for plates' });

  expect(retry).not.toBeInTheDocument();
});

test('it keeps the last threads when a new search fails', async () => {
  const stub = buildStubNixie(
    {
      'conversation.list': {
        items: [
          {
            threadID: 'clay',
            subject: 'Clay types',
            heartbeatMinutes: null,
            membershipVersion: 1,
            participants: [],
            messageID: 'clay-message',
          },
        ],
        next: null,
      },
    },
    { 'conversation.find': { kind: 'stopped', hasBegun: false } },
  );

  const rendered = renderWithRouter(<ThreadSidebar />, { nixie: stub.nixie });
  const user = userEvent.setup();

  await rendered.findByRole('link', { name: 'Clay types' });
  await user.type(rendered.getByRole('searchbox', { name: 'Find a thread' }), 'kiln{Enter}');

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    /^The threads did not load\./u,
  );

  expect(rendered.getByRole('link', { name: 'Clay types' })).toBeVisible();
  expect(rendered.getByRole('heading', { name: 'Earlier threads' })).toBeVisible();
});

test('it keeps other actors’ pins private and leaves out destinations that are absent', async () => {
  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'plans',
          subject: 'Studio plans',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  stub.nixie.storage.write('nixie:thread-pin:actor-you:plans', '1');

  const rendered = renderWithRouter(
    <YouContext value={{ id: 'other', label: 'Other' }}>
      <ThreadSidebar />
    </YouContext>,
    { nixie: stub.nixie },
  );

  await rendered.findByRole('button', { name: 'Pin Studio plans' });

  expect(rendered.queryByRole('list', { name: 'Pinned' })).toBeNull();
  expect(rendered.queryByRole('link', { name: 'Main conversation' })).toBeNull();
  expect(rendered.queryByRole('link', { name: 'View scheduled threads' })).toBeNull();
});

test('it finds older threads by subject and returns to recent threads on clear', async () => {
  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'latest',
          subject: 'Water colours',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
    'conversation.find': {
      items: [
        {
          threadID: 'paint',
          subject: 'Oil paints',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  const user = userEvent.setup();
  const timer = buildStubTimer();

  const rendered = renderWithRouter(<ThreadSidebar />, {
    nixie: { ...stub.nixie, startTimer: timer.startTimer },
  });

  const search = await rendered.findByRole('searchbox', { name: 'Find a thread' });

  await user.type(search, ' oil ');

  expect(stub.calls.filter((call) => call.operation === 'conversation.find')).toHaveLength(0);

  act(() => {
    timer.advance(500);
  });

  await rendered.findByRole('link', { name: 'Oil paints' });
  await user.type(search, 'pastels');
  await user.clear(search);

  act(() => {
    timer.advance(1000);
  });

  const recent = await rendered.findByRole('link', { name: 'Water colours' });

  expect(recent).toHaveAttribute('href', '/threads/latest');

  expect(
    stub.calls.filter((call) => call.operation === 'conversation.find').map((call) => call.input),
  ).toStrictEqual([{ query: 'oil' }]);
});

test('it reports a failed pin when the browser refuses storage', async () => {
  const device = buildStubDevice();

  device.refuses.texts = true;

  const stub = buildStubNixie({
    'conversation.list': {
      items: [
        {
          threadID: 'boots',
          subject: 'Hiking boots',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  const user = userEvent.setup();

  const rendered = renderWithRouter(<ThreadSidebar />, {
    nixie: { ...stub.nixie, storage: device.buildTab() },
  });

  const button = await rendered.findByRole('button', { name: 'Pin Hiking boots' });

  await user.click(button);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Allow storage in this browser to change pins.');
  expect(rendered.queryByRole('list', { name: 'Pinned' })).toBeNull();
});

test('it keeps the home conversation in reach while you search and pages past recent pins', async () => {
  const latest = {
    threadID: 'sails',
    subject: 'Canvas sails',
    heartbeatMinutes: null,
    participants: [],
    membershipVersion: 1,
    messageID: null,
  };

  const older = { ...latest, threadID: 'lap', subject: 'Lap times' };

  const stub = buildStubNixie({
    'conversation.list': { items: [latest], next: 'earlier' },
    'conversation.find': { items: [older], next: null },
  });

  stub.nixie.storage.write('nixie:thread-pin:actor-you:sails', '1');

  const user = userEvent.setup();

  const rendered = renderWithRouter(<ThreadSidebar />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  await rendered.findByRole('link', { name: 'Canvas sails' });

  stub.updateValue('conversation.list', { items: [older], next: null });

  await user.click(rendered.getByRole('button', { name: 'Show more threads' }));
  await rendered.findByRole('link', { name: 'Lap times' });
  await user.type(rendered.getByRole('searchbox', { name: 'Find a thread' }), 'lap{Enter}');

  const matches = await rendered.findByRole('list', { name: 'Search results' });

  await within(matches).findByRole('link', { name: 'Lap times' });

  expect(rendered.getByRole('link', { name: 'Main conversation' })).toHaveAttribute('href', '/');
});

test.each([
  { label: 'Find a thread', Page: ThreadSidebar },
  { label: 'Thread subject', Page: ThreadsPage },
])('it keeps matching threads in place during a slower $label search', async (row) => {
  const thread = {
    threadID: 'rocks',
    subject: 'Rock garden',
    heartbeatMinutes: null,
    membershipVersion: 1,
    participants: [],
    messageID: null,
  };

  const user = userEvent.setup();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.list': { items: [thread], next: null },
    'conversation.find': { items: [thread], next: null },
  });

  const rendered = renderWithRouter(<row.Page />, {
    nixie: { ...stub.nixie, startTimer: timer.startTimer },
  });

  const search = await rendered.findByRole('searchbox', { name: row.label });

  await user.type(search, 'rock{Enter}');
  await rendered.findByText('Results for “rock”');

  const link = await rendered.findByRole('link', { name: 'Rock garden' });

  const gate = stub.hold('conversation.find');

  await user.type(search, ' g');

  act(() => {
    timer.advance(300);
  });

  await waitFor(() => {
    expect(stub.calls.filter((call) => call.operation === 'conversation.find')).toHaveLength(2);
  });

  expect(link).toBeVisible();
  expect(search).toHaveFocus();
  expect(rendered.queryByText('Loading threads…')).toBeNull();

  gate.resolve();

  await rendered.findByText('Results for “rock g”');

  expect(rendered.getByRole('link', { name: 'Rock garden' })).toBe(link);
});

test.each([
  { path: '/?message=msg-4', name: 'Main conversation' },
  { path: '/threads/loft?message=msg-4', name: 'Loft drawings' },
])('it marks $name as current when the address names one of its messages', async (row) => {
  const stub = buildStubNixie({
    'agents.list': { agents: [], defaultAgentID: null },
    'conversation.list': {
      items: [
        {
          threadID: 'loft',
          subject: 'Loft drawings',
          heartbeatMinutes: null,
          participants: [],
          membershipVersion: 1,
          messageID: null,
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(<ThreadSidebar />, {
    nixie: stub.nixie,
    modules: [conversationModule],
  });

  await rendered.findByRole('link', { name: 'Loft drawings' });

  await act(() => rendered.router.navigate({ href: row.path }));

  await rendered.findByRole('link', { current: 'page' });

  expect(
    rendered.getAllByRole('link', { current: 'page' }).map((link) => link.textContent),
  ).toStrictEqual([row.name]);
});

test('it keeps the focus on the pin of a thread that moves between the lists', async () => {
  const stub = buildStubNixie({
    'conversation.list': {
      items: ['loft', 'roof'].map((threadID) => ({
        threadID,
        subject: `The ${threadID}`,
        heartbeatMinutes: null,
        participants: [],
        membershipVersion: 1,
        messageID: null,
      })),
      next: null,
    },
  });

  const rendered = renderWithRouter(<ThreadSidebar />, { nixie: stub.nixie });
  const user = userEvent.setup();

  const pin = await rendered.findByRole('button', { name: 'Pin The loft' });

  await user.click(pin);

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Unpin The loft' })).toHaveFocus();
  });
});
