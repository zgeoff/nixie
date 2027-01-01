import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { agentsModule } from '../../../modules/index.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { ConversationProvider } from '../conversation-provider.tsx';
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
    agents: [{ agentID: 'agent-willow', isOriginal: false, name: 'Willow', state: 'active' }],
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

  const link = await rendered.findByRole('link', {
    name: /House plans.*Willow.*Checking measurements/u,
  });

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

  await rendered.findByText('No active turns.');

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
    agents: [{ agentID: 'artist', name: 'Ash', state: 'active', isOriginal: false }],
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

  const link = await rendered.findByRole('link', { name: /Stencils for the mural.*Ash/u });

  expect(link).toHaveAttribute('href', '/threads/stencils');
});
