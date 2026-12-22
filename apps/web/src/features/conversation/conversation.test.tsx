import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { Conversation } from './conversation.tsx';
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
