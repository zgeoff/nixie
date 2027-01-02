import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { agentsModule } from '../../../modules/index.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { ConversationProvider } from '../conversation-provider.tsx';
import { LiveTurnsContext } from '../live-turns-context.ts';
import { WorkingThreads } from './working-threads.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'conversation.list': { items: [], next: null },
    'agents.list': { agents: [], defaultAgentID: null },
  });

  const streams = buildLiveStreams();
  const nixie = { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } };

  return { stub, streams, nixie };
}

test('it links a named participant’s live work to the public thread, not the inbox', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.list', {
    items: [
      {
        threadID: 'house',
        subject: 'House plans',
        heartbeatMinutes: null,
        membershipVersion: 1,
        messageID: null,
        participants: [
          {
            agentID: 'agent-willow',
            membershipID: 'willow-member',
            threadID: 'house',
            inboxID: 'willow-inbox',
            model: null,
          },
        ],
      },
    ],
    next: null,
  });

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'agent-willow', name: 'Willow', state: 'active' }],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <WorkingThreads />
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [agentsModule], nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'house-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'willow-inbox', turnID: 'turn-1' },
  });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'feature',
      threadID: 'willow-inbox',
      name: 'workingline',
      value: 'Checking measurements',
    },
  });

  const link = await rendered.findByRole('link', { name: 'House plans' });

  expect(link).toHaveAccessibleDescription('Willow · Checking measurements');
  expect(link).toHaveAttribute('href', '/threads/house');
});

test('it drops a turn from the glance when live work ends', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <WorkingThreads />
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'garden-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByRole('link', { name: /Conversation/u });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'turn-ended',
      threadID: 'conversation',
      turnID: 'turn-1',
      outcome: 'finished',
    },
  });

  await rendered.findByText('Nothing in progress.');

  expect(rendered.queryByRole('link')).toBeNull();
});

test('it looks up a live inbox outside the first page by its public thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.list', { items: [], next: 'earlier' });

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'stencils',
      subject: 'Stencils for the mural',
      heartbeatMinutes: null,
      membershipVersion: 1,
      participants: [
        {
          agentID: 'artist',
          membershipID: 'artist-member',
          threadID: 'stencils',
          inboxID: 'artist-inbox',
          model: null,
        },
      ],
    },
    messages: [],
    next: null,
  });

  ctx.stub.updateValue('agents.list', {
    agents: [{ agentID: 'artist', name: 'Ash', state: 'active' }],
    defaultAgentID: null,
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <WorkingThreads />
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [agentsModule], nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'mural-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'artist-inbox', turnID: 'turn-1' },
  });

  const link = await rendered.findByRole('link', { name: 'Stencils for the mural' });

  expect(link).toHaveAccessibleDescription(/^Ash · /u);
  expect(link).toHaveAttribute('href', '/threads/stencils');
});

test('it shows the first two active conversations and lets you reach the rest', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const subjects = ['Orchard', 'Meadow', 'Pond', 'Springs'];

  const items = subjects.map((subject) => ({
    subject,
    threadID: subject,
    heartbeatMinutes: null,
    membershipVersion: 1,
    messageID: null,
    participants: [
      { inboxID: subject, threadID: subject, agentID: 'lark', membershipID: subject, model: null },
    ],
  }));

  ctx.stub.updateValue('conversation.list', { items, next: null });

  const turns = new Map(
    subjects.map((name) => [
      name,
      {
        turnID: name,
        retryWait:
          name === 'Orchard'
            ? { reason: 'overloaded' as const, nextAtMs: 1_800_000_000_000 }
            : null,
      },
    ]),
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <LiveTurnsContext value={turns}>
        <WorkingThreads />
      </LiveTurnsContext>
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'landscape' });

  await rendered.findByRole('link', { name: /Pond/u });

  expect(rendered.queryByRole('link', { name: /Orchard/u })).toBeNull();

  await user.click(rendered.getByRole('button', { name: 'Show all work' }));

  const waiting = rendered.getByRole('link', { name: 'Orchard' });

  expect(waiting).toHaveAttribute('href', '/threads/Orchard');
  expect(waiting).toHaveAccessibleDescription(/Waiting for the model$/u);

  expect(rendered.getByRole('link', { name: /Springs/u })).toHaveAttribute(
    'href',
    '/threads/Springs',
  );

  await user.click(rendered.getByRole('button', { name: 'Show less' }));

  expect(rendered.getAllByRole('link')).toHaveLength(2);
});

test('it waits for the stream before showing idle and hides old work on a dropped connection', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <WorkingThreads />
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  expect(rendered.getByText('Waiting for live updates…')).toBeVisible();
  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'waiting' });

  await rendered.findByText('Nothing in progress.');

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'opening' },
  });

  await rendered.findByRole('link', { name: /Conversation/u });

  ctx.streams.opened[0]?.fail(new Error('lost stream'));

  await rendered.findByText('Waiting for live updates…');

  expect(rendered.queryByRole('link')).toBeNull();
});

test('it keeps focus when a turn waits and when a shorter list loses its toggle', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const subjects = ['garden', 'workshop', 'shed'];

  const items = subjects.map((subject) => ({
    subject,
    threadID: subject,
    heartbeatMinutes: null,
    membershipVersion: 1,
    messageID: null,
    participants: [
      { inboxID: subject, threadID: subject, agentID: 'pine', membershipID: subject, model: null },
    ],
  }));

  ctx.stub.updateValue('conversation.list', { items, next: null });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <WorkingThreads />
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'farming' });

  for (const id of subjects) {
    stream?.push({ kind: 'preview', preview: { kind: 'turn-started', threadID: id, turnID: id } });
  }

  const first = await rendered.findByRole('link', { name: /garden/u });

  await user.tab();

  expect(first).toHaveFocus();

  stream?.push({
    kind: 'preview',
    preview: { kind: 'retry-wait', threadID: 'garden', reason: 'overloaded', nextAtMs: 30_000 },
  });

  await rendered.findByText('Waiting for the model');

  expect(first).toHaveFocus();

  await user.tab();
  await user.tab();

  expect(rendered.getByRole('button', { name: 'Show all work' })).toHaveFocus();

  stream?.push({
    kind: 'preview',
    preview: { kind: 'turn-ended', threadID: 'garden', turnID: 'garden', outcome: 'finished' },
  });

  await waitFor(() => {
    expect(rendered.queryByRole('button')).toBeNull();
  });

  expect(rendered.getAllByRole('link').at(-1)).toHaveFocus();
});
