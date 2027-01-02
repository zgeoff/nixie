import { expect, test } from 'bun:test';
import { createRoute } from '@tanstack/react-router';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Suspense, lazy } from 'react';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { PopupThreadsProvider } from '../../system/questions/popup-threads-provider.tsx';
import { QuestionPopup } from '../../system/questions/question-popup.tsx';
import { useSubjectNameReads } from '../../system/subjects/use-subject-name-reads.ts';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../system/test-utils/build-stub-page.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../system/unsent/unsent-provider.tsx';
import { conversationModule } from './conversation-module.tsx';
import { ConversationProvider } from './conversation-provider.tsx';
import { LiveTurnsContext } from './live-turns-context.ts';
import { buildMockThreadMessage } from './test-utils/build-mock-thread-message.ts';
import { buildMockThreadRead } from './test-utils/build-mock-thread-read.ts';
import { buildMockTranscriptRecord } from './test-utils/build-mock-transcript-record.ts';
import { renderConversation } from './test-utils/render-conversation.tsx';
import { ThreadPage } from './threads/thread-page.tsx';

test('it shows a message that nixie gave up on, but may have sent, as maybe sent with no retry', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {
      'conversation.read-thread': buildMockThreadRead(),
      'kernel.actors': [],
      'kernel.questions': [],
    },
    {
      'conversation.send': {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'abandoned', by: 'ruling', mayHaveGone: true },
      },
    },
  );

  const rendered = renderConversation(stub).rendered;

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
    {
      'conversation.read-thread': buildMockThreadRead(),
      'kernel.actors': [],
      'kernel.questions': [],
    },
    {
      'conversation.send': {
        kind: 'sent',
        actionID: 'action-1',
        outcome: { kind: 'abandoned', by: 'ruling' },
      },
    },
  );

  const rendered = renderConversation(stub).rendered;

  const box = await rendered.findByLabelText('Message');

  await user.type(box, 'Order the bulbs');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  const status = await rendered.findByText(/^Not sent/u);

  expect(status).toHaveTextContent(
    'Not sent · It did not go through, and nixie will not try to send it again.',
  );

  await user.click(rendered.getByRole('button', { name: 'Discard' }));

  expect(rendered.queryByText('Order the bulbs')).toBeNull();

  await waitFor(() => {
    expect(document.body).not.toHaveFocus();
  });
});

test('it shows the line of a fresh start below the old message once you press the button, and drops the failure notice', async () => {
  const user = userEvent.setup();
  const message = buildMockThreadMessage({ text: 'The beans are in the shed.' });

  const failedTurn = buildMockTranscriptRecord({
    kind: 'turn-ended',
    detail: { outcome: 'failed' },
  });

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({ messages: [message] }),
    'conversation.start-fresh': { kind: 'started' },
    'agent.transcript': [failedTurn],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub).rendered;

  await rendered.findByText('The beans are in the shed.');
  await rendered.findByRole('button', { name: 'Retry' });

  stub.updateValue('agent.transcript', [
    failedTurn,
    buildMockTranscriptRecord({ kind: 'cleared', detail: { reason: 'fresh' } }),
  ]);

  stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        message,
        buildMockThreadMessage({
          messageID: 'msg-2',
          author: { kind: 'feature', feature: 'conversation' },
          state: 'fresh-start',
          text: null,
        }),
      ],
    }),
  );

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

  expect(rendered.getByRole('button', { name: 'Start fresh' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('it reads the transcript again after your fresh start while its first read is on its way', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      messages: [buildMockThreadMessage({ text: 'The beans are in the shed.' })],
    }),
    'conversation.start-fresh': { kind: 'started' },
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('agent.transcript');

  const rendered = renderConversation(stub).rendered;

  await rendered.findByText('The beans are in the shed.');
  await user.click(rendered.getByRole('button', { name: 'Start fresh' }));

  await waitFor(() => {
    expect(stub.calls.filter((call) => call.operation === 'agent.transcript')).toHaveLength(2);
  });
});

test('it reads the transcript again after a fresh start on another device while a read is on its way', async () => {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      messages: [buildMockThreadMessage({ text: 'The beans are in the shed.' })],
    }),
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('agent.transcript');

  const rendered = renderConversation(stub, { streams }).rendered;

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
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'msg-1',
      wakes: true,
      wakeLimitReached: false,
    },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const answer = stub.hold('conversation.send');

  const rendered = renderConversation(stub, {
    streams,
    nixie: { startTimer: timer.startTimer },
  }).rendered;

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
    stub.calls.filter((call) => call.operation === 'conversation.read-thread').length;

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
    'conversation.read-thread': buildMockThreadRead(),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { startTimer: timer.startTimer },
  }).rendered;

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

test.each([
  {
    title: 'keeps the words of a reply that goes on after a reconnect',
    messageID: 'msg-reply',
    shown: 'The ferns need more shade.',
  },
  {
    title: 'drops the words of a reply that starts again after a reconnect',
    messageID: 'msg-again',
    shown: 'more shade.',
  },
])('it $title', async (row) => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { startTimer: timer.startTimer },
  }).rendered;

  const turn = { threadID: 'conversation', turnID: 'turn-1' };

  await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'text-delta', ...turn, messageID: 'msg-reply', text: 'The ferns need ' },
  });

  await rendered.findByText('The ferns need');

  streams.opened[0]?.fail(new Error('the network went away'));

  await waitFor(() => {
    timer.advance(1000);

    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9, feedID: 'feed-1' });
  streams.opened[1]?.push({ kind: 'preview', preview: { kind: 'turn-started', ...turn } });

  await rendered.findByRole('button', { name: 'Interrupt' });

  const whileWaiting = rendered.queryByText('The ferns need')?.textContent;

  streams.opened[1]?.push({
    kind: 'preview',
    preview: { kind: 'text-delta', ...turn, messageID: row.messageID, text: 'more shade.' },
  });

  await rendered.findByText(/more shade\.$/u);

  const replies = rendered.getAllByRole('listitem', { name: /is writing$/u });

  expect(whileWaiting).toBe('The ferns need');
  expect(replies.map((reply) => reply.querySelector('p')?.textContent)).toStrictEqual([row.shown]);
});

test('it stays idle when you return after an unanswered turn', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'msg-1',
      wakes: true,
      wakeLimitReached: false,
    },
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

  stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({ messages: [buildMockThreadMessage({ text: 'Plant mint' })] }),
  );

  await user.click(away);
  await ctx.rendered.findByText('Plant mint');

  expect(ctx.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it leaves a sent message on its earlier page when you return to the conversation', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'msg-1',
      wakes: true,
      wakeLimitReached: false,
    },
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
    'conversation.read-thread',
    buildMockThreadRead({
      messages: Array.from({ length: 100 }, (_, index) =>
        buildMockThreadMessage({ messageID: `later-${index}`, text: `Row ${index}` }),
      ),
      next: 'later-0',
    }),
  );

  await user.click(away);
  await ctx.rendered.findByText('Row 99');

  expect(ctx.rendered.queryByText('Plant mint')).toBeNull();
  expect(ctx.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it drops only the forgotten sent copy while the read is behind', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'msg-1',
      wakes: true,
      wakeLimitReached: false,
    },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const ctx = renderConversation(stub);

  ctx.open();

  const box = await ctx.rendered.findByLabelText('Message');

  await user.type(box, 'Plant mint');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));
  await ctx.rendered.findByText('Sent');

  stub.updateValue('conversation.send', {
    threadID: 'conversation',
    messageID: 'msg-2',
    wakes: true,
    wakeLimitReached: false,
  });

  await user.type(box, 'Plant basil');
  await user.click(ctx.rendered.getByRole('button', { name: 'Send' }));

  await waitFor(() => {
    expect(ctx.rendered.getAllByText('Sent')).toHaveLength(2);
  });

  stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({ messages: [buildMockThreadMessage({ text: 'Plant mint' })] }),
  );

  ctx.tell(
    buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'conversation.message', id: 'msg-1' },
    }),
  );

  await waitFor(() => {
    expect(ctx.rendered.queryByText('Plant mint')).toBeNull();
  });

  expect(ctx.rendered.getByText('Plant basil')).toBeVisible();
});

test('it never shows the sent copy again after a read reports the message forgotten', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'msg-1',
      wakes: true,
      wakeLimitReached: false,
    },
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
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [buildMockThreadMessage({ text: null })],
    }),
  );

  await user.click(away);
  await ctx.rendered.findByText('— forgotten');
  await user.click(away);

  stub.hold('conversation.read-thread');

  await user.click(away);

  expect(ctx.rendered.queryByText('Plant mint')).toBeNull();
});

test('it stops showing nixie working on a message whose turn ended with no reply while the stream was away', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'msg-1',
      wakes: true,
      wakeLimitReached: false,
    },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { startTimer: timer.startTimer },
  }).rendered;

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

test('it still says why any thread waits for its model once you come back to its page', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      thread: {
        threadID: 'orchard',
        subject: 'Orchard',
        heartbeatMinutes: null,
        membershipVersion: 1,
        participants: [
          {
            threadID: 'orchard',
            inboxID: 'orchard-inbox',
            agentID: 'agent-larch',
            membershipID: 'member-larch',
            model: null,
          },
        ],
      },
    }),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const page = renderConversation(stub, { threadID: 'orchard' });

  page.open();

  await page.rendered.findByLabelText('Message');

  page.preview({ kind: 'turn-started', threadID: 'orchard-inbox', turnID: 'turn-1' });

  page.preview({
    kind: 'model-wait',
    threadID: 'orchard-inbox',
    waitsFor: { kind: 'sandbox-host' },
  });

  await page.rendered.findByText(/the sandbox host .* isn’t ready/u);

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await user.click(away);
  await user.click(away);

  const reason = await page.rendered.findByText(/the sandbox host .* isn’t ready/u);

  expect(reason).toBeVisible();
  expect(page.rendered.getByRole('button', { name: 'Interrupt' })).toBeVisible();
});

test('it says why the main conversation waits for its model while its messages load', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('conversation.read-thread');

  const page = renderConversation(stub);

  await page.rendered.findByLabelText('Message');

  page.open();
  page.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });

  page.preview({
    kind: 'model-wait',
    threadID: 'conversation',
    waitsFor: { kind: 'sandbox-host' },
  });

  const reason = await page.rendered.findByText(/the sandbox host .* isn’t ready/u);

  expect(reason).toBeVisible();
  expect(page.rendered.getByRole('button', { name: 'Interrupt' })).toBeVisible();
});

test('it shows the notes of the main conversation while its messages load', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.hold('conversation.read-thread');

  const page = renderConversation(stub, {
    modules: [
      {
        name: 'skills',
        useTimelineNotes: (thread) => ({
          notes: [],
          isFailed: thread.inboxIDs.includes('conversation'),
          retry: () => {},
          render: () => null,
        }),
      },
    ],
  });

  const failure = await page.rendered.findByText('Some changes nixie made did not load.');

  expect(failure).toBeVisible();
});

test('it shows Interrupt on a page that opens after the stream told of the turn', async () => {
  const streams = buildLiveStreams();
  const page = Promise.withResolvers<{ default: typeof ThreadPage }>();
  const Page = lazy(() => page.promise);

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <Suspense
            fallback={
              <LiveTurnsContext.Consumer>
                {(turns) => turns.get('conversation')?.turnID ?? 'none'}
              </LiveTurnsContext.Consumer>
            }
          >
            <Page threadID="conversation" />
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

  page.resolve({ default: ThreadPage });

  await expect(rendered.findByRole('button', { name: 'Interrupt' })).resolves.toBeInTheDocument();
});

test('it keeps its buttons off from a hide until it has read the new and the forgotten messages, trying again when a read fails', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const message = buildMockThreadMessage({ text: 'The key is under the blue pot.' });

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({ messages: [message] }),
    'agent.transcript': [
      buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } }),
    ],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { page: page.view, startTimer: timer.startTimer },
  }).rendered;

  const buttons = ['Start fresh', 'Forget', 'Retry', 'Interrupt'];

  const readOff = () =>
    buttons.filter((name) => {
      const role = name === 'Forget' ? 'menuitem' : 'button';

      return rendered.queryByRole(role, { name })?.hasAttribute('disabled') === true;
    });

  await rendered.findByText('The key is under the blue pot.');
  await rendered.findByRole('button', { name: 'Retry' });

  const user = userEvent.setup();

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-2' },
  });

  await rendered.findByRole('button', { name: 'Interrupt' });

  act(page.hide);

  const offAtOnce = readOff();
  const failing = stub.hold('conversation.read-thread');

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

  stub.release('conversation.read-thread');

  stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [{ ...message, text: null }],
    }),
  );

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

test('it removes only the reported message', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      messages: [
        buildMockThreadMessage({ messageID: 'msg-1', text: 'Find a shovel.' }),
        buildMockThreadMessage({ messageID: 'msg-2', text: 'Bring gloves.' }),
      ],
    }),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const page = renderConversation(stub);

  await page.rendered.findByText('Find a shovel.');

  for (const id of ['other-thread', 'msg-1']) {
    page.tell(
      buildMockWireEvent({ eventKind: 'events.erased', subject: { type: 'threads.message', id } }),
    );
  }

  await waitFor(() => {
    expect(page.rendered.queryByText('Find a shovel.')).toBeNull();
  });

  expect(page.rendered.getByText('Bring gloves.')).toBeVisible();
});

test('it drops the words of a message forgotten while the first page was on its way', async () => {
  const message = buildMockThreadMessage({ messageID: 'msg-1', text: 'The key is under the pot.' });

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.questions': [],
  });

  stub.updateValue('conversation.read-thread', buildMockThreadRead({ messages: [message] }));

  const first = stub.hold('conversation.read-thread');
  const page = renderConversation(stub);

  await waitFor(() => {
    expect(stub.calls.map((call) => call.operation)).toContain('conversation.read-thread');
  });

  stub.release('conversation.read-thread');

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

test('it keeps Retry off while the read of how the last turn ended fails, and turns it on once a later try works', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'agent.transcript': [
      buildMockTranscriptRecord({ kind: 'turn-ended', detail: { outcome: 'failed' } }),
    ],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { page: page.view, startTimer: timer.startTimer },
  }).rendered;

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
  const message = buildMockThreadMessage({ text: 'The spare key is in the shed.' });

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({ messages: [message] }),
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { page: page.view, startTimer: timer.startTimer },
  }).rendered;

  await rendered.findByText('The spare key is in the shed.');

  const user = userEvent.setup();

  await user.click(rendered.getByRole('button', { name: 'Message actions' }));

  const failing = stub.hold('conversation.read-thread');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'conversation.read-thread').length;

  const before = countReads();

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });

  failing.reject(new TypeError('Failed to fetch'));

  await rendered.findByText('The conversation did not load.', { exact: false });

  const isOffAfterFailure = rendered
    .getByRole('menuitem', { name: 'Forget' })
    .hasAttribute('disabled');

  stub.release('conversation.read-thread');

  stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [{ ...message, text: null }],
    }),
  );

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
    'conversation.read-thread': buildMockThreadRead({
      messages: [buildMockThreadMessage({ text: 'Is the hose on?' })],
    }),
    'agent.transcript': [buildMockTranscriptRecord({ kind: 'input', turnID: 'turn-1' })],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, {
    streams,
    nixie: { page: page.view, startTimer: timer.startTimer },
  }).rendered;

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
    'conversation.read-thread': buildMockThreadRead(),
    'conversation.send': {
      threadID: 'conversation',
      messageID: 'message-1',
      wakes: true,
      wakeLimitReached: false,
    },
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const answer = stub.hold('conversation.send');
  const rendered = renderConversation(stub, { streams }).rendered;

  const box = await rendered.findByRole('textbox', { name: 'Message' });

  await user.type(box, 'Water the ferns.');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  answer.reject(new TypeError('Failed to fetch'));

  const retry = await rendered.findByRole('button', { name: 'Retry' });

  stub.release('conversation.send');

  await user.click(retry);
  await rendered.findByText('Sent');

  const names = stub.calls
    .filter((call) => call.operation === 'conversation.send')
    .map((call) => call.clientActionID);

  expect({ names, isOne: new Set(names).size === 1 }).toStrictEqual({
    names: [expect.toBeString(), expect.toBeString()],
    isOne: true,
  });
});

test('it shows the picture of an unsent message after a reload', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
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
    {
      'conversation.read-thread': buildMockThreadRead(),
      'kernel.actors': [],
      'kernel.questions': [],
    },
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

test('it interrupts a later turn under a new ID after an interrupt that got no answer', async () => {
  const user = userEvent.setup();
  const streams = buildLiveStreams();

  const stub = buildStubNixie(
    {
      'conversation.read-thread': buildMockThreadRead(),
      'agent.transcript': [],
      'kernel.actors': [],
      'kernel.questions': [],
    },
    { 'agent.interrupt': { kind: 'stopped', hasBegun: false } },
  );

  const rendered = renderConversation(stub, { streams }).rendered;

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

test('it pops up a card that came from the conversation over it, and leaves out one from another thread', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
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
        cause: [{ type: 'threads.thread', id: 'thread-1' }],
      }),
    ],
  });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <ConversationProvider>
          <PopupThreadsProvider>
            <QuestionPopup />
            <ThreadPage threadID="conversation" />
          </PopupThreadsProvider>
        </ConversationProvider>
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
    'conversation.read-thread': buildMockThreadRead(),
    'agent.transcript': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  renderConversation(stub, { streams });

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
    'conversation.read-thread': buildMockThreadRead(),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = renderConversation(stub, { streams }).rendered;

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

test('it names a thread anew once you forget the message that its name came from', async () => {
  const read = buildMockThreadRead();

  const stub = buildStubNixie({
    'conversation.read-thread': { ...read, thread: { ...read.thread, subject: 'Order the seeds' } },
  });

  const thread = { type: 'conversation.thread', id: 'thread-2' };

  const Heading = (): ReactNode => {
    const [name] = useSubjectNameReads([thread]);

    return <h3>{name?.text}</h3>;
  };

  const rendered = renderLivePages({
    stub,
    module: {
      ...conversationModule,
      routes: (root) => [
        createRoute({ getParentRoute: () => root, path: '/heading', component: Heading }),
      ],
    },
    path: '/heading',
    erasedSubject: { type: 'conversation.message', id: 'msg-1' },
  });

  await rendered.findByRole('heading', { name: 'the thread “Order the seeds”' });

  stub.updateValue('conversation.read-thread', {
    ...read,
    thread: { ...read.thread, subject: 'Thread' },
  });

  await rendered.readAgainAfterErase('conversation.read-thread');

  await expect(
    rendered.findByRole('heading', { name: 'the thread “Thread”' }),
  ).resolves.toBeInTheDocument();
});
