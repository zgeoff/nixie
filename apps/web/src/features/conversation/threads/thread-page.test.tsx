import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { Outlet, createRoute } from '@tanstack/react-router';
import { fireEvent, act as renderAct, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useEffect } from 'react';
import invariant from 'tiny-invariant';
import { agentsModule, memoryModule, modelsModule, placesModule } from '../../../modules/index.ts';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import type { WebModule } from '../../../system/modules/types.ts';
import { PopupThreadsProvider } from '../../../system/questions/popup-threads-provider.tsx';
import { QuestionPopup } from '../../../system/questions/question-popup.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import type { ReadInspectedInput } from '../../../system/timeline/inspection/types.ts';
import type { LiveEvent } from '../../../system/types.ts';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { pickField } from '../../../system/utils/pick-field.ts';
import { buildMockThreadMessage } from '../test-utils/build-mock-thread-message.ts';
import { buildMockThreadRead } from '../test-utils/build-mock-thread-read.ts';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { ThreadDraftsProvider } from './thread-drafts-provider.tsx';
import { ThreadPage } from './thread-page.tsx';
import { threadsModule } from './threads-module.tsx';

function setupTest(
  onEvent: (event: LiveEvent) => void = () => {},
  modules: readonly WebModule<string>[] = [],
  threads: WebModule<string> = threadsModule,
  linkedMessageID?: string,
) {
  const ObserveLiveEvents = () => {
    const feed = useLiveFeed();

    useEffect(() => feed.subscribe(onEvent), [feed, onEvent]);

    return null;
  };

  const stub = buildStubNixie({
    'conversation.read-thread': {
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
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
      defaultAgentID: 'agent-larch',
      agents: [
        { agentID: 'agent-larch', name: 'Larch', state: 'active' },
        {
          agentID: 'agent-aspen',
          name: 'Aspen',
          state: 'active',

          model: 'deep',
        },
        { agentID: 'agent-birch', name: 'Birch', state: 'retired' },
      ],
    },
    'agent.transcript': [],
    'threads.list-waits': [],
    'agent.turns': [],
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'models.list': { models: [{ name: 'deep', about: 'Takes a closer look.' }] },
    'agent.interrupt': { kind: 'interrupted' },
    'kernel.actors': [],
    'kernel.questions': [],
    'conversation.rename-thread': null,
    'conversation.send': {
      threadID: 'orchard',
      messageID: 'next-post',
      wakes: true,
      wakeLimitReached: false,
    },
    'conversation.add-agent': {
      threadID: 'orchard',
      membershipID: 'aspen-member',
      agentID: 'agent-aspen',
      membershipVersion: 4,
    },
    'conversation.remove-agent': {
      threadID: 'orchard',
      membershipID: 'aspen-member',
      membershipVersion: 4,
      joined: false,
      stoppedTriggers: [],
    },
    'conversation.read-removal-preview': {
      threadID: 'orchard',
      membershipID: 'aspen-member',
      agentID: 'agent-aspen',
      pendingActions: 1,
      stoppedTriggers: [],
    },
  });

  const streams = buildLiveStreams();
  const act = spyOn(stub.nixie.client, 'act');
  const readInspection = mock<ReadInspectedInput>(() => Promise.resolve(null));

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ThreadDraftsProvider>
          <PopupThreadsProvider>
            <QuestionPopup />
            <ThreadPage threadID="orchard" linkedMessageID={linkedMessageID} />
            <ObserveLiveEvents />
          </PopupThreadsProvider>
        </ThreadDraftsProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [
        threads,
        agentsModule,
        {
          ...modelsModule,
          readModelInspection: (_nixie, selection, signal) => readInspection(selection, signal),
        },
        ...modules,
      ],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  const user = userEvent.setup();

  const openParticipants = async () => {
    const people = await rendered.findByRole('button', { name: /^Participants: Larch/u });

    await user.click(people);
  };

  return { stub, streams, act, rendered, readInspection, user, openParticipants };
}

test('it drops the untouched title when another device forgets the opening', async () => {
  const ctx = setupTest();

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: { ...buildMockThreadRead().thread, threadID: 'orchard', subject: 'Thread' },
    }),
  );

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await ctx.rendered.findByRole('heading', { name: 'Thread' });

  const dialog = within(ctx.rendered.getByRole('dialog', { name: 'Rename thread' }));

  await ctx.user.click(dialog.getByRole('button', { name: 'Save' }));

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.rename-thread')
      .map((call) => call.input),
  ).toStrictEqual([{ threadID: 'orchard', title: 'Thread' }]);
});

test('it keeps the title you are editing when another device changes the title', async () => {
  const ctx = setupTest();

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);

  const field = ctx.rendered.getByRole('textbox', { name: 'Thread title' });

  await ctx.user.clear(field);
  await ctx.user.type(field, 'Pear trees');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: { ...buildMockThreadRead().thread, threadID: 'orchard', subject: 'Fall harvest' },
    }),
  );

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await ctx.rendered.findByRole('heading', { name: 'Fall harvest' });

  expect(field).toHaveValue('Pear trees');
});

test('it follows changes to the public title and heartbeat when you opened an inbox link', async () => {
  const ctx = setupTest();
  const thread = { ...buildMockThreadRead().thread, threadID: 'fruit', subject: 'Stone fruit' };

  ctx.stub.updateValue('conversation.read-thread', buildMockThreadRead({ thread }));

  await ctx.rendered.findByRole('heading', { name: 'Stone fruit' });

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({ thread: { ...thread, subject: 'Apricots' } }),
  );

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await ctx.rendered.findByRole('heading', { name: 'Apricots' });

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({ thread: { ...thread, subject: 'Peaches', hasCustomTitle: true } }),
  );

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.thread-renamed',
      subject: { type: 'conversation.thread', id: 'fruit' },
      clear: { reset: false },
    }),
  });

  const heading = await ctx.rendered.findByRole('heading', { name: 'Peaches' });

  await ctx.user.click(ctx.rendered.getByText('Options'));

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: { ...thread, subject: 'Peaches', hasCustomTitle: true, heartbeatMinutes: 25 },
    }),
  );

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 2,
      eventKind: 'conversation.thread-heartbeat-changed',
      subject: { type: 'conversation.thread', id: 'fruit' },
      clear: { minutes: 25 },
    }),
  });

  await ctx.rendered.findByDisplayValue('25');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: { ...thread, subject: 'Peaches', membershipVersion: 2 },
      messages: [buildMockThreadMessage({ text: 'Pick the fruit.' })],
    }),
  );

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 3,
      eventKind: 'conversation.membership-opened',
      subject: { type: 'conversation.membership', id: 'pear-member' },
      clear: { threadID: 'fruit' },
    }),
  });

  await ctx.rendered.findByText('Pick the fruit.');

  expect(heading).toBeVisible();
});

test('it saves a trimmed thread title with Enter and shows the title nixie kept', async () => {
  const ctx = setupTest();

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);

  const field = ctx.rendered.getByRole('textbox', { name: 'Thread title' });

  await ctx.user.clear(field);
  await ctx.user.type(field, '  Apple trees  ');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        ...buildMockThreadRead().thread,
        threadID: 'orchard',
        subject: 'Apple trees',
        hasCustomTitle: true,
      },
    }),
  );

  await ctx.user.keyboard('{Enter}');
  await ctx.rendered.findByRole('heading', { name: 'Apple trees' });

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.rename-thread')
      .map((call) => call.input),
  ).toStrictEqual([{ threadID: 'orchard', title: 'Apple trees' }]);

  expect(ctx.rendered.queryByRole('dialog', { name: 'Rename thread' })).toBeNull();
});

test('it lets you rename a custom title without offering to reset it', async () => {
  const ctx = setupTest();
  const thread = { ...buildMockThreadRead().thread, threadID: 'orchard', subject: 'Plum trees' };

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: { ...thread, hasCustomTitle: true },
    }),
  );

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);

  const dialog = within(ctx.rendered.getByRole('dialog', { name: 'Rename thread' }));

  expect(dialog.getByRole('textbox', { name: 'Thread title' })).toHaveValue('Plum trees');
  expect(dialog.queryByRole('button', { name: 'Reset to automatic' })).toBeNull();
});

test('it keeps your title to try again when nixie cannot rename the thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.rename-thread', { kind: 'stopped', hasBegun: false });

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);

  const field = ctx.rendered.getByRole('textbox', { name: 'Thread title' });

  await ctx.user.clear(field);
  await ctx.user.type(field, 'Peach varieties');

  const dialog = within(ctx.rendered.getByRole('dialog', { name: 'Rename thread' }));

  await ctx.user.click(dialog.getByRole('button', { name: 'Save' }));

  const alert = await ctx.rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The title did not change.');
  expect(field).toHaveValue('Peach varieties');
});

test('it dismisses a rename without saving and returns focus to the pencil', async () => {
  const ctx = setupTest();

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Cancel' }));

  expect(ctx.rendered.queryByRole('dialog', { name: 'Rename thread' })).toBeNull();
  expect(rename).toHaveFocus();

  expect(
    ctx.stub.calls.filter((call) => call.operation === 'conversation.rename-thread'),
  ).toStrictEqual([]);
});

test.each([
  ['blank', '   '],
  ['over 120 characters', 'a'.repeat(121)],
  ['on two lines', 'Seed\u2028stock'],
])('it stops you saving a thread title that is %s', async (_name, value) => {
  const ctx = setupTest();

  const rename = await ctx.rendered.findByRole('button', { name: 'Rename thread' });

  await ctx.user.click(rename);

  const field = ctx.rendered.getByRole('textbox', { name: 'Thread title' });

  fireEvent.change(field, { target: { value } });

  const dialog = within(ctx.rendered.getByRole('dialog', { name: 'Rename thread' }));

  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(ctx.rendered.queryByRole('button', { name: 'Reset to automatic' })).toBeNull();
});

test('it shows trigger notes only in the transcript and keeps notices visible', async () => {
  const ctx = setupTest();
  const author = { kind: 'feature', feature: 'conversation' } as const;

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage({
          author,
          messageID: 'trigger',
          atMs: 10,
          visibility: 'transcript',
          text: 'Inspect the orchard at dusk.',
        }),
        buildMockThreadMessage({
          author,
          messageID: 'notice',
          text: 'The agents reached the wake limit.',
        }),
      ],
    }),
  );

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({
      startedAtMs: 11,
      endedAtMs: 12,
      replyID: null,
      tools: [{ name: 'garden_soil', outcome: 'invalid', actionID: null }],
    }),
  ]);

  await ctx.rendered.findByText('The agents reached the wake limit.');
  await ctx.rendered.findByText(/garden soil/u);

  expect(ctx.rendered.queryByText('Inspect the orchard at dusk.')).toBeNull();

  await ctx.user.click(ctx.rendered.getByText('Options'));

  const toggle = ctx.rendered.getByRole('checkbox', { name: 'Transcript records' });

  await ctx.user.click(toggle);

  expect(ctx.rendered.getByText('Inspect the orchard at dusk.')).toBeVisible();

  await ctx.user.click(toggle);

  expect(ctx.rendered.queryByText('Inspect the orchard at dusk.')).toBeNull();
  expect(ctx.rendered.getByText('The agents reached the wake limit.')).toBeVisible();
});

test('it opens a direct link to one trigger note without showing other notes', async () => {
  const ctx = setupTest(undefined, [], threadsModule, 'orchard-note');
  const author = { kind: 'feature', feature: 'conversation' } as const;

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage({
          author,
          messageID: 'orchard-note',
          visibility: 'transcript',
          text: 'Record the apple count.',
        }),
        buildMockThreadMessage({
          author,
          messageID: 'grove-note',
          visibility: 'transcript',
          text: 'Record the pear count.',
        }),
      ],
    }),
  );

  await ctx.rendered.findByText('Record the apple count.');

  expect(ctx.rendered.queryByText('Record the pear count.')).toBeNull();
});

test('it shows who is in the thread and lets you open and dismiss their controls from the header', async () => {
  const ctx = setupTest();

  const people = await ctx.rendered.findByRole('button', { name: 'Participants: Larch' });

  expect(people).toHaveAttribute('aria-expanded', 'false');

  await ctx.user.click(people);

  expect(people).toHaveAttribute('aria-expanded', 'true');
  expect(ctx.rendered.getByRole('region', { name: 'Participants' })).toBeVisible();
  expect(ctx.rendered.getByText('Options').closest('details')).not.toHaveAttribute('open');
  expect(people.closest('details')).toHaveAttribute('open');

  await ctx.user.keyboard('{Escape}');

  expect(people).toHaveFocus();
  expect(ctx.rendered.getByText('Options').closest('details')).not.toHaveAttribute('open');

  await ctx.user.click(ctx.rendered.getByText('Options'));
  await ctx.user.click(ctx.rendered.getByRole('heading', { name: 'Orchard layout' }));

  expect(ctx.rendered.getByText('Options').closest('details')).not.toHaveAttribute('open');
});

test('it leaves thread navigation to the Yap sidebar when the distribution provides it', async () => {
  const ctx = setupTest(undefined, [], { ...threadsModule, area: 'Yap' });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  expect(ctx.rendered.queryByRole('link', { name: 'Threads' })).toBeNull();
});

test('it keeps a link to all threads without grouped navigation', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  expect(ctx.rendered.getByRole('link', { name: 'Threads' }).getAttribute('href')).toBe('/threads');
});

test('it opens the latest reply by its public ID and lets you see an earlier request', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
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
  await ctx.user.click(ctx.rendered.getByText('Options'));

  expect(ctx.rendered.getAllByRole('checkbox', { name: 'Model input' })).toHaveLength(1);
  expect(ctx.rendered.getByRole('checkbox', { name: 'Transcript records' })).toBeVisible();

  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'Model input' }));

  const pane = within(ctx.rendered.getByRole('complementary', { name: 'What the model was sent' }));

  const replyBody = await pane.findByLabelText('Full model request');

  const latestBody = replyBody.textContent;
  const originLinks = pane.queryAllByRole('link', { name: 'The barrel is already here.' });

  const laterPosts = pane.getByRole('region', {
    name: 'Peer messages that arrived after this request started',
  });

  const laterPost = within(laterPosts).getByRole('link', { name: 'Message peer-post' });

  await ctx.user.selectOptions(pane.getByRole('combobox', { name: 'Request' }), 'summary-request');

  const earlierBody = await pane.findByLabelText('Full model request');

  expect({
    chat: ctx.rendered.getByText('Leave room for the rain barrel.').textContent,
    agent: [
      pane.getByRole('heading', { name: 'Larch' }).textContent,
      pane.getByText('Local Garden model').textContent,
    ],
    latestBody,
    laterPost: laterPost.getAttribute('href'),
    originLinks,
    earlierBody: earlierBody.textContent,
    peerLink: pane.getByRole('link', { name: 'The barrel is already here.' }).getAttribute('href'),
    reads: ctx.readInspection.mock.calls.map(([selection]) => selection),
  }).toStrictEqual({
    chat: 'Leave room for the rain barrel.',
    agent: ['Larch', 'Local Garden model'],
    latestBody: '{"system":"Use metric units.","messages":["How wide is the planter?"]}',
    laterPost: '/threads/weather?message=peer-post',
    originLinks: [],
    earlierBody: '{"system":"Summarize the earlier messages."}',
    peerLink: '#message-peer-post',
    reads: [
      { kind: 'reply', messageID: 'public-reply' },
      { kind: 'request', turnID: 'orchard-turn', requestID: 'summary-request' },
    ],
  });
});

test.each([
  { state: 'still takes part', departed: false },
  { state: 'has left', departed: true },
])('it lets you inspect a silent turn when its agent $state', async (row) => {
  const ctx = setupTest();

  const aspen = {
    threadID: 'orchard',
    inboxID: 'aspen-inbox',
    agentID: 'agent-aspen',
    membershipID: 'aspen-member',
    model: 'deep',
  };

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 4,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'clear',
        },
        ...(row.departed ? [] : [aspen]),
      ],
    },
    ...(row.departed ? { departedParticipants: [aspen] } : {}),
    messages: [],
    next: null,
  });

  ctx.stub.updateValueByInput('agent.turns', (input) =>
    pickField(input, 'threadID') === 'aspen-inbox'
      ? [buildMockTurn({ turnID: 'silent-turn', replyID: null, lastRequestID: 'silent-request' })]
      : [],
  );

  ctx.readInspection.mockResolvedValueOnce({
    turnID: 'silent-turn',
    requestID: 'silent-request',
    source: 'reconstructed',
    agent: 'Aspen',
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
  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'Model input' }));

  const pane = within(ctx.rendered.getByRole('complementary', { name: 'What the model was sent' }));

  const turns = await pane.findByRole('combobox', { name: 'Turn without a final reply' });

  const silent = within(turns).getByRole('option', { name: /^Aspen · Silent · /u });

  await ctx.user.selectOptions(turns, silent);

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

test('it adds an available agent with the earlier message you select', async () => {
  const ctx = setupTest();

  const thread = {
    threadID: 'orchard',
    subject: 'Orchard layout',
    heartbeatMinutes: null,
    membershipVersion: 3,
    participants: [
      {
        threadID: 'orchard',
        inboxID: 'orchard-inbox',
        membershipID: 'orchard-member',
        agentID: 'agent-larch',
        model: 'clear',
      },
    ],
  };

  const message = {
    author: { kind: 'user' as const },
    atMs: 1,
    text: 'Keep the path clear.',
    messageID: 'path-note',
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: ['orchard-member'],
    turnID: null,
    sourceMessageID: null,
  };

  ctx.stub.updateValue('conversation.read-thread', { thread, messages: [message], next: null });

  await ctx.openParticipants();

  const openAdd = await ctx.rendered.findByRole('button', { name: 'Add agent' });

  await ctx.user.click(openAdd);

  const choices = ctx.rendered.getByRole('combobox', { name: 'Agent' });

  expect(choices).toHaveFocus();

  expect(
    within(choices)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toStrictEqual(['Choose an agent', 'Aspen']);

  await ctx.user.selectOptions(choices, 'agent-aspen');
  await ctx.user.click(ctx.rendered.getByText('Share earlier messages'));
  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'You Keep the path clear.' }));

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      ...thread,
      membershipVersion: 4,
      participants: [
        ...thread.participants,
        {
          threadID: 'orchard',
          inboxID: 'aspen-inbox',
          agentID: 'agent-aspen',
          membershipID: 'aspen-member',
          model: null,
        },
      ],
    },
    messages: [message],
    next: null,
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Add Aspen' }));

  const participants = ctx.rendered.getByRole('region', { name: 'Participants' });

  await within(participants).findByText('Aspen');

  expect(
    within(participants).getByRole('combobox', { name: 'Model for Aspen' }),
  ).toHaveDisplayValue('deep (default)');

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.add-agent')
      .map((call) => call.input),
  ).toStrictEqual([{ threadID: 'orchard', agentID: 'agent-aspen', share: ['path-note'] }]);
});

test('it keeps a saved exchange out of the pending rows when newer messages push it off the page', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await ctx.user.type(ctx.rendered.getByRole('textbox', { name: 'Message' }), 'Which tree?{Enter}');
  await ctx.rendered.findByText('Sent');

  const turn = { threadID: 'orchard-inbox', turnID: 'tree-turn' };

  stream?.push({
    kind: 'preview',
    preview: { ...turn, kind: 'text-delta', messageID: 'tree-source', text: 'The plum.' },
  });

  await ctx.rendered.findByLabelText('Larch is writing');

  stream?.push({
    kind: 'preview',
    preview: { ...turn, kind: 'turn-ended', outcome: 'finished' },
  });

  const refresh = (seq: number) =>
    stream?.push({
      kind: 'event',
      event: buildMockWireEvent({
        seq,
        eventKind: 'threads.said',
        subject: { type: 'threads.message', id: `reply-${String(seq)}` },
        clear: { threadID: 'orchard-inbox', sender: 'agent' },
      }),
    });

  const thread = {
    ...buildMockThreadRead().thread,
    threadID: 'orchard',
    participants: [
      {
        threadID: 'orchard',
        inboxID: 'orchard-inbox',
        agentID: 'agent-larch',
        membershipID: 'orchard-member',
        model: 'clear',
      },
    ],
  };

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread,
      messages: [
        buildMockThreadMessage({ messageID: 'next-post', text: 'Which tree?' }),
        buildMockThreadMessage({
          messageID: 'reply-1',
          sourceMessageID: 'tree-source',
          author: { kind: 'agent', agentID: 'agent-larch' },
          text: 'The plum.',
        }),
        buildMockThreadMessage({ messageID: 'marker', text: 'Check the soil.' }),
      ],
    }),
  );

  refresh(1);

  await ctx.rendered.findByText('Check the soil.');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread,
      messages: [buildMockThreadMessage({ messageID: 'reply-2', text: 'Water tomorrow.' })],
      next: 'reply-2',
    }),
  );

  refresh(2);

  await ctx.rendered.findByText('Water tomorrow.');

  expect(ctx.rendered.queryByText('Which tree?')).toBeNull();
  expect(ctx.rendered.queryByText('The plum.')).toBeNull();
  expect(ctx.rendered.queryByRole('progressbar', { name: 'Larch is working' })).toBeNull();
});

test('it reads the thread again for a reply of its own agent and never for one in another thread', async () => {
  const ctx = setupTest();

  const countReads = () =>
    ctx.stub.calls.filter((call) => call.operation === 'conversation.read-thread').length;

  const tellSaid = (inboxID: string, messageID: string) => {
    ctx.streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({
        eventKind: 'threads.said',
        subject: { type: 'threads.message', id: messageID },
        clear: { threadID: inboxID, sender: 'agent' },
      }),
    });
  };

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await waitFor(() => {
    expect(countReads()).toBe(2);
  });

  tellSaid('weather-inbox', 'weather-reply');
  tellSaid('orchard-inbox', 'orchard-reply');

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(2);
  });

  expect(countReads()).toBe(3);
});

test('it reads the thread again for a file that its own agent sent', async () => {
  const ctx = setupTest();

  const countReads = () =>
    ctx.stub.calls.filter((call) => call.operation === 'conversation.read-thread').length;

  const tellSent = (inboxID: string, messageID: string) => {
    ctx.streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({
        eventKind: 'threads.delivered',
        subject: { type: 'threads.message', id: messageID },
        clear: { threadID: inboxID, sender: 'code', isForUser: true },
      }),
    });
  };

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await waitFor(() => {
    expect(countReads()).toBe(2);
  });

  tellSent('weather-inbox', 'weather-chart');
  tellSent('orchard-inbox', 'orchard-chart');

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(2);
  });

  expect(countReads()).toBe(3);
});

test('it shows the new model of an agent that another device changed', async () => {
  const ctx = setupTest();

  await ctx.openParticipants();
  await ctx.rendered.findByDisplayValue('clear');

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'swift',
        },
      ],
    },
    messages: [],
    next: null,
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.model-changed',
      subject: { type: 'conversation.membership', id: 'orchard-member' },
      clear: { model: 'swift' },
    }),
  });

  await expect(ctx.rendered.findByDisplayValue('swift')).resolves.toBeInTheDocument();
});

test('it offers no model for a retired agent, and no removal of the only one that can answer', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'clear',
        },
        {
          threadID: 'orchard',
          inboxID: 'birch-inbox',
          agentID: 'agent-birch',
          membershipID: 'birch-member',
          model: null,
        },
      ],
    },
    messages: [],
    next: null,
  });

  await ctx.openParticipants();
  await ctx.rendered.findByRole('button', { name: 'Remove Birch' });

  expect({
    removesLarch: ctx.rendered.queryByRole('button', { name: 'Remove Larch' }),
    changesBirch: ctx.rendered.queryByRole('combobox', { name: 'Model for Birch' }),
    changesLarch: ctx.rendered.queryAllByRole('combobox', { name: 'Model for Larch' }).length,
  }).toStrictEqual({ removesLarch: null, changesBirch: null, changesLarch: 1 });
});

test('it leaves out of the messages you can share what nixie told only you', async () => {
  const ctx = setupTest();

  const message = {
    atMs: 1,
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: [],
    turnID: null,
    sourceMessageID: null,
  };

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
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
        ...message,
        messageID: 'path-note',
        author: { kind: 'user' },
        text: 'Keep the path clear.',
      },
      {
        ...message,
        messageID: 'limit-notice',
        author: { kind: 'feature', feature: 'conversation' },
        text: 'No agent woke for the post.',
      },
    ],
    next: null,
  });

  await ctx.openParticipants();

  const openAdd = await ctx.rendered.findByRole('button', { name: 'Add agent' });

  await ctx.user.click(openAdd);
  await ctx.user.click(ctx.rendered.getByText('Share earlier messages'));

  const choices = ctx.rendered.getAllByRole('checkbox', { name: /path clear|No agent woke/u });

  expect(choices.map((choice) => choice.closest('label')?.textContent)).toStrictEqual([
    'You Keep the path clear.',
  ]);
});

test('it still loads the older messages you scrolled up for when the thread changes meanwhile', async () => {
  const ctx = setupTest();

  const thread = {
    threadID: 'orchard',
    subject: 'Orchard layout',
    heartbeatMinutes: null,
    membershipVersion: 3,
    participants: [
      {
        threadID: 'orchard',
        inboxID: 'orchard-inbox',
        membershipID: 'orchard-member',
        agentID: 'agent-larch',
        model: 'clear',
      },
    ],
  };

  const message = {
    author: { kind: 'user' as const },
    atMs: 2,
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: [],
    turnID: null,
    sourceMessageID: null,
  };

  ctx.stub.updateValueByInput('conversation.read-thread', (input) =>
    pickField(input, 'beforeMessageID') === undefined
      ? {
          thread,
          messages: [{ ...message, messageID: 'path-note', text: 'Keep the path clear.' }],
          next: 'path-note',
        }
      : {
          thread,
          messages: [{ ...message, atMs: 1, messageID: 'gate-note', text: 'Oil the gate.' }],
          next: null,
        },
  );

  // A view that shows part of a longer list, so the page opens at its end.
  const height = spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
  const view = spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);

  onTestFinished(() => {
    height.mockRestore();
    view.mockRestore();
  });

  const list = await ctx.rendered.findByRole('list', { name: 'Conversation' });

  await ctx.rendered.findByText('Keep the path clear.');

  const scroller = list.parentElement;

  invariant(scroller !== null, 'the list stands in the view that scrolls');
  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  const countReads = () =>
    ctx.stub.calls.filter((call) => call.operation === 'conversation.read-thread').length;

  await waitFor(() => {
    expect(countReads()).toBe(2);
  });

  const gate = ctx.stub.hold('conversation.read-thread');

  scroller.scrollTop = 100;

  fireEvent.scroll(scroller);

  await ctx.rendered.findByText('Loading earlier messages…');

  // What loads above the message you read moves the view away from the start.
  scroller.scrollTop = 300;

  fireEvent.scroll(scroller);

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.message-posted',
      subject: { type: 'conversation.message', id: 'path-note' },
      clear: { threadID: 'orchard' },
    }),
  });

  await waitFor(() => {
    expect(countReads()).toBe(4);
  });

  gate.resolve();

  const older = await ctx.rendered.findByText('Oil the gate.');

  expect(older).toBeInTheDocument();
});

test('it keeps the line of a tool on the page when a message moves a full page on', async () => {
  const ctx = setupTest();

  const page = Array.from({ length: 50 }, (_, index) =>
    buildMockThreadMessage({
      messageID: `note-${index}`,
      atMs: 1000 * (index + 1),
      text: `Note ${index}`,
    }),
  );

  const read = buildMockThreadRead({ messages: page, next: 'note-0' });

  ctx.stub.updateValue('conversation.read-thread', read);

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({
      turnID: 'soil-turn',
      startedAtMs: 45_500,
      endedAtMs: 45_600,
      replyID: null,
      tools: [{ name: 'garden_soil', outcome: 'invalid', actionID: null }],
    }),
  ]);

  await ctx.rendered.findByText(/garden soil/u);

  const gate = ctx.stub.hold('agent.turns');

  ctx.stub.updateValue('conversation.read-thread', {
    ...read,
    messages: [
      ...page.slice(1),
      buildMockThreadMessage({ messageID: 'note-50', atMs: 51_000, text: 'Note 50' }),
    ],
    next: 'note-1',
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await ctx.rendered.findByText('Note 50');

  const line = ctx.rendered.queryByText(/garden soil/u);

  gate.resolve();

  expect(line).toBeInTheDocument();
});

test('it says that no thread has the ID, with nothing to try again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.read-thread', {
    kind: 'refused',
    actionID: 'read-gone',
    refusal: { kind: 'unknown-thread' },
    sentence: 'Choose an existing thread.',
  });

  const alert = await ctx.rendered.findByRole('alert');

  expect(alert).toHaveTextContent(/^No thread has this ID\.$/u);
  expect(ctx.rendered.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('it says that a thread already on the page did not load again, and loads it on a press', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  ctx.stub.updateResult('conversation.read-thread', { kind: 'invalid', issues: [] });
  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  const alert = await ctx.rendered.findByText(/^The conversation did not load\./u);

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard map',
      heartbeatMinutes: null,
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
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Try again' }));
  await ctx.rendered.findByRole('heading', { name: 'Orchard map' });

  expect(alert).not.toBeInTheDocument();
});

test('it reads the transcript of an inbox only, and no models until you open the participants', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('agent.transcript');
  });

  const readBefore = ctx.stub.calls.map((call) => call.operation);

  await ctx.openParticipants();
  await ctx.rendered.findByRole('option', { name: 'deep' });

  expect({
    transcripts: ctx.stub.calls
      .filter((call) => call.operation === 'agent.transcript')
      .map((call) => pickField(call.input, 'threadID')),
    hasModelsBefore: readBefore.includes('models.list'),
  }).toStrictEqual({ transcripts: ['orchard-inbox'], hasModelsBefore: false });
});

test('it gives up a read of the thread that is still going when you leave the page', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  ctx.stub.hold('conversation.read-thread');
  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await waitFor(() => {
    const reads = ctx.act.mock.calls.filter(([name]) => name === 'conversation.read-thread');

    expect(reads).toHaveLength(2);
  });

  ctx.rendered.unmount();

  const signals = ctx.act.mock.calls
    .filter(([name]) => name === 'conversation.read-thread')
    .map((call) => call[2]?.signal?.aborted);

  expect(signals).toStrictEqual([false, true]);
});

test('it shows changed pending work before removing the displayed membership', async () => {
  const ctx = setupTest();

  const larch = {
    threadID: 'orchard',
    inboxID: 'orchard-inbox',
    membershipID: 'orchard-member',
    agentID: 'agent-larch',
    model: 'clear',
  };

  const thread = {
    threadID: 'orchard',
    subject: 'Orchard layout',
    heartbeatMinutes: null,
    membershipVersion: 3,
    participants: [
      larch,
      {
        threadID: 'orchard',
        inboxID: 'aspen-inbox',
        agentID: 'agent-aspen',
        membershipID: 'aspen-member',
        model: null,
      },
    ],
  };

  const message = {
    author: { kind: 'agent' as const, agentID: 'agent-aspen' },
    atMs: 1,
    text: 'The path is clear.',
    messageID: 'path-note',
    originThreadID: null,
    scheduleID: null,
    replyTo: null,
    recipientMembershipIDs: ['orchard-member'],
    turnID: null,
    sourceMessageID: null,
  };

  ctx.stub.updateValue('conversation.read-thread', { thread, messages: [message], next: null });

  await ctx.openParticipants();

  const openRemoval = await ctx.rendered.findByRole('button', { name: 'Remove Aspen' });

  await ctx.user.click(openRemoval);

  const confirm = ctx.rendered.getByRole('dialog', { name: 'Remove Aspen from this thread?' });

  await within(confirm).findByText('1 pending action');

  ctx.stub.updateValue('conversation.read-removal-preview', {
    threadID: 'orchard',
    membershipID: 'aspen-member',
    agentID: 'agent-aspen',
    pendingActions: 2,
    stoppedTriggers: [],
  });

  await ctx.user.click(within(confirm).getByRole('button', { name: 'Remove Aspen' }));

  await within(confirm).findByText('2 pending actions');

  ctx.stub.updateValue('conversation.read-removal-preview', {
    threadID: 'orchard',
    membershipID: 'aspen-member',
    agentID: 'agent-aspen',
    pendingActions: 2,
    stoppedTriggers: [{ triggerID: 'trigger-1', threadID: 'orchard', note: 'Turn the compost.' }],
  });

  // A trigger that now stops too is something to read before the agent goes.
  await ctx.user.click(within(confirm).getByRole('button', { name: 'Remove Aspen' }));

  await within(confirm).findByText('Trigger to stop: Turn the compost.');

  expect(ctx.stub.calls.some((call) => call.operation === 'conversation.remove-agent')).toBe(false);

  ctx.stub.updateValue('conversation.read-thread', {
    thread: { ...thread, membershipVersion: 4, participants: [larch] },
    messages: [message],
    next: null,
  });

  await ctx.user.click(within(confirm).getByRole('button', { name: 'Remove Aspen' }));

  await waitFor(() => {
    expect(confirm).not.toBeInTheDocument();
  });

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.remove-agent')
      .map((call) => call.input),
  ).toStrictEqual([{ threadID: 'orchard', membershipID: 'aspen-member' }]);

  const conversation = ctx.rendered.getByRole('list', { name: 'Conversation' });

  expect(within(conversation).getByText('Aspen')).toBeInTheDocument();
  expect(within(conversation).getByText('The path is clear.')).toBeInTheDocument();
  expect(ctx.rendered.queryByRole('button', { name: 'Remove Larch' })).not.toBeInTheDocument();
});

test('it keeps the words of one of two agents while the stream opens again, and adds what comes after', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          membershipID: 'orchard-member',
          agentID: 'agent-larch',
          model: 'clear',
        },
        {
          threadID: 'orchard',
          inboxID: 'aspen-inbox',
          membershipID: 'aspen-member',
          agentID: 'agent-aspen',
          model: null,
        },
      ],
    },
    messages: [],
    next: null,
  });

  ctx.stub.updateValueByInput('agent.turns', (input) =>
    pickField(input, 'threadID') === 'aspen-inbox'
      ? [buildMockTurn({ endedAtMs: null, outcome: null, replyID: null })]
      : [],
  );

  await ctx.rendered.findByRole('button', { name: 'Interrupt Aspen' });

  const [stream] = ctx.streams.opened;

  const reply = {
    kind: 'text-delta',
    threadID: 'aspen-inbox',
    turnID: 'turn-1',
    messageID: 'inbox-reply',
  } as const;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });
  stream?.push({ kind: 'preview', preview: { ...reply, text: 'The pears need ' } });

  await ctx.rendered.findByText('The pears need');

  const readsBefore = ctx.stub.calls.filter((call) => call.operation === 'agent.turns').length;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  await waitFor(() => {
    expect(
      ctx.stub.calls.filter((call) => call.operation === 'agent.turns').length,
    ).toBeGreaterThan(readsBefore);
  });

  const kept = ctx.rendered.queryByText('The pears need')?.textContent;

  stream?.push({ kind: 'preview', preview: { ...reply, text: 'thinning.' } });

  const whole = await ctx.rendered.findByText('The pears need thinning.');

  expect(kept).toBe('The pears need');
  expect(whole).toBeVisible();
});

test('it keeps concurrent drafts separate when you interrupt one inbox', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          membershipID: 'orchard-member',
          agentID: 'agent-larch',
          model: 'clear',
        },
        {
          threadID: 'orchard',
          inboxID: 'aspen-inbox',
          agentID: 'agent-aspen',
          membershipID: 'aspen-member',
          model: null,
        },
      ],
    },
    messages: [],
    next: null,
  });

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({ cause: [{ type: 'threads.thread', id: 'aspen-inbox' }] }),
  ]);

  await ctx.rendered.findByRole('complementary', { name: 'Approval' });

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  stream?.push({
    kind: 'preview',
    preview: {
      kind: 'text-delta',
      threadID: 'orchard-inbox',
      turnID: 'turn-larch',
      messageID: 'larch-reply',
      text: 'Prune the pears.',
    },
  });

  stream?.push({
    kind: 'preview',
    preview: {
      kind: 'text-delta',
      threadID: 'aspen-inbox',
      turnID: 'turn-aspen',
      messageID: 'aspen-reply',
      text: 'Water the apples.',
    },
  });

  const larchDraft = await ctx.rendered.findByLabelText('Larch is writing');
  const aspenDraft = await ctx.rendered.findByLabelText('Aspen is writing');

  expect(within(larchDraft).getByText('Prune the pears.')).toBeInTheDocument();
  expect(within(aspenDraft).getByText('Water the apples.')).toBeInTheDocument();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Interrupt Aspen' }));

  await waitFor(() => {
    expect(
      ctx.stub.calls
        .filter((call) => call.operation === 'agent.interrupt')
        .map((call) => call.input),
    ).toStrictEqual([{ threadID: 'aspen-inbox' }]);
  });

  stream?.push({
    kind: 'preview',
    preview: {
      kind: 'turn-ended',
      threadID: 'aspen-inbox',
      turnID: 'turn-aspen',
      outcome: 'interrupted',
    },
  });

  await waitFor(() => {
    expect(aspenDraft).not.toBeInTheDocument();
  });

  expect(larchDraft).toBeInTheDocument();
  expect(ctx.rendered.getByRole('complementary', { name: 'Approval' })).toBeInTheDocument();
});

test.each([
  {
    title: 'one agent',
    participants: [
      {
        threadID: 'orchard',
        inboxID: 'orchard-inbox',
        membershipID: 'orchard-member',
        agentID: 'agent-larch',
        model: 'clear',
      },
    ],
    inboxID: 'orchard-inbox',
    shown: 'Larch · unfinishedThe pears need thinning',
  },
  {
    title: 'one of two agents',
    participants: [
      {
        threadID: 'orchard',
        inboxID: 'orchard-inbox',
        membershipID: 'orchard-member',
        agentID: 'agent-larch',
        model: 'clear',
      },
      {
        threadID: 'orchard',
        inboxID: 'aspen-inbox',
        membershipID: 'aspen-member',
        agentID: 'agent-aspen',
        model: null,
      },
    ],
    inboxID: 'aspen-inbox',
    shown: 'Aspen · unfinishedThe pears need thinning',
  },
])(
  'it keeps the words of the reply of $title that you interrupted, marked unfinished',
  async (row) => {
    const ctx = setupTest();

    ctx.stub.updateValue('conversation.read-thread', {
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        membershipVersion: 3,
        participants: row.participants,
      },
      messages: [],
      next: null,
    });

    ctx.stub.updateValueByInput('agent.turns', (input) =>
      pickField(input, 'threadID') === row.inboxID
        ? [buildMockTurn({ outcome: 'interrupted', replyID: null })]
        : [],
    );

    await ctx.rendered.findByText('This turn was interrupted.');

    const [stream] = ctx.streams.opened;

    stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

    stream?.push({
      kind: 'preview',
      preview: {
        kind: 'text-delta',
        threadID: row.inboxID,
        turnID: 'turn-1',
        messageID: 'inbox-reply',
        text: 'The pears need thinning',
      },
    });

    stream?.push({
      kind: 'preview',
      preview: {
        kind: 'turn-ended',
        threadID: row.inboxID,
        turnID: 'turn-1',
        outcome: 'interrupted',
      },
    });

    const cut = await ctx.rendered.findByRole('listitem', { name: 'unfinished reply' });

    expect(cut).toHaveTextContent(row.shown);
  },
);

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
        heartbeatMinutes: null,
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
      heartbeatMinutes: null,
      membershipVersion: 3,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: null,
        },
      ],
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

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({
      turnID: 'orchard-turn',
      replyID: 'inbox-reply',
      context: { tokens: 75, window: 200_000 },
    }),
  ]);

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.rendered.findByText(/75 \/ 200k/u);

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

  expect(ctx.rendered.queryByText(/75 \/ 200k/u)).toBeNull();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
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

  await ctx.rendered.findByRole('button', { name: 'Message actions' });

  expect(ctx.rendered.getByRole('button', { name: /How .* answered.*75 \/ 200k/u })).toBeVisible();
  expect(ctx.rendered.getAllByText('The pears need thinning.')).toHaveLength(1);
});

test('it asks the conversation to forget a message by its public ID', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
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

  const actions = await ctx.rendered.findByRole('button', { name: 'Message actions' });

  await ctx.user.click(actions);

  const forget = await ctx.rendered.findByRole('menuitem', { name: 'Forget' });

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
      heartbeatMinutes: null,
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

  expect(ctx.rendered.queryByRole('button', { name: 'Message actions' })).toBeNull();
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
      heartbeatMinutes: null,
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

test('it clears repeated silent sends from the journal while keeping another agent working', async () => {
  const ctx = setupTest();

  const thread = {
    threadID: 'orchard',
    subject: 'Orchard layout',
    heartbeatMinutes: null,
    membershipVersion: 3,
    participants: [
      {
        threadID: 'orchard',
        inboxID: 'orchard-inbox',
        membershipID: 'orchard-member',
        agentID: 'agent-larch',
        model: 'clear',
      },
      {
        threadID: 'orchard',
        inboxID: 'aspen-inbox',
        membershipID: 'aspen-member',
        agentID: 'agent-aspen',
        model: null,
      },
    ],
  };

  ctx.stub.updateValue('conversation.read-thread', { thread, messages: [], next: null });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });
  const composer = ctx.rendered.getByRole('textbox', { name: 'Message' });
  let seq = 0;

  const tell = (event: Parameters<typeof buildMockWireEvent>[0]) => {
    seq += 1;
    stream?.push({ kind: 'event', event: buildMockWireEvent({ ...event, seq }) });
  };

  for (const [index, message] of ['Check the stakes.', 'Count the seed trays.'].entries()) {
    const messageID = `post-${String(index)}`;
    const deliveryID = `delivery-${String(index)}`;
    const turnID = `turn-larch-${String(index)}`;
    const guestTurnID = `turn-aspen-${String(index)}`;

    ctx.stub.updateValue('conversation.send', {
      threadID: 'orchard',
      messageID,
      wakes: true,
      wakeLimitReached: false,
    });

    await ctx.user.clear(composer);
    await ctx.user.type(composer, `${message}{Enter}`);
    await ctx.rendered.findAllByText('Sent');
    await ctx.rendered.findByRole('progressbar', { name: 'Larch is working' });
    await ctx.user.type(composer, 'Leave this draft here.');

    tell({
      eventKind: 'threads.delivered',
      subject: { type: 'threads.message', id: deliveryID },
      references: [{ role: 'quotes', target: { type: 'conversation.message', id: messageID } }],
      clear: { threadID: 'orchard-inbox', type: 'conversation.inbox-user', wakes: true },
    });

    tell({
      eventKind: 'agent.input',
      subject: { type: 'agent.thread', id: 'orchard-inbox' },
      clear: { turnID, messageID: deliveryID },
    });

    stream?.push({
      kind: 'preview',
      preview: { kind: 'turn-started', threadID: 'aspen-inbox', turnID: guestTurnID },
    });

    const interrupt = await ctx.rendered.findByRole('button', { name: 'Interrupt Aspen' });

    tell({
      eventKind: 'agent.turn-ended',
      subject: { type: 'agent.thread', id: 'orchard-inbox' },
      clear: { turnID, outcome: 'finished', silent: true },
    });

    expect(interrupt).toBeVisible();

    stream?.push({
      kind: 'preview',
      preview: {
        kind: 'turn-ended',
        threadID: 'aspen-inbox',
        turnID: guestTurnID,
        outcome: 'finished',
      },
    });

    await waitFor(() => {
      expect(interrupt).not.toBeInTheDocument();
      expect(ctx.rendered.queryByRole('progressbar', { name: 'Larch is working' })).toBeNull();
    });

    expect(composer).toHaveValue('Leave this draft here.');
  }
});

test.each([
  { secondInboxID: 'other-inbox', location: 'in another inbox' },
  { secondInboxID: null, location: 'absent' },
  { secondInboxID: 'orchard-inbox', location: 'in the same inbox' },
])(
  'it goes idle when the send receipt follows a silent turn and the second turn is $location',
  async (row) => {
    const received = new Set<string>();

    const ctx = setupTest((event) => {
      if (event.kind === 'opened') {
        received.add('opened');
      } else if (event.kind === 'event' && event.event.eventKind === 'agent.turn-ended') {
        received.add(String(pickField(event.event.clear, 'turnID')));
      }
    });

    await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

    await waitFor(() => {
      expect(ctx.streams.opened).toHaveLength(1);
    });

    const [stream] = ctx.streams.opened;
    const receipt = ctx.stub.hold('conversation.send');
    let seq = 0;

    const tell = (event: Parameters<typeof buildMockWireEvent>[0]) => {
      seq += 1;
      stream?.push({ kind: 'event', event: buildMockWireEvent({ ...event, seq }) });
    };

    const finish = async (
      messageID: string,
      inboxID: string,
      sessionID: string,
      clientActionID: string,
    ) => {
      const actionID = `action-${messageID}`;
      const deliveryID = `delivery-${messageID}`;
      const turnID = `turn-${messageID}`;
      const subject = { type: 'kernel.action', id: actionID };

      tell({
        eventKind: 'kernel.action-started',
        subject,
        clear: { operation: 'conversation.send', once: `${sessionID}/${clientActionID}` },
      });

      tell({
        eventKind: 'threads.delivered',
        subject: { type: 'threads.message', id: deliveryID },
        references: [{ role: 'quotes', target: { type: 'conversation.message', id: messageID } }],
        clear: {
          threadID: inboxID,
          type: 'conversation.inbox-user',
          wakes: true,
          from: { kind: 'user', id: 'you', actionID },
        },
      });

      tell({ eventKind: 'kernel.action-settled', subject, clear: { state: 'done' } });

      tell({
        eventKind: 'agent.input',
        subject: { type: 'agent.thread', id: inboxID },
        clear: { turnID, messageID: deliveryID },
      });

      tell({
        eventKind: 'agent.turn-ended',
        subject: { type: 'agent.thread', id: inboxID },
        clear: { turnID, outcome: 'finished', silent: true },
      });

      await waitFor(() => {
        expect(received.has(turnID)).toBeTrue();
      });
    };

    const composer = ctx.rendered.getByRole('textbox', { name: 'Message' });

    try {
      stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

      await waitFor(() => {
        expect(received.has('opened')).toBeTrue();
      });

      await ctx.user.type(composer, 'Check the seeds.{Enter}');
      await ctx.rendered.findByRole('progressbar', { name: 'Larch is working' });

      const action = ctx.stub.calls.find((call) => call.operation === 'conversation.send');
      const clientActionID = action?.clientActionID;

      invariant(typeof clientActionID === 'string', 'the send has a client action ID');

      await finish('next-post', 'orchard-inbox', 'session-1', clientActionID);

      if (row.secondInboxID !== null) {
        await finish('second-device-post', row.secondInboxID, 'session-2', 'check-the-tools');
      }

      expect(ctx.rendered.queryByText('Sent')).toBeNull();
    } finally {
      receipt.resolve();
    }

    await ctx.rendered.findByText('Sent');

    expect(ctx.rendered.queryByRole('progressbar', { name: 'Larch is working' })).toBeNull();
  },
);

test('it keeps the audience of a draft through a live refresh until you send the refused draft again', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  const composer = ctx.rendered.getByRole('textbox', { name: 'Message' });

  await ctx.user.type(composer, 'Check the soil');

  ctx.stub.updateResult('conversation.send', {
    kind: 'refused',
    actionID: 'stale-post',
    refusal: { kind: 'membership-changed', membershipVersion: 4 },
    sentence: 'Review the participants before sending again.',
  });

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 4,
      participants: [
        {
          threadID: 'orchard',
          inboxID: 'orchard-inbox',
          agentID: 'agent-larch',
          membershipID: 'orchard-member',
          model: 'clear',
        },
        {
          threadID: 'orchard',
          inboxID: 'aspen-inbox',
          agentID: 'agent-aspen',
          membershipID: 'aspen-member',
          model: 'deep',
        },
      ],
    },
    messages: [],
    next: null,
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.membership-opened',
      subject: { type: 'conversation.membership', id: 'aspen-member' },
      clear: { threadID: 'orchard' },
    }),
  });

  await ctx.openParticipants();

  const participants = within(ctx.rendered.getByRole('region', { name: 'Participants' }));

  await participants.findByText('Aspen');
  await ctx.user.type(composer, '.{Enter}');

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

test('it shows the current model once even when the list does not include it', async () => {
  const ctx = setupTest();

  await ctx.openParticipants();

  const roster = within(ctx.rendered.getByRole('region', { name: 'Participants' }));

  await roster.findByRole('option', { name: 'deep' });

  expect(roster.getByRole('combobox', { name: 'Model for Larch' })).toHaveDisplayValue('clear');
  expect(roster.getAllByText('clear')).toHaveLength(1);
  expect(roster.queryByText(/Change model|Use this model/u)).toBeNull();
});

test('it keeps the current model visible and waits for the choices to load', async () => {
  const ctx = setupTest();
  const waiting = ctx.stub.hold('models.list');

  await ctx.openParticipants();

  const model = await ctx.rendered.findByRole('combobox', { name: 'Model for Larch' });

  expect(model).toHaveDisplayValue('clear');
  expect(model).toBeDisabled();
  expect(model).toHaveAttribute('aria-busy', 'true');

  waiting.resolve();

  await ctx.rendered.findByRole('option', { name: 'deep' });

  expect(model).toBeEnabled();
});

test('it shows the pending choice once and restores the saved model on refusal', async () => {
  const ctx = setupTest();
  const waiting = ctx.stub.hold('conversation.change-model');

  ctx.stub.updateResult('conversation.change-model', {
    kind: 'refused',
    actionID: 'switch-model',
    refusal: { kind: 'unknown-model' },
    sentence: 'Choose another model.',
  });

  await ctx.openParticipants();
  await ctx.rendered.findByRole('option', { name: 'deep' });

  const model = ctx.rendered.getByRole('combobox', { name: 'Model for Larch' });

  await ctx.user.selectOptions(model, 'deep');

  await waitFor(() => {
    expect(model).toBeDisabled();
  });

  expect(model).toHaveDisplayValue('deep');

  await ctx.user.selectOptions(model, '');

  waiting.resolve();

  const alert = await ctx.rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Choose another model.');
  expect(model).toHaveDisplayValue('clear');
  expect(model).toBeEnabled();

  expect(
    ctx.stub.calls.filter((call) => call.operation === 'conversation.change-model'),
  ).toHaveLength(1);
});

test.each([
  { choice: 'deep', model: 'deep', shown: 'deep' },
  { choice: '', model: null, shown: 'Agent’s default' },
])('it applies $shown to the agent in this thread as soon as you choose it', async (row) => {
  const ctx = setupTest();

  const participant = {
    threadID: 'orchard',
    inboxID: 'orchard-inbox',
    agentID: 'agent-larch',
    membershipID: 'orchard-member',
    model: row.model,
  };

  await ctx.openParticipants();
  await ctx.rendered.findByRole('option', { name: 'deep' });

  const model = ctx.rendered.getByRole('combobox', { name: 'Model for Larch' });

  ctx.stub.updateValue('conversation.change-model', participant);

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        membershipVersion: 3,
        participants: [participant],
      },
    }),
  );

  await ctx.user.selectOptions(model, row.choice);

  await waitFor(() => {
    expect(model).toBeEnabled();
    expect(model).toHaveDisplayValue(row.shown);
  });

  const changes = ctx.stub.calls.filter((call) => call.operation === 'conversation.change-model');

  expect(changes.map((call) => call.input)).toStrictEqual([
    { threadID: 'orchard', agentID: 'agent-larch', model: row.model },
  ]);
});

test('it shows what each agent of the thread changed, and nothing from another thread', async () => {
  const ctx = setupTest(undefined, [memoryModule, placesModule]);

  const plumNotice = {
    noticeID: 'plum-notice',
    actionID: null,
    seq: 1,
    atMs: 2000,
    actorID: 'actor-assistant',
    threadID: 'aspen-inbox',
    itemID: 'plum',
    shortID: 'm4',
    agentID: 'agent-1',
    isSystem: false,
    change: 'remembered' as const,
    version: 1,
    untilMs: null,
    text: 'The plum tree fruits in August.',
    sources: [],
    state: 'active' as const,
    undo: 'available' as const,
  };

  const notices = [
    plumNotice,
    { ...plumNotice, noticeID: 'foreign-notice', itemID: 'fern', threadID: 'conversation' },
  ];

  ctx.stub.updateValueByInput('memory.notices', (input) => ({
    kind: 'notices',
    notices: notices.filter((notice) => notice.threadID === pickField(input, 'threadID')),
  }));

  ctx.stub.updateValue('kernel.activity', {
    records: [
      { inboxID: 'orchard-inbox', place: 'pests.example' },
      { inboxID: 'conversation', place: 'ads.example' },
    ].map((block) =>
      buildMockActionRecord({
        id: block.place,
        operation: 'places.block',
        cause: [{ type: 'threads.thread', id: block.inboxID }],
        atMs: 2000,
        summary: { sentence: 'Block a place', fields: [{ label: 'Place', value: block.place }] },
      }),
    ),
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 4,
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
    departedParticipants: [
      {
        threadID: 'orchard',
        inboxID: 'aspen-inbox',
        agentID: 'agent-aspen',
        membershipID: 'aspen-member',
        model: 'deep',
      },
    ],
    messages: [
      {
        author: { kind: 'user' },
        messageID: 'question',
        sourceMessageID: null,
        turnID: null,
        atMs: 1000,
        originThreadID: null,
        scheduleID: null,
        replyTo: null,
        recipientMembershipIDs: [],
        text: 'When does the plum tree fruit?',
      },
    ],
    next: null,
  });

  const lines = await waitFor(() => {
    const placed = ctx.rendered.getAllByRole('listitem', { name: 'place narrowed' });

    ctx.rendered.getByRole('listitem', { name: 'Remembered 1 fact' });

    return placed;
  });

  expect(lines.map((line) => line.textContent)).toStrictEqual(['Blocked pests.example']);
});

test('it puts a change on its own tool call, keeping an unlinked notice available at the same time', async () => {
  const ctx = setupTest(undefined, [memoryModule]);

  const turn = buildMockTurn({
    tools: [
      { name: 'memory_retire', actionID: 'retired', outcome: 'done' },
      { name: 'memory_restore', actionID: 'restored', outcome: 'done' },
    ],
  });

  const item = {
    actionID: null,
    noticeID: 'old-change',
    seq: 1,
    atMs: turn.startedAtMs + 1,
    actorID: 'assistant',
    threadID: 'conversation',
    itemID: 'gate',
    shortID: 'mem_gate',
    agentID: 'agent-larch',
    isSystem: false,
    change: 'remembered' as const,
    version: 1,
    text: 'The gate opens at eight.',
    untilMs: null,
    sources: [],
    state: 'active' as const,
    undo: 'changed-since' as const,
  };

  ctx.stub.updateValue('memory.notices', {
    kind: 'notices',
    notices: [
      {
        ...item,
        seq: 3,
        actionID: 'restored',
        noticeID: 'restore-event',
        change: 'restored',
        undo: 'available',
      },
      { ...item, seq: 2, actionID: 'retired', noticeID: 'retire-event', change: 'retired' },
      item,
    ],
  });

  ctx.stub.updateValue('agent.turns', [turn]);

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'retired',
        operation: 'memory.retire',
        atMs: turn.startedAtMs + 1,
      }),
      buildMockActionRecord({
        id: 'restored',
        operation: 'memory.restore',
        atMs: turn.startedAtMs + 3,
      }),
    ],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  ctx.stub.updateValue('kernel.result', {
    input: { kind: 'present', value: { itemID: 'gate' } },
    result: { kind: 'done', actionID: 'restored', value: { version: 1 } },
  });

  ctx.stub.updateValue('memory.undo', {
    kind: 'written',
    itemID: 'gate',
    shortID: 'mem_gate',
    version: 1,
    wordsVersion: 1,
  });

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage(),
        buildMockThreadMessage({
          messageID: 'follow-up',
          text: 'Keep that for tomorrow.',
          atMs: turn.startedAtMs + 2,
        }),
        buildMockThreadMessage({
          messageID: 'public-reply',
          author: { kind: 'agent', agentID: 'agent-larch' },
          sourceMessageID: 'msg-2',
          turnID: turn.turnID,
          atMs: turn.endedAtMs ?? 0,
          text: 'The gate is back on the list.',
        }),
      ],
    }),
  );

  const inspect = await ctx.rendered.findByRole('button', { name: /How .* answered.*2 tools/u });
  const changes = await ctx.rendered.findByRole('listitem', { name: /Remembered/u });

  expect(changes).toHaveAccessibleName('Remembered 1 fact');

  await ctx.user.click(inspect);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: '2 tool calls' }));

  const calls = within(ctx.rendered.getByRole('list', { name: 'Tools' }));

  expect(calls.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
    'Retired 1 fact',
    'Restored 1 fact',
  ]);

  expect(ctx.rendered.getByRole('list', { name: 'Conversation' })).not.toHaveTextContent(
    'memory retire',
  );

  await ctx.user.click(calls.getByRole('button', { name: 'Restored 1 fact' }));

  const undo = await calls.findByRole('button', { name: 'Undo' });

  await ctx.user.click(undo);

  await waitFor(() => {
    expect(
      ctx.stub.calls.filter((call) => call.operation === 'memory.undo').map((call) => call.input),
    ).toStrictEqual([{ notice: 'restore-event' }]);
  });
});

test('it shows what another module has for the thread, with the agents in it', async () => {
  const ctx = setupTest(() => {}, [
    {
      name: 'calls',
      ThreadPanel: (props) => (
        <p>
          Panel of {props.threadID} with {props.agents.map((agent) => agent.name).join(', ')}
        </p>
      ),
    },
  ]);

  const panel = await ctx.rendered.findByText('Panel of orchard with Larch');

  expect(panel).toBeInTheDocument();
});

test.each(['retired', 'held'])(
  'it leaves a %s agent out of what another module has for the thread',
  async (state) => {
    const ctx = setupTest(() => {}, [
      {
        name: 'calls',
        ThreadPanel: (props) => (
          <p>Panel with {props.agents.map((agent) => agent.name).join(', ')}</p>
        ),
      },
    ]);

    ctx.stub.updateValue('agents.list', {
      defaultAgentID: 'agent-larch',
      agents: [
        { agentID: 'agent-larch', name: 'Larch', state: 'active' },
        { agentID: 'agent-birch', name: 'Birch', state },
      ],
    });

    ctx.stub.updateValue('conversation.read-thread', {
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        membershipVersion: 3,
        participants: ['larch', 'birch'].map((name) => ({
          threadID: 'orchard',
          inboxID: `${name}-inbox`,
          agentID: `agent-${name}`,
          membershipID: `${name}-member`,
          model: 'clear',
        })),
      },
      messages: [],
      next: null,
    });

    const panel = await ctx.rendered.findByText('Panel with Larch');

    expect(panel).toBeInTheDocument();
  },
);

test('it waits to hear which agents are active before it shows what another module has', async () => {
  const shown: string[] = [];

  const ctx = setupTest(() => {}, [
    {
      name: 'calls',
      ThreadPanel: (props) => {
        shown.push(props.agents.map((agent) => agent.name).join(', '));

        return <p>Panel of {props.threadID}</p>;
      },
    },
  ]);

  const gate = ctx.stub.hold('agents.list');

  ctx.stub.updateValue('conversation.read-thread', {
    thread: {
      threadID: 'orchard',
      subject: 'Orchard layout',
      heartbeatMinutes: null,
      membershipVersion: 3,
      participants: ['larch', 'birch'].map((name) => ({
        threadID: 'orchard',
        inboxID: `${name}-inbox`,
        agentID: `agent-${name}`,
        membershipID: `${name}-member`,
        model: 'clear',
      })),
    },
    messages: [],
    next: null,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  gate.resolve();

  await ctx.rendered.findByText('Panel of orchard');

  expect(new Set(shown)).toStrictEqual(new Set(['Larch']));
});

test('it shows what another module has for the thread when the agents do not load', async () => {
  const ctx = setupTest(() => {}, [
    { name: 'calls', ThreadPanel: (props) => <p>Panel of {props.threadID}</p> },
  ]);

  ctx.stub.updateResult('agents.list', { kind: 'invalid', issues: [] });

  const panel = await ctx.rendered.findByText('Panel of orchard');

  expect(panel).toBeInTheDocument();
});

test.each([
  { title: 'saves the minutes you write', saved: null, written: '15', minutes: 15 },
  { title: 'turns the heartbeat off for a blank field', saved: 30, written: '', minutes: null },
])('it $title for the thread, in its options', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        membershipVersion: 3,
        participants: [],
        heartbeatMinutes: row.saved,
      },
    }),
  );

  ctx.stub.updateResult('conversation.set-heartbeat', {
    kind: 'done',
    actionID: 'set-heartbeat',
    value: null,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  const field = ctx.rendered.getByRole('textbox', { name: 'Minutes between heartbeats' });

  await ctx.user.clear(field);
  await ctx.user.type(field, `${row.written}{Enter}`);
  await ctx.rendered.findByText('Saved.');

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'conversation.set-heartbeat')
      .map((call) => call.input),
  ).toStrictEqual([{ threadID: 'orchard', minutes: row.minutes }]);
});

test('it shows an unset heartbeat as off and saves only after you edit it', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  const form = within(ctx.rendered.getByRole('form', { name: 'Heartbeat' }));
  const field = form.getByRole('textbox', { name: 'Minutes between heartbeats' });
  const save = form.getByRole('button', { name: 'Save' });

  expect(save).toBeDisabled();
  expect(field).toHaveAttribute('placeholder', 'Off');

  await ctx.user.type(field, '0');

  expect(field).toHaveAccessibleDescription(/Write a whole number/u);
  expect(save).toBeDisabled();

  await ctx.user.clear(field);
  await ctx.user.type(field, '15');

  expect(save).toBeEnabled();
});

test('it keeps showing the heartbeat you saved while the thread does not load again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.set-heartbeat', {
    kind: 'done',
    actionID: 'set-heartbeat',
    value: null,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  const field = ctx.rendered.getByRole('textbox', { name: 'Minutes between heartbeats' });

  ctx.stub.updateResult('conversation.read-thread', { kind: 'invalid', issues: [] });

  await ctx.user.type(field, '15{Enter}');
  await ctx.rendered.findByText('Saved.');

  expect(field).toHaveValue('15');
});

test('it shows a later heartbeat in place of the one you saved while the thread did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.set-heartbeat', {
    kind: 'done',
    actionID: 'set-heartbeat',
    value: null,
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  ctx.stub.updateResult('conversation.read-thread', { kind: 'invalid', issues: [] });

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Minutes between heartbeats' }),
    '15{Enter}',
  );

  await ctx.rendered.findByText('Saved.');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        membershipVersion: 3,
        participants: [],
        heartbeatMinutes: 45,
      },
    }),
  );

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.thread-heartbeat-changed',
      subject: { type: 'conversation.thread', id: 'orchard' },
      clear: { minutes: 45 },
    }),
  });

  await ctx.rendered.findByDisplayValue('45');

  expect(ctx.rendered.queryByText('Saved.')).toBeNull();
});

test('it keeps what you wrote and says so when the heartbeat does not save', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.set-heartbeat', { kind: 'invalid', issues: [] });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  const field = ctx.rendered.getByRole('textbox', { name: 'Minutes between heartbeats' });

  await ctx.user.type(field, '15{Enter}');

  const alert = await ctx.rendered.findByRole('alert');

  expect({ alert: alert.textContent, field }).toStrictEqual({
    alert: expect.stringContaining('The heartbeat did not change.'),
    field: expect.objectContaining({ value: '15' }),
  });
});

test('it asks for whole minutes and sends nothing for any other entry', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  const field = ctx.rendered.getByRole('textbox', { name: 'Minutes between heartbeats' });

  await ctx.user.type(field, '1.5{Enter}');

  expect(
    ctx.rendered.getByText('Write a whole number of minutes from 1, or leave it blank for off.'),
  ).toBeVisible();

  expect(
    ctx.stub.calls.filter((call) => call.operation === 'conversation.set-heartbeat'),
  ).toStrictEqual([]);
});

test('it shows a heartbeat that an agent set while the thread is open', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        membershipVersion: 3,
        participants: [],
        heartbeatMinutes: 45,
      },
    }),
  );

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'conversation.thread-heartbeat-changed',
      subject: { type: 'conversation.thread', id: 'orchard' },
      clear: { minutes: 45 },
    }),
  });

  await ctx.rendered.findByDisplayValue('45');
});

test.each(['orchard', 'fruit'])(
  'it pauses the public thread %s from the link to orchard',
  async (threadID) => {
    const ctx = setupTest();

    ctx.stub.updateValue(
      'conversation.read-thread',
      buildMockThreadRead({
        thread: {
          ...buildMockThreadRead().thread,
          threadID,
          subject: 'Orchard layout',
          participants: [
            {
              threadID,
              inboxID: 'orchard',
              membershipID: 'orchard-member',
              agentID: 'agent-larch',
              model: null,
            },
          ],
        },
      }),
    );

    ctx.stub.updateValue('kernel.status', {
      holds: [],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    });

    ctx.stub.updateValue('kernel.pause', null);

    await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
    await ctx.user.click(ctx.rendered.getByText('Options'));

    const button = await ctx.rendered.findByRole('button', { name: 'Pause thread' });

    await ctx.user.click(button);

    await waitFor(() => {
      expect(
        ctx.stub.calls
          .filter((call) => call.operation === 'kernel.pause')
          .map((call) => call.input),
      ).toStrictEqual([{ only: { type: 'conversation.thread', id: threadID } }]);
    });
  },
);

test('it shows one note in a group for the stop of its thread, and none for another', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        membershipVersion: 4,
        participants: [
          {
            threadID: 'orchard',
            inboxID: 'orchard-inbox',
            agentID: 'agent-larch',
            membershipID: 'orchard-member',
            model: null,
          },
          {
            threadID: 'orchard',
            inboxID: 'aspen-inbox',
            agentID: 'agent-aspen',
            membershipID: 'aspen-member',
            model: null,
          },
        ],
      },
      messages: [
        buildMockThreadMessage({
          messageID: 'msg-1',
          atMs: 1_800_000_000_000,
          text: 'Prune the pear.',
        }),
      ],
    }),
  );

  ctx.stub.updateValue('kernel.activity', {
    records: ['orchard', 'kitchen'].map((threadID, index) =>
      buildMockActionRecord({
        id: threadID,
        operation: 'conversation.stop',
        atMs: 1_800_000_001_000 + index,
      }),
    ),
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  ctx.stub.updateValueByInput('kernel.result', (input) => ({
    result: { kind: 'done', actionID: 'stop', value: { stopped: [] }, sources: [] },
    input: { kind: 'present', value: { threadID: pickField(input, 'actionID'), sendIDs: [] } },
  }));

  await ctx.rendered.findByText('Prune the pear.');

  const notes = await ctx.rendered.findAllByText('Stopped.');

  expect(notes).toHaveLength(1);
});

test('it retries the failed agent of a group by its ID', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('conversation.retry', { kind: 'retrying' });

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        membershipVersion: 4,
        participants: [
          {
            threadID: 'orchard',
            inboxID: 'orchard-inbox',
            agentID: 'agent-larch',
            membershipID: 'orchard-member',
            model: null,
          },
          {
            threadID: 'orchard',
            inboxID: 'aspen-inbox',
            agentID: 'agent-aspen',
            membershipID: 'aspen-member',
            model: null,
          },
        ],
      },
      messages: [],
    }),
  );

  ctx.stub.updateValueByInput('agent.transcript', (input) =>
    pickField(input, 'threadID') === 'aspen-inbox'
      ? [buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } })]
      : [],
  );

  const button = await ctx.rendered.findByRole('button', { name: 'Retry' });

  await ctx.user.click(button);

  await waitFor(() => {
    expect(
      ctx.stub.calls
        .filter((call) => call.operation === 'conversation.retry')
        .map((call) => call.input),
    ).toStrictEqual([{ threadID: 'orchard', agentID: 'agent-aspen' }]);
  });
});

test.each(['retired', 'held'])(
  'it offers no retry for the failed turn of a %s agent of a group',
  async (state) => {
    const ctx = setupTest();

    ctx.stub.updateValue('agents.list', {
      defaultAgentID: 'agent-larch',
      agents: [
        { agentID: 'agent-larch', name: 'Larch', state: 'active' },
        { agentID: 'agent-birch', name: 'Birch', state },
      ],
    });

    ctx.stub.updateValue(
      'conversation.read-thread',
      buildMockThreadRead({
        thread: {
          threadID: 'orchard',
          subject: 'Orchard layout',
          heartbeatMinutes: null,
          membershipVersion: 4,
          participants: ['larch', 'birch'].map((name) => ({
            threadID: 'orchard',
            inboxID: `${name}-inbox`,
            agentID: `agent-${name}`,
            membershipID: `${name}-member`,
            model: null,
          })),
        },
        messages: [],
      }),
    );

    ctx.stub.updateValue('agent.transcript', [
      buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } }),
    ]);

    await ctx.rendered.findByRole('button', { name: 'Retry' });

    await waitFor(() => {
      expect(ctx.rendered.getAllByRole('alert').map((alert) => alert.textContent)).toStrictEqual([
        'Larch Failed to answer. It waits until you retry or send a message.',
      ]);
    });
  },
);

test('it offers no retry in a thread whose only agent is retired', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('agents.list', {
    defaultAgentID: 'agent-aspen',
    agents: [
      { agentID: 'agent-larch', name: 'Larch', state: 'retired' },
      { agentID: 'agent-aspen', name: 'Aspen', state: 'active' },
    ],
  });

  // The failed summary's line shows once the records load, with or without a retry.
  ctx.stub.updateValue('agent.transcript', [
    buildMockTranscriptRecord({
      kind: 'request-ended',
      detail: { purpose: 'compaction', outcome: 'failed', error: 'overloaded' },
    }),
    buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } }),
  ]);

  await ctx.rendered.findByText(/failed to summarize the conversation/u);

  expect(ctx.rendered.queryByRole('button', { name: 'Retry' })).toBeNull();
});

test('it says a pause of a group is requested while the turn of any of its agents runs', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.status', {
    holds: [
      {
        subject: { type: 'conversation.thread', id: 'orchard' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
    ],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard layout',
        heartbeatMinutes: null,
        membershipVersion: 4,
        participants: [
          {
            threadID: 'orchard',
            inboxID: 'orchard-inbox',
            agentID: 'agent-larch',
            membershipID: 'orchard-member',
            model: null,
          },
          {
            threadID: 'orchard',
            inboxID: 'aspen-inbox',
            agentID: 'agent-aspen',
            membershipID: 'aspen-member',
            model: null,
          },
        ],
      },
      messages: [],
    }),
  );

  ctx.stub.updateValueByInput('agent.turns', (input) =>
    pickField(input, 'threadID') === 'aspen-inbox' ? [buildMockTurn({ endedAtMs: null })] : [],
  );

  const line = await ctx.rendered.findByText(
    'Pause requested. Open Options to resume the conversation.',
  );

  expect(line).toBeVisible();
});

test.each(['switch recipients', 'lose the chosen recipient'])(
  'it clears shared messages when you %s with sharing folded away',
  async (action) => {
    const ctx = setupTest();

    ctx.stub.updateValue('agents.list', {
      defaultAgentID: 'agent-larch',
      agents: [
        { agentID: 'agent-larch', name: 'Larch', state: 'active' },
        { agentID: 'agent-aspen', name: 'Aspen', state: 'active' },
        { agentID: 'agent-elm', name: 'Elm', state: 'active' },
      ],
    });

    ctx.stub.updateValue(
      'conversation.read-thread',
      buildMockThreadRead({
        messages: [buildMockThreadMessage({ text: 'Water the ferns.' })],
      }),
    );

    await ctx.openParticipants();

    const openAdd = await ctx.rendered.findByRole('button', { name: 'Add agent' });

    await ctx.user.click(openAdd);

    const choices = ctx.rendered.getByRole('combobox', { name: 'Agent' });
    const share = ctx.rendered.getByText('Share earlier messages');

    await ctx.user.selectOptions(choices, 'agent-aspen');
    await ctx.user.click(share);
    await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'You Water the ferns.' }));
    await ctx.user.click(share);

    if (action === 'lose the chosen recipient') {
      ctx.stub.updateValue('agents.list', {
        defaultAgentID: 'agent-larch',
        agents: [
          { agentID: 'agent-larch', name: 'Larch', state: 'active' },
          { agentID: 'agent-elm', name: 'Elm', state: 'active' },
        ],
      });

      ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });

      await waitFor(() => {
        expect(choices).toHaveValue('');
      });

      await ctx.user.click(share);

      expect(
        ctx.rendered.getByRole('checkbox', { name: 'You Water the ferns.' }),
      ).not.toBeChecked();

      await ctx.user.click(share);
    }

    await ctx.user.selectOptions(choices, 'agent-elm');
    await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Add Elm' }));

    await waitFor(() => {
      expect(
        ctx.stub.calls.find((call) => call.operation === 'conversation.add-agent')?.input,
      ).toStrictEqual({ threadID: 'conversation', agentID: 'agent-elm' });
    });
  },
);

test('it sends to the public thread when you type while an inbox link opens', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('conversation.read-thread');

  const thread = {
    threadID: 'fruit',
    subject: 'Stone fruit',
    heartbeatMinutes: null,
    membershipVersion: 5,
    participants: [
      {
        threadID: 'fruit',
        inboxID: 'orchard',
        membershipID: 'fruit-member',
        agentID: 'agent-larch',
        model: null,
      },
    ],
  };

  ctx.stub.updateValue('conversation.read-thread', buildMockThreadRead({ thread }));

  ctx.stub.updateValue('conversation.send', {
    threadID: 'fruit',
    messageID: 'next-post',
    wakes: true,
    wakeLimitReached: false,
  });

  const composer = await ctx.rendered.findByRole('textbox', { name: 'Message' });

  await ctx.user.type(composer, 'Plant apricots.');

  gate.resolve();

  await ctx.rendered.findByRole('heading', { name: 'Stone fruit' });

  expect(composer).toHaveFocus();
  expect(composer).toHaveValue('Plant apricots.');

  await ctx.user.type(composer, '{Enter}');

  await waitFor(() => {
    expect(
      ctx.stub.calls.find((call) => call.operation === 'conversation.send')?.input,
    ).toMatchObject({ threadID: 'fruit', membershipVersion: 5, message: 'Plant apricots.' });
  });

  await waitFor(() => {
    expect(
      ctx.stub.calls
        .filter((call) => call.operation === 'conversation.read-thread')
        .map((call) => call.input),
    ).toStrictEqual([{ threadID: 'orchard' }, { threadID: 'orchard' }]);
  });
});

test('it finds words you typed under an inbox link that you left before its thread loaded', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      thread: {
        threadID: 'fruit',
        subject: 'Stone fruit',
        heartbeatMinutes: null,
        membershipVersion: 5,
        participants: [
          {
            threadID: 'fruit',
            inboxID: 'orchard-inbox',
            membershipID: 'fruit-member',
            agentID: 'agent-larch',
            model: null,
          },
        ],
      },
    }),
    'conversation.list': { items: [], next: null },
    'agents.list': { defaultAgentID: 'agent-larch', agents: [] },
    'agent.transcript': [],
    'threads.list-waits': [],
    'agent.turns': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const gate = stub.hold('conversation.read-thread');

  const rendered = renderLivePages({
    stub,
    path: '/threads/orchard-inbox',
    module: {
      ...threadsModule,
      routes: (root) => {
        const layout = createRoute({
          getParentRoute: () => root,
          id: 'pages',
          component: () => (
            <ThreadDraftsProvider>
              <PopupThreadsProvider>
                <Outlet />
              </PopupThreadsProvider>
            </ThreadDraftsProvider>
          ),
        });

        return [layout.addChildren([...(threadsModule.routes?.(layout) ?? [])])];
      },
    },
  });

  const user = userEvent.setup();

  const composer = await rendered.findByRole('textbox', { name: 'Message' });

  await user.type(composer, 'Plant apricots.');

  await renderAct(() => rendered.router.navigate({ to: '/threads' }));

  await rendered.findByRole('heading', { name: 'Threads' });

  gate.resolve();

  await renderAct(() => rendered.router.navigate({ to: '/threads/fruit' }));

  await rendered.findByRole('heading', { name: 'Stone fruit' });

  expect(rendered.getByRole('textbox', { name: 'Message' })).toHaveValue('Plant apricots.');
});

test('it keeps drafts for the public thread but closes the inspector when you follow an inbox link', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'agent.transcript': [],
    'threads.list-waits': [],
    'agent.turns': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderLivePages({
    stub,
    path: '/threads/conversation',
    module: {
      ...threadsModule,
      readModelInspection: () => Promise.resolve(null),
      routes: (root) => {
        const layout = createRoute({
          getParentRoute: () => root,
          id: 'pages',
          component: () => (
            <ThreadDraftsProvider>
              <PopupThreadsProvider>
                <Outlet />
              </PopupThreadsProvider>
            </ThreadDraftsProvider>
          ),
        });

        return [layout.addChildren([...(threadsModule.routes?.(layout) ?? [])])];
      },
    },
  });

  const user = userEvent.setup();

  await rendered.findByRole('heading', { name: 'Conversation' });
  await user.type(rendered.getByRole('textbox', { name: 'Message' }), 'Order soil.');
  await user.upload(rendered.getByLabelText('Recording'), new File(['a'], 'soil.mp3'));
  await rendered.findByRole('button', { name: 'Take off soil.mp3' });
  await user.click(rendered.getByText('Options'));
  await user.click(rendered.getByRole('checkbox', { name: 'Model input' }));

  const gate = stub.hold('conversation.read-thread');

  await renderAct(() => rendered.router.navigate({ to: '/threads/larch-inbox' }));

  await rendered.findByText('Loading the conversation…');
  await user.type(rendered.getByRole('textbox', { name: 'Message' }), 'Collect seeds.');
  await user.upload(rendered.getByLabelText('Recording'), new File(['b'], 'seeds.mp3'));
  await rendered.findByRole('button', { name: 'Take off seeds.mp3' });

  gate.resolve();

  await rendered.findByRole('heading', { name: 'Conversation' });

  expect(rendered.getByRole('textbox', { name: 'Message' })).toHaveValue(
    'Order soil.\nCollect seeds.',
  );

  const send = rendered.getByRole('button', { name: 'Send' });

  expect(send).toBeDisabled();

  await user.type(rendered.getByRole('textbox', { name: 'Message' }), '{Enter}');
  await user.upload(rendered.getByLabelText('File'), new File(['c'], 'plan.csv'));
  await rendered.findByRole('button', { name: 'Take off plan.csv' });

  expect(rendered.getByRole('button', { name: 'Take off soil.mp3' })).toBeVisible();
  expect(rendered.getByText('A message takes 1 recording.')).toBeVisible();
  expect(stub.calls.some((call) => call.operation === 'conversation.send')).toBe(false);

  await user.click(rendered.getByRole('button', { name: 'Take off seeds.mp3' }));

  expect(send).toBeEnabled();
  expect(rendered.queryByText('A message takes 1 recording.')).toBeNull();

  await user.click(rendered.getByText('Options'));

  expect(rendered.getByRole('checkbox', { name: 'Model input' })).not.toBeChecked();
});

test('it shows nobody working on a message that a paused thread keeps waiting', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.status', {
    holds: [
      {
        subject: { type: 'conversation.thread', id: 'orchard' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
    ],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  await ctx.rendered.findByText('This conversation is paused. Open Options to resume it.');

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Message' }),
    'Check the gate.{Enter}',
  );

  await ctx.rendered.findByText('Sent');

  expect(ctx.rendered.queryByRole('progressbar')).toBeNull();
});

test('it keeps the focus in Options through a pause, so Escape closes them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.status', {
    holds: [],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  ctx.stub.updateValue('kernel.pause', null);

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  const options = ctx.rendered.getByText('Options');

  await ctx.user.click(options);

  const pause = await ctx.rendered.findByRole('button', { name: 'Pause thread' });

  ctx.stub.updateValue('kernel.status', {
    holds: [
      {
        subject: { type: 'conversation.thread', id: 'orchard' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
    ],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  await ctx.user.click(pause);

  const resume = await ctx.rendered.findByRole('button', { name: 'Resume thread' });

  expect(resume).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(options.closest('details')).not.toHaveAttribute('open');
  expect(options).toHaveFocus();
});

test('it moves the focus to a control that stays when you cancel a queued send', async () => {
  const ctx = setupTest();
  const activity = { nextAfterSeq: 0, nextBeforeSeq: null, hasMore: false, isStoppedEarly: false };

  ctx.stub.updateValue('kernel.status', {
    holds: [],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  ctx.stub.updateValue('conversation.stop', { stopped: [] });

  ctx.stub.updateValue('kernel.activity', {
    ...activity,
    records: [
      buildMockActionRecord({
        operation: 'mail.send',
        summary: { sentence: 'Send the pruning plan', fields: [] },
        cause: [{ type: 'threads.thread', id: 'orchard-inbox' }],
        sends: [{ sendID: 'plan', outcome: 'pending', state: 'queued' }],
      }),
    ],
  });

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });
  await ctx.user.click(ctx.rendered.getByText('Options'));

  const cancel = await ctx.rendered.findByRole('button', {
    name: 'Cancel outgoing send, Send the pruning plan',
  });

  ctx.stub.updateValue('kernel.activity', { ...activity, records: [] });

  await ctx.user.click(cancel);

  await waitFor(() => {
    expect(cancel).not.toBeInTheDocument();
  });

  await waitFor(() => {
    expect(ctx.rendered.getByRole('button', { name: 'Stop now' })).toHaveFocus();
  });
});

test('it moves the focus to the message box when the turn you interrupted ends', async () => {
  const ctx = setupTest();

  await ctx.rendered.findByRole('heading', { name: 'Orchard layout' });

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  const [stream] = ctx.streams.opened;
  const turn = { threadID: 'orchard-inbox', turnID: 'turn-1' };

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'orchard-feed' });
  stream?.push({ kind: 'preview', preview: { kind: 'turn-started', ...turn } });

  const interrupt = await ctx.rendered.findByRole('button', { name: 'Interrupt' });

  await waitFor(() => {
    expect(interrupt).toBeEnabled();
  });

  await ctx.user.click(interrupt);

  stream?.push({
    kind: 'preview',
    preview: { kind: 'turn-ended', ...turn, outcome: 'interrupted' },
  });

  await waitFor(() => {
    expect(ctx.rendered.getByRole('textbox', { name: 'Message' })).toHaveFocus();
  });
});
