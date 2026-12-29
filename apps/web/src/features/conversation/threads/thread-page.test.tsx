import { expect, mock, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { agentsModule, modelsModule } from '../../../modules/index.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { PopupThreadsProvider } from '../../../system/questions/popup-threads-provider.tsx';
import { QuestionPopup } from '../../../system/questions/question-popup.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import type { ReadInspectedInput } from '../../../system/timeline/inspection/types.ts';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { ThreadDraftsProvider } from './thread-drafts-provider.tsx';
import { ThreadPage } from './thread-page.tsx';
import { threadsModule } from './threads-module.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'conversation.read-thread': {
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        membershipVersion: 3,
        participants: [
          {
            threadID: 'orchard',
            inboxID: 'orchard-inbox',
            agentID: 'agent-larch',
            membershipID: 'orchard-member',
            model: 'clear',
          },
        ],
      },
      messages: [],
      next: null,
    },
    'agents.list': {
      agents: [{ agentID: 'agent-larch', name: 'Larch', state: 'active', isOriginal: true }],
      defaultAgentID: 'agent-larch',
    },
    'agent.transcript': [],
    'agent.turns': [],
    'models.list': { models: [{ name: 'deep', about: 'Takes a closer look.' }] },
    'agent.interrupt': { kind: 'interrupted' },
    'kernel.actors': [],
    'kernel.questions': [],
    'conversation.send': {
      threadID: 'orchard',
      messageID: 'next-post',
      wakes: true,
      wakeLimitReached: false,
    },
  });

  const streams = buildLiveStreams();
  const readInspection = mock<ReadInspectedInput>(() => Promise.resolve(null));

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ThreadDraftsProvider>
          <PopupThreadsProvider>
            <QuestionPopup />
            <ThreadPage threadID="orchard" />
          </PopupThreadsProvider>
        </ThreadDraftsProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [
        threadsModule,
        agentsModule,
        {
          ...modelsModule,
          readModelInspection: (_nixie, selection, signal) => readInspection(selection, signal),
        },
      ],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  return { stub, streams, rendered, readInspection, user: userEvent.setup() };
}

test('it opens the latest reply by its public ID and lets you see an earlier request', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'clear',
        },
      ],
    },
    messages: [
      {
        author: { kind: 'agent', agentID: 'agent-cedar' },
        messageID: 'peer-post',
        sourceMessageID: null,
        turnID: null,
        atMs: 1,
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        text: 'The barrel is already here.',
      },
      {
        author: { kind: 'agent', agentID: 'agent-larch' },
        messageID: 'public-reply',
        sourceMessageID: 'private-runner-reply',
        turnID: 'orchard-turn',
        atMs: 2,
        originThreadID: 'weather',
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        text: 'Leave room for the rain barrel.',
      },
    ],
    next: null,
  });

  const requests = [
    {
      turnID: 'orchard-turn',
      requestID: 'summary-request',
      startedAtMs: 0,
      purpose: 'compaction',
      outcome: 'answered',
      provider: 'Local',
      model: 'Garden model',
      replyID: null,
    },
    {
      turnID: 'orchard-turn',
      requestID: 'answer-request',
      startedAtMs: 1,
      purpose: 'turn',
      outcome: 'answered',
      provider: 'Local',
      model: 'Garden model',
      replyID: 'private-runner-reply',
    },
  ] as const;

  ctx.readInspection.mockResolvedValueOnce({
    turnID: 'orchard-turn',
    requestID: 'answer-request',
    source: 'reconstructed',
    agent: 'Larch',
    requests,
    body: '{"system":"Use metric units.","messages":["How wide is the planter?"]}',
    gaps: ['Provider formatting unavailable'],
    laterPeerMessages: { threadID: 'weather', messageIDs: ['peer-post'] },
  });

  ctx.readInspection.mockResolvedValueOnce({
    turnID: 'orchard-turn',
    requestID: 'summary-request',
    source: 'reconstructed',
    agent: 'Larch',
    requests,
    body: '{"system":"Summarize the earlier messages."}',
    gaps: [],
    laterPeerMessages: { threadID: 'orchard', messageIDs: ['peer-post', 'missing-post'] },
  });

  await ctx.rendered.findByText('Leave room for the rain barrel.');

  expect(ctx.rendered.getAllByText('Show what the model was sent')).toHaveLength(1);
  expect(ctx.rendered.getByRole('checkbox', { name: 'Show transcript records' })).toBeVisible();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show what the model was sent' }));

  const pane = within(ctx.rendered.getByRole('complementary', { name: 'What the model was sent' }));

  const replyBody = await pane.findByLabelText('Full model request');

  const latestBody = replyBody.textContent;
  const originLinks = pane.queryAllByRole('link', { name: 'The barrel is already here.' });

  await ctx.user.selectOptions(pane.getByRole('combobox', { name: 'Request' }), 'summary-request');

  const earlierBody = await pane.findByLabelText('Full model request');

  expect({
    chat: ctx.rendered.getByText('Leave room for the rain barrel.').textContent,
    agent: pane.getByRole('heading', { name: 'Larch · Local Garden model' }).textContent,
    latestBody,
    originLinks,
    earlierBody: earlierBody.textContent,
    peerLink: pane.getByRole('link', { name: 'The barrel is already here.' }).getAttribute('href'),
    reads: ctx.readInspection.mock.calls.map(([selection]) => selection),
  }).toStrictEqual({
    chat: 'Leave room for the rain barrel.',
    agent: 'Larch · Local Garden model',
    latestBody: '{"system":"Use metric units.","messages":["How wide is the planter?"]}',
    originLinks: [],
    earlierBody: '{"system":"Summarize the earlier messages."}',
    peerLink: '#message-peer-post',
    reads: [
      { kind: 'reply', messageID: 'public-reply' },
      { kind: 'request', turnID: 'orchard-turn', requestID: 'summary-request' },
    ],
  });
});

test('it lets you inspect a silent turn while keeping it out of chat', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({ turnID: 'silent-turn', replyID: null, lastRequestID: 'silent-request' }),
  ]);

  ctx.readInspection.mockResolvedValueOnce({
    turnID: 'silent-turn',
    requestID: 'silent-request',
    source: 'reconstructed',
    agent: 'Larch',
    requests: [
      {
        turnID: 'silent-turn',
        requestID: 'silent-request',
        purpose: 'turn',
        outcome: 'answered',
        provider: 'Local',
        model: 'Garden model',
        replyID: null,
      },
    ],
    body: '{"system":"You can end silently."}',
    gaps: [],
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show what the model was sent' }));

  const pane = within(ctx.rendered.getByRole('complementary', { name: 'What the model was sent' }));

  const turns = await pane.findByRole('combobox', { name: 'Turn without a final reply' });

  await ctx.user.selectOptions(turns, 'silent-turn');

  const body = await pane.findByLabelText('Full model request');

  expect({
    body: body.textContent,
    outcome: pane.getByText('This turn ended silently.').textContent,
    chat: ctx.rendered.queryByText('This turn ended with no reply.'),
  }).toStrictEqual({
    body: '{"system":"You can end silently."}',
    outcome: 'This turn ended silently.',
    chat: null,
  });
});

test('it interrupts the shown inbox and lets you keep talking while its approval waits', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'orchard-inbox' }] }),
  ]);

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.rendered.findByRole('complementary', { name: 'Approval' });

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'orchard-inbox', turnID: 'orchard-turn' },
  });

  const interrupt = await ctx.rendered.findByRole('button', { name: 'Interrupt' });

  await ctx.user.click(interrupt);

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'Which trees need stakes?{Enter}',
  );

  await waitFor(() => {
    const writes = ctx.stub.calls.filter(
      (call) =>
        call.operation === 'conversation.send' ||
        call.operation === 'agent.interrupt' ||
        call.operation === 'conversation.stop',
    );

    expect(writes.map((call) => [call.operation, call.input])).toStrictEqual([
      ['agent.interrupt', { threadID: 'orchard-inbox' }],
      [
        'conversation.send',
        {
          threadID: 'orchard',
          membershipVersion: 3,
          message: 'Which trees need stakes?',
          zone: expect.any(String),
          writtenAtMs: 1_800_000_000_000,
        },
      ],
    ]);
  });

  expect(ctx.rendered.getByRole('complementary', { name: 'Approval' })).toBeInTheDocument();
});

test.each([
  [{ name: 'Alder', model: 'orchard-large' }, 'Alder · orchard-large'],
  [null, 'Agent (name and model unavailable)'],
] as const)(
  'it labels a saved reply from its recorded author information %j',
  async (replyAuthor, label) => {
    const ctx = setupTest();

    ctx.stub.updateValue('conversation.read-thread', {
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        membershipVersion: 3,
        participants: [],
      },
      messages: [
        {
          messageID: 'saved-reply',
          author: { kind: 'agent', agentID: 'agent-larch' },
          replyAuthor,
          atMs: 2,
          originThreadID: null,
          scheduleID: null,
          replyTo: null,
          recipientMembershipIDs: [],
          turnID: null,
          sourceMessageID: 'native-reply',
          text: 'The shelter has room.',
        },
      ],
      next: null,
    });

    const text = await ctx.rendered.findByText('The shelter has room.');

    const row = text.closest('li');

    expect(row).toHaveTextContent(label);
  },
);

test('it keeps an older failed turn in chat history after a silent turn', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      membershipVersion: 3,
      participants: [],
    },
    messages: [
      {
        messageID: 'failure-notice',
        author: { kind: 'agent', agentID: 'agent-larch' },
        atMs: 2,
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        turnID: 'old-failure',
        sourceMessageID: null,
        text: 'The provider refused the request.',
      },
    ],
    next: null,
  });

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({ turnID: 'old-failure', outcome: 'failed', startedAtMs: 1, endedAtMs: 2 }),
    buildMockTurn({
      turnID: 'next-turn',
      outcome: 'finished',
      replyID: null,
      startedAtMs: 3,
      endedAtMs: 4,
    }),
  ]);

  const failure = await ctx.rendered.findByText('This turn failed.');
  const failureReason = await ctx.rendered.findByText('The provider refused the request.');

  expect({
    failure: failure.textContent,
    reason: failureReason.textContent,
    silent: ctx.rendered.queryByText('This turn ended with no reply.'),
  }).toStrictEqual({
    failure: 'This turn failed.',
    reason: 'The provider refused the request.',
    silent: null,
  });
});

test('it replaces a streamed answer when the same reply arrives under its public message ID', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'text-delta',
      threadID: 'orchard-inbox',
      turnID: 'orchard-turn',
      messageID: 'inbox-reply',
      text: 'The pears need thinning.',
    },
  });

  await ctx.rendered.findByText('The pears need thinning.');

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'clear',
        },
      ],
    },
    messages: [
      {
        author: { kind: 'agent', agentID: 'agent-larch' },
        messageID: 'public-reply',
        sourceMessageID: 'inbox-reply',
        turnID: 'orchard-turn',
        atMs: 1,
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        text: 'The pears need thinning.',
      },
    ],
    next: null,
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.message-posted',
      subject: { type: 'conversation.message', id: 'public-reply' },
      clear: { threadID: 'orchard' },
    }),
  });

  await ctx.rendered.findByRole('button', { name: 'Forget' });

  expect(ctx.rendered.getAllByText('The pears need thinning.')).toHaveLength(1);
});

test('it asks the conversation to forget a message by its public ID', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      membershipVersion: 3,
      participants: [],
    },
    messages: [
      {
        messageID: 'orchard-post',
        atMs: 1,
        author: { kind: 'user' },
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        turnID: null,
        sourceMessageID: null,
        text: 'Leave room for a ladder.',
      },
    ],
    next: null,
  });

  ctx.stub.updateValue('conversation.forget', { kind: 'forgotten' });

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));
  await ctx.rendered.findByText('— forgotten');

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.forget')
      .map((call) => call.input),
  ).toStrictEqual([{ messageID: 'orchard-post' }]);
});

test('it displays a fresh start as a marker even though it has no words', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      membershipVersion: 3,
      participants: [],
    },
    messages: [
      {
        messageID: 'fresh-start',
        atMs: 1,
        author: { kind: 'user' },
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        turnID: null,
        sourceMessageID: null,
        state: 'fresh-start',
        text: null,
      },
    ],
    next: null,
  });

  await ctx.rendered.findByText(/Started fresh at/u);

  expect(ctx.rendered.queryByRole('button', { name: 'Forget' })).toBeNull();
});

test('it shows the wake limit notice beside the saved post without a working indicator', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.send', {
    threadID: 'orchard',
    messageID: 'next-post',
    wakes: false,
    wakeLimitReached: true,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'Check the gate.{Enter}',
  );

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      membershipVersion: 3,
      participants: [],
    },
    messages: [
      {
        messageID: 'next-post',
        atMs: 1,
        author: { kind: 'user' },
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        turnID: null,
        sourceMessageID: null,
        text: 'Check the gate.',
      },
      {
        messageID: 'wake-notice',
        atMs: 2,
        author: { kind: 'feature', feature: 'conversation' },
        originThreadID: null,
        scheduleID: null,
        replyTo: 'next-post',
        recipientMembershipIDs: [],
        turnID: null,
        sourceMessageID: null,
        text: 'The agent posted a message and reached the wake limit. No agent woke for the post.',
      },
    ],
    next: null,
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.message-posted',
      subject: { type: 'conversation.message', id: 'wake-notice' },
      clear: { threadID: 'orchard' },
    }),
  });

  await ctx.rendered.findByText(/No agent woke for the post/u);

  expect(ctx.rendered.queryByRole('progressbar')).toBeNull();
});

test('it retains a refused message and sends it again only after you see the changed participants', async () => {
  const ctx = setupTest();

  const previous = await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  ctx.stub.updateResult('conversation.send', {
    kind: 'refused',
    actionID: 'stale-post',
    refusal: { kind: 'membership-changed', membershipVersion: 4 },
    sentence: 'Review the participants before sending again.',
  });

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: previous.textContent ?? 'Orchard layout',
      membershipVersion: 4,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'deep',
        },
      ],
    },
    messages: [],
    next: null,
  });

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'Check the soil.{Enter}',
  );

  await ctx.rendered.findByText('Larch · deep');

  const list = within(ctx.rendered.getByRole('list', { name: 'Conversation' }));

  const sendAgain = await list.findByRole('button', { name: 'Send' });

  ctx.stub.updateValue('conversation.send', {
    threadID: 'orchard',
    messageID: 'next-post',
    wakes: true,
    wakeLimitReached: false,
  });

  await ctx.user.click(sendAgain);

  await waitFor(() => {
    const posts = ctx.stub.calls.filter((call) => call.operation === 'conversation.send');
    const firstID = posts[0]?.clientActionID;
    const secondID = posts[1]?.clientActionID;

    const written = {
      threadID: 'orchard',
      message: 'Check the soil.',
      zone: expect.any(String),
      writtenAtMs: 1_800_000_000_000,
    };

    expect({
      inputs: posts.map((call) => call.input),
      hasNewID: typeof secondID === 'string' && firstID !== secondID,
    }).toStrictEqual({
      inputs: [
        { ...written, membershipVersion: 3 },
        { ...written, membershipVersion: 4 },
      ],
      hasNewID: true,
    });
  });
});

test('it applies the chosen model to the agent in this thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.change-model', {
    kind: 'done',
    actionID: 'switch-model',
    value: null,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Change model'));
  await ctx.rendered.findByRole('option', { name: 'deep' });
  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), 'deep');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Use this model' }));

  await waitFor(() => {
    const changes = ctx.stub.calls.filter((call) => call.operation === 'conversation.change-model');

    expect(changes.map((call) => call.input)).toStrictEqual([
      { threadID: 'orchard', agentID: 'agent-larch', model: 'deep' },
    ]);
  });
});

test('it clears the thread model when you choose the agent’s default', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.change-model', {
    kind: 'done',
    actionID: 'clear-model',
    value: null,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Change model'));

  const save = ctx.rendered.getByRole('button', { name: 'Use this model' });

  expect(save).toBeDisabled();

  await ctx.user.selectOptions(ctx.rendered.getByLabelText('Model'), '');

  expect(save).toBeEnabled();

  await ctx.user.click(save);

  await waitFor(() => {
    const changes = ctx.stub.calls.filter((call) => call.operation === 'conversation.change-model');

    expect(changes.map((call) => call.input)).toStrictEqual([
      { threadID: 'orchard', agentID: 'agent-larch', model: null },
    ]);
  });
});
