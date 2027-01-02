import { expect, onTestFinished, test } from 'bun:test';
import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { StartFreshControl } from './start-fresh-control.tsx';
import { buildMockMessage } from './test-utils/build-mock-message.ts';

test.each([
  { name: 'the conversation has no messages', messages: [], hasTurn: false },
  {
    name: 'nothing came since the last fresh start',
    messages: [
      buildMockMessage(),
      {
        messageID: 'msg-2',
        atMs: 1_800_000_000_000,
        author: { kind: 'sender', sender: 'conversation' },
        state: 'fresh-start',
      } as const,
    ],
    hasTurn: false,
  },
  { name: 'a turn is open', messages: [buildMockMessage()], hasTurn: true },
])('it is off while $name', (row) => {
  const rendered = render(
    <StartFreshControl
      isShown
      threadID="conversation"
      hasTurn={row.hasTurn}
      messages={row.messages}
      onStarted={() => Promise.resolve()}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Start fresh' })).toBeDisabled();
});

test('it starts fresh once, and stays off while the page still lacks the line after its read', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'conversation.start-fresh': { kind: 'started' } });
  const reading = Promise.withResolvers<void>();

  const rendered = render(
    <StartFreshControl
      isShown
      threadID="conversation"
      hasTurn={false}
      messages={[buildMockMessage()]}
      onStarted={() => {
        reading.resolve();

        return Promise.resolve();
      }}
    />,
    { nixie: stub.nixie },
  );

  const button = rendered.getByRole('button', { name: 'Start fresh' });

  await user.click(button);

  await reading.promise;

  await user.click(button);

  expect(button).toBeDisabled();

  expect(stub.calls).toStrictEqual([
    {
      operation: 'conversation.start-fresh',
      clientActionID: expect.any(String),
      input: { threadID: 'conversation' },
    },
  ]);
});

test('it says so when the fresh start does not go through, and can be pressed again', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <StartFreshControl
      isShown
      threadID="conversation"
      hasTurn={false}
      messages={[buildMockMessage()]}
      onStarted={() => Promise.resolve()}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  await user.click(rendered.getByRole('button', { name: 'Start fresh' }));

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(/^The fresh start did not go through\. \S/u);
  expect(rendered.getByRole('button', { name: 'Start fresh' })).toBeEnabled();
});

test('it says so at once when you press it offline', async () => {
  const user = userEvent.setup();

  onlineManager.setOnline(false);

  onTestFinished(() => {
    onlineManager.setOnline(true);
  });

  const rendered = render(
    <StartFreshControl
      isShown
      threadID="conversation"
      hasTurn={false}
      messages={[buildMockMessage()]}
      onStarted={() => Promise.resolve()}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  await user.click(rendered.getByRole('button', { name: 'Start fresh' }));

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent(/^The fresh start did not go through\./u);
});
