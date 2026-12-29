import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Suspense, lazy } from 'react';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { PopupThreadsProvider } from '../../system/questions/popup-threads-provider.tsx';
import { QuestionPopup } from '../../system/questions/question-popup.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../system/test-utils/build-stub-page.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { UnsentProvider } from '../../system/unsent/unsent-provider.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { conversationModule } from './conversation-module.tsx';
import { ConversationProvider } from './conversation-provider.tsx';
import { Conversation } from './conversation.tsx';
import { OpenTurnContext } from './open-turn-context.ts';
import { OutboxProvider } from './outbox-provider.tsx';
import { buildMockMessage } from './test-utils/build-mock-message.ts';
import { buildMockTranscriptRecord } from './test-utils/build-mock-transcript-record.ts';
import { renderConversation } from './test-utils/render-conversation.tsx';

test('it opens the latest model reply beside the conversation', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [
      {
        messageID: 'reply-one',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'assistant' },
        state: 'present',
        text: 'Start with the orange pots.',
      },
    ],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [
        {
          ...conversationModule,
          readModelInspection: (_nixie, selection) => {
            const input =
              selection.kind === 'reply' && selection.messageID === 'reply-one'
                ? {
                    source: 'reconstructed' as const,
                    requestID: 'request-one',
                    turnID: 'turn-one',
                    agent: 'Gardener',
                    requests: [
                      {
                        requestID: 'request-one',
                        turnID: 'turn-one',
                        replyID: 'reply-one',
                        provider: 'Local',
                        model: 'Garden model',
                        purpose: 'turn' as const,
                        outcome: 'answered' as const,
                      },
                    ],
                    body: 'An invented request body.',
                    gaps: [],
                  }
                : null;

            return Promise.resolve(input);
          },
        },
      ],
      nixie: stub.nixie,
    },
  );

  await rendered.findByText('Start with the orange pots.');
  await user.click(rendered.getByRole('button', { name: 'Show what the model was sent' }));

  const pane = rendered.getByRole('complementary', { name: 'What the model was sent' });

  const body = await within(pane).findByText('An invented request body.');

  expect(body).toBeVisible();
});

test('it shows a message that nixie gave up on, but may have sent, as maybe sent with no retry', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    { 'conversation.read': [], 'kernel.actors': [], 'kernel.questions': [] },
    {
      'conversation.post': {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true },
      },
    },
  );

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [conversationModule], nixie: stub.nixie },
  );

  const box = await rendered.findByLabelText('Message');

  await user.type(box, 'Order the bulbs');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  const status = await rendered.findByText(/^Maybe sent/u);

  expect(status).toHaveTextContent(
    'Maybe sent · It may have gone through. nixie will not try to send it again.',
  );

  expect(rendered.queryByRole('button', { name: 'Retry' })).toBeNull();
});

test('it shows a message that nixie gave up on before it could go as not sent, for the user to discard', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    { 'conversation.read': [], 'kernel.actors': [], 'kernel.questions': [] },
    {
      'conversation.post': {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'abandoned', by: 'ruling' },
      },
    },
  );

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [conversationModule], nixie: stub.nixie },
  );

  const box = await rendered.findByLabelText('Message');

  await user.type(box, 'Order the bulbs');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  const status = await rendered.findByText(/^Not sent/u);

  expect(status).toHaveTextContent(
    'Not sent · It did not go through, and nixie will not try to send it again.',
  );

  await user.click(rendered.getByRole('button', { name: 'Discard' }));

  expect(rendered.queryByText('Order the bulbs')).toBeNull();
});

test('it shows the line of a fresh start below the old message once you press the button, and drops the failure notice', async () => {
  const user = userEvent.setup();
  const message = buildMockMessage({ text: 'The beans are in the shed.' });

  const failedTurn = buildMockTranscriptRecord({
    kind: 'turn-ended',
    detail: { outcome: 'failed' },
  });

  const stub = buildStubNixie({
    'conversation.read': [message],
    'conversation.start-fresh': { kind: 'started' },
    'agent.transcript': [failedTurn],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [conversationModule], nixie: stub.nixie },
  );

  await rendered.findByText('The beans are in the shed.');
  await rendered.findByRole('button', { name: 'Retry' });

  stub.updateValue('agent.transcript', [
    failedTurn,
    buildMockTranscriptRecord({ kind: 'cleared', detail: { reason: 'fresh' } }),
  ]);

  stub.updateValue('conversation.read', [
    message,
    {
      messageID: 'msg-2',
      atMs: 1_800_000_000_000,
      author: { kind: 'sender', sender: 'conversation' },
      state: 'fresh-start',
    },
  ]);

  await user.click(rendered.getByRole('button', { name: 'Start fresh' }));
  await rendered.findByRole('note', { name: 'fresh start' });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  const list = within(rendered.getByRole('list', { name: 'Conversation' }));

  expect(list.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
    expect.stringContaining('The beans are in the shed.'),
    expect.stringMatching(/^Started fresh at /u),
  ]);

  expect(rendered.getByRole('button', { name: 'Start fresh' })).toBeDisabled();
});

test('it reads the transcript again after your fresh start while its first read is on its way', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ text: 'The beans are in the shed.' })],
    'conversation.start-fresh': { kind: 'started' },
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('agent.transcript');

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [conversationModule], nixie: stub.nixie },
  );

  await rendered.findByText('The beans are in the shed.');
  await user.click(rendered.getByRole('button', { name: 'Start fresh' }));

  await waitFor(() => {
    expect(stub.calls.filter((call) => call.operation === 'agent.transcript')).toHaveLength(2);
  });
});

test('it reads the transcript again after a fresh start on another device while a read is on its way', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ text: 'The beans are in the shed.' })],
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('agent.transcript');

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
    },
  );

  await rendered.findByText('The beans are in the shed.');

  await waitFor(() => {
    expect(streams.countOpen()).toBe(1);
  });

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'agent.transcript').length;

  const before = countReads();

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'agent.cleared',
      subject: { type: 'agent.thread', id: 'conversation' },
      clear: { reason: 'fresh' },
    }),
  });

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });
});

test('it stops showing nixie working on a message once nixie took it, when the stream opened again before the answer came', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const answer = stub.hold('conversation.post');

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
    },
  );

  const box = await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await user.type(box, 'Order the bulbs');
  await user.click(rendered.getByRole('button', { name: 'Send' }));
  await rendered.findByRole('progressbar', { name: 'nixie is working' });

  streams.opened[0]?.fail(new Error('the network went away'));

  await waitFor(() => {
    timer.advance(1000);

    expect(streams.opened).toHaveLength(2);
  });

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'conversation.read').length;

  const before = countReads();

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9, feedID: 'feed-1' });

  // the page reads the messages again once it has taken the opening
  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });

  answer.resolve();

  await waitFor(() => {
    expect(rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
  });
});

test('it shows Interrupt after a reconnect only while the stream tells of a turn', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
    },
  );

  const started = {
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  } as const;

  await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });
  streams.opened[0]?.push(started);

  await rendered.findByRole('button', { name: 'Interrupt' });

  streams.opened[0]?.fail(new Error('nixie was killed'));

  // The page reads the activity on a timer of its own, so the wait before the next try may not be
  // the first timer due.
  await waitFor(() => {
    timer.advance(1000);

    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9, feedID: 'feed-1' });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
  });

  streams.opened[1]?.push(started);

  await expect(rendered.findByRole('button', { name: 'Interrupt' })).resolves.toBeInTheDocument();
});

test('it stops working when a turn fails before the posted message loads', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  ctx.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });

  await ctx.rendered.findByRole('button', { name: 'Interrupt' });

  ctx.preview({
    kind: 'turn-ended',
    threadID: 'conversation',
    turnID: 'turn-1',
    outcome: 'failed',
  });

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
  });

  stub.updateValue('conversation.read', [buildMockMessage({ text: 'Plant mint' })]);

  ctx.tell(
    buildMockWireEvent({
      eventKind: 'threads.said',
      subject: { type: 'threads.message', id: 'msg-1' },
      clear: { threadID: 'conversation' },
    }),
  );

  await waitFor(() => {
    expect(ctx.rendered.queryByText('Sent')).toBeNull();
  });

  expect(ctx.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it stays idle when you return after an unanswered turn', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  const away = ctx.rendered.getByRole('button', { name: 'Another page' });

  await user.click(away);

  ctx.preview({
    kind: 'turn-ended',
    threadID: 'conversation',
    turnID: 'turn-1',
    outcome: 'finished',
  });

  stub.updateValue('conversation.read', [buildMockMessage({ text: 'Plant mint' })]);

  await user.click(away);
  await ctx.rendered.findByText('Plant mint');

  expect(ctx.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test.each([
  { eventKind: 'events.erased', erased: false },
  { eventKind: 'threads.delivered', erased: true },
])(
  'it drops only the forgotten sent copy on $eventKind while the read is behind',
  async (event) => {
    const user = userEvent.setup();

    const stub = buildStubNixie({
      'conversation.read': [],
      'conversation.post': { messageID: 'msg-1' },
      'kernel.actors': [],
      'kernel.questions': [],
    });

    const ctx = renderConversation(stub);

    ctx.open();

    const box = await ctx.rendered.findByLabelText('Message');

    await user.type(box, 'Plant mint');
    await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
    await ctx.rendered.findByText('Sent');

    stub.updateValue('conversation.post', { messageID: 'msg-2' });

    await user.type(box, 'Plant basil');
    await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(ctx.rendered.getAllByText('Sent')).toHaveLength(2);
    });

    stub.updateValue('conversation.read', [buildMockMessage({ text: 'Plant mint' })]);

    ctx.tell(
      buildMockWireEvent({
        ...event,
        clear: { threadID: 'conversation' },
        subject: { type: 'threads.message', id: 'msg-1' },
      }),
    );

    await waitFor(() => {
      expect(ctx.rendered.queryByText('Plant mint')).toBeNull();
    });

    expect(ctx.rendered.getByText('Plant basil')).toBeVisible();
  },
);

test('it keeps working when a late end arrives for a turn that never started on this page', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  await act(async () => {
    ctx.preview({
      kind: 'turn-ended',
      threadID: 'conversation',
      turnID: 'older',
      outcome: 'finished',
    });

    await Promise.resolve();
  });

  expect(ctx.rendered.getByRole('progressbar', { name: 'nixie is working' })).toBeVisible();
});

test('it never shows the sent copy again after a read reports the message forgotten', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  const away = ctx.rendered.getByRole('button', { name: 'Another page' });

  await user.click(away);

  stub.updateValue('conversation.read', [
    {
      messageID: 'msg-1',
      atMs: 1_800_000_000_000,
      author: { kind: 'actor', actorID: 'actor-owner' },
      state: 'forgotten',
    },
  ]);

  await user.click(away);
  await ctx.rendered.findByText('— forgotten');
  await user.click(away);

  stub.hold('conversation.read');

  await user.click(away);

  expect(ctx.rendered.queryByText('Plant mint')).toBeNull();
});

test('it keeps the sent message and working indicator while the page reloads', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  const away = ctx.rendered.getByRole('button', { name: 'Another page' });

  await user.click(away);

  stub.hold('conversation.read');

  await user.click(away);

  expect(ctx.rendered.getByText('Plant mint')).toBeVisible();
  expect(ctx.rendered.getByRole('progressbar', { name: 'nixie is working' })).toBeVisible();
});

test.each([
  ['goes idle', 'msg-2', 0],
  ['keeps working', 'msg-1', 1],
] as const)(
  'it %s when Stop ends a turn whose last input was %s without a reply',
  async (_result, messageID, indicators) => {
    const user = userEvent.setup();

    const stub = buildStubNixie({
      'conversation.read': [buildMockMessage({ text: 'Plant mint' })],
      'conversation.post': { messageID: 'msg-2' },
      'kernel.actors': [],
      'kernel.questions': [],
    });

    const ctx = renderConversation(stub);
    const turn = { threadID: 'conversation', turnID: 'turn-1' };

    ctx.open();

    await ctx.rendered.findByLabelText('Message');

    ctx.preview({ kind: 'turn-started', ...turn });
    ctx.preview({ kind: 'tool-use', ...turn, name: 'garden_water' });

    await ctx.rendered.findByRole('button', { name: 'Interrupt' });
    await user.type(ctx.rendered.getByLabelText('Message'), 'Plant basil');
    await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
    await ctx.rendered.findByText('Sent');

    stub.updateValue('conversation.read', [
      buildMockMessage({ messageID: 'msg-2', text: 'Plant basil' }),
    ]);

    ctx.tell(
      buildMockWireEvent({
        eventKind: 'threads.delivered',
        subject: { type: 'threads.message', id: 'msg-2' },
        clear: { threadID: 'conversation' },
      }),
    );

    await waitFor(() => {
      expect(ctx.rendered.queryByText('Sent')).toBeNull();
    });

    ctx.preview({ kind: 'tool-use-ended', ...turn, name: 'garden_water', outcome: 'done' });

    ctx.tell(
      buildMockWireEvent({
        eventKind: 'agent.input',
        subject: { type: 'agent.thread', id: 'conversation' },
        clear: { turnID: turn.turnID, messageID },
      }),
    );

    ctx.preview({ kind: 'turn-ended', ...turn, outcome: 'interrupted' });

    await waitFor(() => {
      expect(ctx.rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
    });

    expect(ctx.rendered.queryAllByRole('progressbar', { name: 'nixie is working' })).toHaveLength(
      indicators,
    );
  },
);

test.each([1, 2])(
  'it keeps working on a later post when the first turn ends with %i messages loaded',
  async (loaded) => {
    const user = userEvent.setup();

    const stub = buildStubNixie({
      'conversation.read': [],
      'conversation.post': { messageID: 'msg-1' },
      'kernel.actors': [],
      'kernel.questions': [],
    });

    const ctx = renderConversation(stub);

    ctx.open();

    const box = await ctx.rendered.findByLabelText('Message');

    await user.type(box, 'Plant mint');
    await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
    await ctx.rendered.findByText('Sent');

    ctx.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });

    await ctx.rendered.findByRole('button', { name: 'Interrupt' });

    stub.updateValue('conversation.post', { messageID: 'msg-2' });

    await user.type(box, 'Plant basil');
    await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

    await waitFor(() => {
      expect(ctx.rendered.getAllByText('Sent')).toHaveLength(2);
    });

    const messages = [
      buildMockMessage({ text: 'Plant mint' }),
      buildMockMessage({ messageID: 'msg-2', text: 'Plant basil' }),
    ];

    stub.updateValue('conversation.read', messages.slice(0, loaded));

    ctx.tell(
      buildMockWireEvent({
        eventKind: 'threads.said',
        subject: { type: 'threads.message', id: 'msg-1' },
        clear: { threadID: 'conversation' },
      }),
    );

    await waitFor(() => {
      expect(ctx.rendered.queryAllByText('Sent')).toHaveLength(2 - loaded);
    });

    ctx.preview({
      kind: 'turn-ended',
      threadID: 'conversation',
      turnID: 'turn-1',
      outcome: 'finished',
    });

    await waitFor(() => {
      expect(ctx.rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
    });

    expect(ctx.rendered.getByRole('progressbar', { name: 'nixie is working' })).toBeVisible();
  },
);

test('it leaves a sent message on its earlier page when you return to the conversation', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  const away = ctx.rendered.getByRole('button', { name: 'Another page' });

  await user.click(away);

  stub.updateValue(
    'conversation.read',
    Array.from({ length: 100 }, (_, index) =>
      buildMockMessage({ messageID: `later-${index}`, text: `Row ${index}` }),
    ),
  );

  await user.click(away);
  await ctx.rendered.findByText('Row 99');

  expect(ctx.rendered.queryByText('Plant mint')).toBeNull();
  expect(ctx.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it stops showing nixie working on a message whose turn ended with no reply while the stream was away', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
    },
  );

  const box = await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await user.type(box, 'Order the bulbs');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByRole('button', { name: 'Interrupt' });
  await rendered.findByRole('progressbar', { name: 'nixie is working' });

  streams.opened[0]?.fail(new Error('the network went away'));

  await waitFor(() => {
    timer.advance(1000);

    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9, feedID: 'feed-1' });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
  });

  expect(rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it shows Interrupt on a page that opens after the stream told of the turn', async () => {
  const streams = buildLiveStreams();
  const page = Promise.withResolvers<{ default: typeof Conversation }>();
  const Page = lazy(() => page.promise);

  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <Suspense
            fallback={
              <OpenTurnContext.Consumer>{(turnID) => turnID ?? 'none'}</OpenTurnContext.Consumer>
            }
          >
            <Page />
          </Suspense>
        </ConversationProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
    },
  );

  await rendered.findByText('none');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByText('turn-1');

  page.resolve({ default: Conversation });

  await expect(rendered.findByRole('button', { name: 'Interrupt' })).resolves.toBeInTheDocument();
});

test('it keeps its buttons off from a hide until it has read the new and the forgotten messages, trying again when a read fails', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const message = buildMockMessage({ text: 'The key is under the blue pot.' });

  const stub = buildStubNixie({
    'conversation.read': [message],
    'agent.transcript': [
      buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } }),
    ],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  const buttons = ['Start fresh', 'Forget', 'Retry', 'Interrupt'];

  const readOff = () =>
    buttons.filter(
      (name) => rendered.queryByRole('button', { name })?.hasAttribute('disabled') === true,
    );

  await rendered.findByText('The key is under the blue pot.');
  await rendered.findByRole('button', { name: 'Retry' });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-2' },
  });

  await rendered.findByRole('button', { name: 'Interrupt' });

  act(page.hide);

  const offAtOnce = readOff();
  const failing = stub.hold('conversation.read');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9, feedID: 'feed-1' });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
  });

  failing.reject(new TypeError('Failed to fetch'));

  // the wait before the next try is under way once the page has a timer for it
  await rendered.findByText('The conversation did not load.', { exact: false });

  const offAfterFailure = readOff();

  stub.release('conversation.read');

  stub.updateValue('conversation.read', [
    {
      messageID: message.messageID,
      atMs: message.atMs,
      author: message.author,
      state: 'forgotten',
    },
  ]);

  await waitFor(() => {
    timer.advance(1000);

    expect(readOff()).toStrictEqual([]);
  });

  expect({ offAtOnce, offAfterFailure }).toStrictEqual({
    offAtOnce: ['Start fresh', 'Forget', 'Retry', 'Interrupt'],
    offAfterFailure: ['Start fresh', 'Forget', 'Retry'],
  });

  expect(rendered.queryByText('The key is under the blue pot.')).toBeNull();
});

test('it reads no more once the page hides during the read it began because a message arrived', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ messageID: 'msg-0', text: 'Is the hose on?' })],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'conversation.read').length;

  await rendered.findByText('Is the hose on?');

  const before = countReads();
  const first = stub.hold('conversation.read');

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'threads.said', clear: { threadID: 'conversation' } }),
  });

  await waitFor(() => {
    expect(countReads()).toBe(before + 1);
  });

  act(page.hide);

  stub.hold('conversation.read');

  // a full page, after which a page on screen reads the next one
  stub.updateValue(
    'conversation.read',
    Array.from({ length: 100 }, (_, index) =>
      buildMockMessage({ messageID: `msg-${index + 1}`, text: `Row ${index + 1} is watered.` }),
    ),
  );

  first.resolve();

  await rendered.findByText('Row 100 is watered.');

  expect(countReads()).toBe(before + 1);
});

test('it removes only the reported message without rereading the history', async () => {
  const stub = buildStubNixie({
    'conversation.read': [
      buildMockMessage({ messageID: 'msg-1', text: 'Find a shovel.' }),
      buildMockMessage({ messageID: 'msg-2', text: 'Bring gloves.' }),
    ],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const page = renderConversation(stub);

  await page.rendered.findByText('Find a shovel.');

  const reads = () => stub.calls.filter((call) => call.operation === 'conversation.read').length;
  const before = reads();

  for (const id of ['other-thread', 'msg-1']) {
    page.tell(
      buildMockWireEvent({ eventKind: 'events.erased', subject: { type: 'threads.message', id } }),
    );
  }

  await waitFor(() => {
    expect(page.rendered.queryByText('Find a shovel.')).toBeNull();
  });

  expect(page.rendered.getByText('Bring gloves.')).toBeVisible();
  expect(reads()).toBe(before);
});

test('it reads the newest page no more when a read fails after the page hides', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ text: 'The beans are in the shed.' })],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'conversation.read').length;

  await rendered.findByText('The beans are in the shed.');

  const before = countReads();
  const failing = stub.hold('conversation.read');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await waitFor(() => {
    expect(countReads()).toBe(before + 2);
  });

  act(page.hide);

  failing.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(streams.countOpen()).toBe(0);
  });

  // the failed read leaves no mark on the page, so let its handler run
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(countReads()).toBe(before + 2);
});

test('it drops the words of a message forgotten while the first page was on its way', async () => {
  const message = buildMockMessage({ messageID: 'msg-1', text: 'The key is under the pot.' });
  const stub = buildStubNixie({ 'kernel.actors': [], 'kernel.questions': [] });

  stub.updateValue('conversation.read', [message]);

  const first = stub.hold('conversation.read');
  const page = renderConversation(stub);

  await waitFor(() => {
    expect(stub.calls.map((call) => call.operation)).toContain('conversation.read');
  });

  stub.release('conversation.read');

  page.tell(
    buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'threads.message', id: message.messageID },
    }),
  );

  first.resolve();

  await waitFor(() => {
    expect(page.rendered.getByRole('list', { name: 'Conversation' })).toHaveTextContent(
      'forgotten',
    );
  });

  expect(page.rendered.queryByText('The key is under the pot.')).toBeNull();
});

test('it reads the first page anew when it can not read what was forgotten meanwhile', async () => {
  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('conversation.read');

  const page = renderConversation(stub);

  const countReads = (field: 'afterMessageID' | 'forgotten' | null) =>
    stub.calls.filter(
      (call) =>
        call.operation === 'conversation.read' &&
        (field === null
          ? pickField(call.input, 'forgotten') === undefined
          : pickField(call.input, field) !== undefined),
    ).length;

  await waitFor(() => {
    expect(countReads(null)).toBe(1);
  });

  const failing = stub.hold('conversation.read');

  page.open();

  await waitFor(() => {
    expect(countReads('forgotten')).toBe(1);
  });

  failing.reject(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(countReads(null)).toBe(2);
  });
});

test('it keeps Retry off while the read of how the last turn ended fails, and turns it on once a later try works', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [],
    'agent.transcript': [
      buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } }),
    ],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  await rendered.findByRole('button', { name: 'Retry' });

  act(page.hide);

  const failing = stub.hold('agent.transcript');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  // the open stream has ended the wait for it, and only the calls that say what the page shows wait
  await waitFor(() => {
    expect(stub.shows).toHaveLength(1);
    expect(timer.countPending()).toBe(1);
  });

  failing.reject(new TypeError('Failed to fetch'));

  // the wait before the next try has begun
  await waitFor(() => {
    expect(timer.countPending()).toBe(2);
  });

  const isOffAfterFailure = rendered
    .getByRole('button', { name: 'Retry' })
    .hasAttribute('disabled');

  stub.release('agent.transcript');

  await waitFor(() => {
    timer.advance(1000);

    expect(rendered.getByRole('button', { name: 'Retry' })).toBeEnabled();
  });

  expect(isOffAfterFailure).toBeTrue();
});

test('it keeps its buttons off while the read of what another tab forgot fails, and drops the words once a later try works', async () => {
  const page = buildStubPage(false);
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const message = buildMockMessage({ text: 'The spare key is in the shed.' });

  const stub = buildStubNixie({
    'conversation.read': [message],
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  await rendered.findByText('The spare key is in the shed.');

  // nothing new and nothing forgotten yet
  stub.updateValue('conversation.read', []);

  const failing = stub.hold('conversation.read');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  const countForgottenReads = () =>
    stub.calls.filter((call) => pickField(call.input, 'forgotten') === true).length;

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await waitFor(() => {
    expect(countForgottenReads()).toBe(1);
  });

  failing.reject(new TypeError('Failed to fetch'));

  await rendered.findByText('The conversation did not load.', { exact: false });

  const isOffAfterFailure = rendered
    .getByRole('button', { name: 'Forget' })
    .hasAttribute('disabled');

  stub.release('conversation.read');

  stub.updateValue('conversation.read', [
    {
      messageID: message.messageID,
      atMs: message.atMs,
      author: message.author,
      state: 'forgotten',
    },
  ]);

  await waitFor(() => {
    timer.advance(1000);

    expect(rendered.getByRole('button', { name: 'Start fresh' })).toBeEnabled();
  });

  expect({
    isOffAfterFailure,
    words: rendered.queryByText('The spare key is in the shed.'),
  }).toStrictEqual({ isOffAfterFailure: true, words: null });
});

test('it offers Start fresh and no Interrupt once it reads that a turn ended while the page was hidden, with live updates blocked', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ text: 'Is the hose on?' })],
    'agent.transcript': [buildMockTranscriptRecord({ kind: 'input', turnID: 'turn-1' })],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  await rendered.findByText('Is the hose on?');

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByRole('button', { name: 'Interrupt' });

  act(page.hide);

  stub.updateValue('agent.transcript', [
    buildMockTranscriptRecord({ kind: 'turn-ended', turnID: 'turn-1' }),
  ]);

  streams.refuseNext(new Error('the proxy blocks the stream'), 10);
  page.show();

  await waitFor(() => {
    timer.advance(1000);

    expect(rendered.getByRole('button', { name: 'Start fresh' })).toBeEnabled();
  });

  expect(rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
});

test('it sends a message again under the client action ID it went out with first', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'message-1' },
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const answer = stub.hold('conversation.post');

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  await user.type(rendered.getByRole('textbox', { name: 'Message' }), 'Water the ferns.');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  answer.reject(new TypeError('Failed to fetch'));

  const retry = await rendered.findByRole('button', { name: 'Retry' });

  stub.release('conversation.post');

  await user.click(retry);
  await rendered.findByText('Sent');

  const names = stub.calls
    .filter((call) => call.operation === 'conversation.post')
    .map((call) => call.clientActionID);

  expect({ names, isOne: new Set(names).size === 1 }).toStrictEqual({
    names: [expect.toBeString(), expect.toBeString()],
    isOne: true,
  });
});

test('it shows the picture of an unsent message after a reload', async () => {
  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('files.upload');

  await stub.nixie.storage.files.write('press-1', [
    new File(['a leaf'], 'leaf.png', { type: 'image/png' }),
  ]);

  stub.nixie.storage.write(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'What is this?',
      files: [{ name: 'leaf.png', mediaType: 'image/png' }],
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  const page = renderConversation(stub);

  const picture = await page.rendered.findByRole('img', { name: 'leaf.png' });

  expect(picture).toBeVisible();
});

test.each([
  {
    outcome: 'forgotten',
    result: {
      kind: 'done' as const,
      actionID: 'action-2',
      value: [
        {
          messageID: 'msg-1',
          author: { kind: 'actor', actorID: 'actor-owner' },
          atMs: 1_800_000_000_000,
          state: 'forgotten',
        },
      ],
    },
  },
  {
    outcome: 'failed',
    result: { kind: 'failed' as const, actionID: 'action-2', reason: 'Read failed' },
  },
  {
    outcome: 'denied',
    result: {
      kind: 'denied' as const,
      actionID: 'action-2',
      reason: { text: 'Quiet hours', credits: [] },
    },
  },
])('it drops a recovered copy when the read is $outcome', async (row) => {
  const stub = buildStubNixie(
    { 'kernel.actors': [], 'kernel.questions': [] },
    { 'conversation.read': row.result },
  );

  stub.nixie.storage.write(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  stub.settlePress('press-1', {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'msg-1' },
  });

  const ctx = renderConversation(stub);

  await waitFor(() => {
    expect(stub.nixie.storage.read('nixie.unsent.message.press-1')).toBeNull();
  });

  expect(ctx.rendered.queryByText('Water the ferns.')).toBeNull();

  expect(stub.calls).toContainEqual(
    expect.objectContaining({
      operation: 'conversation.read',
      input: expect.objectContaining({ messageID: 'msg-1' }),
    }),
  );

  expect(stub.calls.filter((call) => call.operation === 'conversation.post')).toStrictEqual([]);
});

test('it shows a message that nixie posted before its answer was lost, and waits for no reply to it', async () => {
  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.nixie.storage.write(
    'nixie.unsent.message.press-1',
    JSON.stringify({
      clientActionID: 'press-1',
      operation: 'conversation.post',
      text: 'Water the ferns.',
      sessionID: 'session-1',
      writtenAtMs: 1_800_000_000_000,
    }),
  );

  stub.settlePress('press-1', {
    kind: 'done',
    actionID: 'action-1',
    value: { messageID: 'message-1' },
  });

  const gate = stub.hold('conversation.read');
  const ctx = renderConversation(stub);

  await waitFor(() => {
    expect(stub.calls.some((call) => pickField(call.input, 'messageID') === 'message-1')).toBe(
      true,
    );
  });

  act(() => {
    ctx.tell(buildMockWireEvent({ eventKind: 'kernel.action-settled' }));
  });

  gate.resolve();

  await ctx.rendered.findByText('Sent');

  expect(stub.finds).toStrictEqual(['press-1']);
  expect(ctx.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it interrupts a later turn under a new ID after an interrupt that got no answer', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();

  const stub = buildStubNixie(
    {
      'conversation.read': [],
      'agent.transcript': [],
      'kernel.actors': [],
      'kernel.questions': [],
    },
    { 'agent.interrupt': { kind: 'stopped', hasBegun: false } },
  );

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  const first = await rendered.findByRole('button', { name: 'Interrupt' });

  await user.click(first);
  await rendered.findByText(/^The interrupt did not finish\./u);

  streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'turn-ended',
      threadID: 'conversation',
      turnID: 'turn-1',
      outcome: 'interrupted',
    },
  });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Interrupt' })).toBeNull();
  });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-2' },
  });

  const second = await rendered.findByRole('button', { name: 'Interrupt' });

  await user.click(second);

  await waitFor(() => {
    const ids = stub.calls
      .filter((call) => call.operation === 'agent.interrupt')
      .map((call) => call.clientActionID);

    expect({ presses: ids.length, names: new Set(ids).size }).toStrictEqual({
      presses: 2,
      names: 2,
    });
  });
});

test('it pops up a card that came from the conversation over it, and leaves out one from a task', async () => {
  const stub = buildStubNixie({
    'conversation.read': [],
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [
      buildMockQuestion({
        id: 'question-1',
        cause: [{ type: 'threads.thread', id: 'conversation' }],
        description: {
          kind: 'drawn',
          value: { sentence: 'Water the bean bed', fields: [] },
          version: 'version-1',
        },
      }),
      buildMockQuestion({
        id: 'question-2',
        cause: [{ type: 'threads.thread', id: 'task-thread' }],
      }),
    ],
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <PopupThreadsProvider>
            <QuestionPopup />
            <Conversation />
          </PopupThreadsProvider>
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    { modules: [conversationModule], nixie: stub.nixie },
  );

  const popup = await rendered.findByRole('complementary', { name: 'Approval' });

  expect(
    within(popup)
      .getAllByRole('region', { hidden: true })
      .map((card) => card.textContent),
  ).toStrictEqual([expect.stringMatching(/^Water the bean bed/u)]);
});

test('it tells nixie that you look at the conversation', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [],
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    },
  );

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(stub.shows).toHaveLength(1);
  });

  expect(stub.shows).toStrictEqual([{ feedID: 'feed-1', threadID: 'conversation' }]);
});

test('it shows the working line beside the spinner, and the spinner alone once nixie clears it', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <OutboxProvider>
          <Conversation />
        </OutboxProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [conversationModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
    },
  );

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  const spinner = await rendered.findByRole('progressbar', { name: 'nixie is working' });

  const wordsBefore = spinner.parentElement?.textContent;

  streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'feature',
      name: 'workingline',
      threadID: 'conversation',
      value: 'Counting the pots…',
    },
  });

  await rendered.findByText('Counting the pots…');

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'feature', name: 'workingline', threadID: 'conversation', value: null },
  });

  await waitFor(() => {
    expect(rendered.queryByText('Counting the pots…')).toBeNull();
  });

  expect({ wordsBefore, spinner: spinner.isConnected }).toStrictEqual({
    wordsBefore: '',
    spinner: true,
  });
});
