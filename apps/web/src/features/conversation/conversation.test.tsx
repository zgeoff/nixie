import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { Conversation } from './conversation.tsx';
import { OutboxProvider } from './outbox-provider.tsx';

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
