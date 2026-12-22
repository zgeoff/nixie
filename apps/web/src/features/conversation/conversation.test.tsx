import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Suspense, lazy } from 'react';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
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
