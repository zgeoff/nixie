import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Suspense, lazy } from 'react';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../../system/test-utils/build-stub-page.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { ConversationProvider } from './conversation-provider.tsx';
import { Conversation } from './conversation.tsx';
import { OpenTurnContext } from './open-turn-context.ts';
import { OutboxProvider } from './outbox-provider.tsx';
import { buildMockMessage } from './test-utils/build-mock-message.ts';
import { buildMockTranscriptRecord } from './test-utils/build-mock-transcript-record.ts';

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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    { nixie: stub.nixie },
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    { nixie: stub.nixie },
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    { nixie: stub.nixie },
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    { nixie: stub.nixie },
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
    },
  );

  const box = await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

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

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9 });

  // the page reads the messages again once it has taken the opening
  await waitFor(() => {
    expect(countReads()).toBeGreaterThan(before);
  });

  answer.resolve();

  await waitFor(() => {
    expect(rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
  });
});

test('it shows Stop after a reconnect only while the stream tells of a turn', async () => {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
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

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });
  streams.opened[0]?.push(started);

  await rendered.findByRole('button', { name: 'Stop' });

  streams.opened[0]?.fail(new Error('nixie was killed'));

  // The page reads the activity on a timer of its own, so the wait before the next try may not be
  // the first timer due.
  await waitFor(() => {
    timer.advance(1000);

    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9 });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  streams.opened[1]?.push(started);

  await expect(rendered.findByRole('button', { name: 'Stop' })).resolves.toBeInTheDocument();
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
    },
  );

  const box = await rendered.findByLabelText('Message');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  await user.type(box, 'Order the bulbs');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByRole('button', { name: 'Stop' });
  await rendered.findByRole('progressbar', { name: 'nixie is working' });

  streams.opened[0]?.fail(new Error('the network went away'));

  await waitFor(() => {
    timer.advance(1000);

    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9 });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  expect(rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
});

test('it shows Stop on a page that opens after the stream told of the turn', async () => {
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
      <ConversationProvider onSignedOut={() => {}}>
        <Suspense
          fallback={
            <OpenTurnContext.Consumer>{(turnID) => turnID ?? 'none'}</OpenTurnContext.Consumer>
          }
        >
          <Page />
        </Suspense>
      </ConversationProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
    },
  );

  await rendered.findByText('none');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByText('turn-1');

  page.resolve({ default: Conversation });

  await expect(rendered.findByRole('button', { name: 'Stop' })).resolves.toBeInTheDocument();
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  const buttons = ['Start fresh', 'Forget', 'Retry', 'Stop'];

  const readOff = () =>
    buttons.filter(
      (name) => rendered.queryByRole('button', { name })?.hasAttribute('disabled') === true,
    );

  await rendered.findByText('The key is under the blue pot.');
  await rendered.findByRole('button', { name: 'Retry' });

  streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
  });

  await rendered.findByRole('button', { name: 'Stop' });

  act(page.hide);

  const offAtOnce = readOff();
  const failing = stub.hold('conversation.read');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 9 });

  await waitFor(() => {
    expect(rendered.queryByRole('button', { name: 'Stop' })).toBeNull();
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
    offAtOnce: ['Start fresh', 'Forget', 'Retry', 'Stop'],
    offAfterFailure: ['Start fresh', 'Forget', 'Retry'],
  });

  expect(rendered.queryByText('The key is under the blue pot.')).toBeNull();
});

test('it sends the messages written while it catches up once each, in order, after it has caught up', async () => {
  const user = userEvent.setup();
  const page = buildStubPage(false);
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const readPosts = () =>
    stub.calls
      .filter((call) => call.operation === 'conversation.post')
      .map((call) => pickField(call.input, 'text'));

  const box = await rendered.findByLabelText('Message');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  await user.type(box, 'Order the bulbs{Enter}');
  await user.type(box, 'And the compost{Enter}');

  const waiting = rendered.getAllByText('Sending…').length;
  const before = readPosts();

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  await waitFor(() => {
    expect(rendered.getAllByText('Sent')).toHaveLength(2);
  });

  expect({ waiting, before, posts: readPosts() }).toStrictEqual({
    waiting: 2,
    before: [],
    posts: ['Order the bulbs', 'And the compost'],
  });
});

test('it stops trying to catch up once the page hides again', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ text: 'The beans are in the shed.' })],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
        startTimer: timer.startTimer,
      },
    },
  );

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'conversation.read').length;

  await rendered.findByText('The beans are in the shed.');

  timer.advance(1000);

  const pendingBefore = timer.countPending();
  const failing = stub.hold('conversation.read');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });
  failing.reject(new TypeError('Failed to fetch'));

  await rendered.findByText('The conversation did not load.', { exact: false });

  // the wait before the next try has begun
  await waitFor(() => {
    expect(timer.countPending()).toBeGreaterThan(pendingBefore);
  });

  act(page.hide);

  const before = countReads();

  timer.advance(120_000);

  await waitFor(() => {
    expect(streams.countOpen()).toBe(0);
  });

  expect(countReads()).toBe(before);
});

test('it posts no message written while it catches up before the one ahead has its answer, when the tab hides and comes back meanwhile', async () => {
  const user = userEvent.setup();
  const page = buildStubPage(false);
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ messageID: 'msg-0', text: 'Is the hose on?' })],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const answer = stub.hold('conversation.post');

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const readPosts = () =>
    stub.calls
      .filter((call) => call.operation === 'conversation.post')
      .map((call) => pickField(call.input, 'text'));

  const box = await rendered.findByLabelText('Message');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  await user.type(box, 'Order the bulbs{Enter}');
  await user.type(box, 'And the compost{Enter}');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  await waitFor(() => {
    expect(readPosts()).toStrictEqual(['Order the bulbs']);
  });

  act(page.hide);

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(2);
  });

  streams.opened[1]?.push({ kind: 'opened', headSeq: 1 });

  // the button turns on once the page has caught up again
  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Start fresh' })).toBeEnabled();
  });

  const beforeAnswer = readPosts();

  answer.resolve();

  await waitFor(() => {
    expect(rendered.getAllByText('Sent')).toHaveLength(2);
  });

  expect({ beforeAnswer, posts: readPosts() }).toStrictEqual({
    beforeAnswer: ['Order the bulbs'],
    posts: ['Order the bulbs', 'And the compost'],
  });
});

test('it posts a message written after it caught up only once the last one that waited has its answer', async () => {
  const user = userEvent.setup();
  const page = buildStubPage(false);
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.post': { messageID: 'msg-1' },
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const answer = stub.hold('conversation.post');

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const readPosts = () =>
    stub.calls
      .filter((call) => call.operation === 'conversation.post')
      .map((call) => pickField(call.input, 'text'));

  const box = await rendered.findByLabelText('Message');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  await user.type(box, 'Order the bulbs{Enter}');

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  await waitFor(() => {
    expect(readPosts()).toStrictEqual(['Order the bulbs']);
  });

  await user.type(box, 'And the compost{Enter}');

  const beforeAnswer = readPosts();

  answer.resolve();

  await waitFor(() => {
    expect(rendered.getAllByText('Sent')).toHaveLength(2);
  });

  expect({ beforeAnswer, posts: readPosts() }).toStrictEqual({
    beforeAnswer: ['Order the bulbs'],
    posts: ['Order the bulbs', 'And the compost'],
  });
});

test.each([
  { name: 'the stream opened', event: { kind: 'opened', headSeq: 1 } as const },
  {
    name: 'a message arrived',
    event: {
      kind: 'event',
      event: buildMockWireEvent({ eventKind: 'threads.said', clear: { threadID: 'conversation' } }),
    } as const,
  },
])('it reads no more once the page hides during the read it began because $name', async (row) => {
  const page = buildStubPage();
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ messageID: 'msg-0', text: 'Is the hose on?' })],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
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

  streams.opened[0]?.push(row.event);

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

test('it reads no more forgotten messages once the page hides during that read', async () => {
  const page = buildStubPage();
  const streams = buildLiveStreams();
  const message = buildMockMessage({ messageID: 'msg-1', text: 'The key is under the pot.' });

  const stub = buildStubNixie({
    'conversation.read': [message],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const rendered = render(
    <LiveProvider onRefused={() => {}}>
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
        page: page.view,
      },
    },
  );

  const countReads = () =>
    stub.calls.filter((call) => call.operation === 'conversation.read').length;

  await rendered.findByText('The key is under the pot.');

  const before = countReads();
  const first = stub.hold('conversation.read');

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(countReads()).toBe(before + 1);
  });

  act(page.hide);

  stub.hold('conversation.read');

  // a full page, after which a page on screen reads the next one
  stub.updateValue(
    'conversation.read',
    Array.from({ length: 100 }, (_, index) => ({
      messageID: `msg-${index + 1}`,
      atMs: message.atMs,
      author: message.author,
      state: 'forgotten' as const,
    })),
  );

  first.resolve();

  await waitFor(() => {
    expect(rendered.queryByText('The key is under the pot.')).toBeNull();
  });

  expect(countReads()).toBe(before + 1);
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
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

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  await waitFor(() => {
    expect(countReads()).toBe(before + 1);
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

  expect(countReads()).toBe(before + 1);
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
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

  const pendingBefore = timer.countPending();

  streams.opened[1]?.push({ kind: 'opened', headSeq: 1 });
  failing.reject(new TypeError('Failed to fetch'));

  // the wait before the next try has begun
  await waitFor(() => {
    expect(timer.countPending()).toBeGreaterThan(pendingBefore);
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
      <OutboxProvider onSignedOut={() => {}}>
        <Conversation />
      </OutboxProvider>
    </LiveProvider>,
    {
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

  // keeps the page catching up until the erasure has arrived
  const transcript = stub.hold('agent.transcript');

  page.show();

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  const countForgottenReads = () =>
    stub.calls.filter((call) => pickField(call.input, 'forgotten') === true).length;

  streams.opened[0]?.push({ kind: 'opened', headSeq: 1 });

  await waitFor(() => {
    expect(countForgottenReads()).toBe(1);
  });

  const failing = stub.hold('conversation.read');

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(countForgottenReads()).toBe(2);
  });

  failing.reject(new TypeError('Failed to fetch'));
  transcript.resolve();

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
