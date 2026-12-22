import { expect, onTestFinished, setSystemTime, test } from 'bun:test';
import { buildConversationDriver } from './build-conversation-driver';
import { startTestConversation } from './start-test-conversation';
import { startTestServer } from './start-test-server';

async function setupTest() {
  const server = await startTestServer(undefined, { fakeGuest: true });

  return { server };
}

test('it sends your message and returns the turn the guest received', async () => {
  const ctx = await setupTest();
  const started = await startTestConversation(ctx.server, { context: ctx.server.context });

  const conversation = buildConversationDriver({
    context: ctx.server.context,
    guest: ctx.server.guest,
    getRunStep: () => started.runner.runStep,
  });

  const turn = await conversation.send('How many sugars?');

  expect(turn).toMatchObject({
    type: 'turn',
    systemPrompt: expect.toInclude('You are nixie.'),
    profile: { model: 'claude-test-1' },
    input: [{ text: expect.toEndWith('How many sugars?\n</owner-message>') }],
  });
});

test('it fails a send whose step errored after it sent a turn, with the step error as its cause', async () => {
  const ctx = await setupTest();
  const started = await startTestConversation(ctx.server, { context: ctx.server.context });

  const conversation = buildConversationDriver({
    context: ctx.server.context,
    guest: ctx.server.guest,
    getRunStep: () => started.runner.runStep,
  });

  ctx.server.guest.addReplies({ failure: 'the guest dropped its socket' });

  const failure = conversation.send('What does the tide gauge read?');

  const settled = await Promise.allSettled([failure]);

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(Error) }]);
  expect(ctx.server.guest.turns).toHaveLength(1);

  const settledAgain = await Promise.allSettled([failure]);

  expect(settledAgain).toMatchObject([
    {
      status: 'rejected',
      reason: {
        cause: expect.any(Error),
      },
    },
  ]);
});

test('it retries a failed step once its backoff passed, and returns the turn the retry sent', async () => {
  const ctx = await setupTest();
  const started = await startTestConversation(ctx.server, { context: ctx.server.context });

  const conversation = buildConversationDriver({
    context: ctx.server.context,
    guest: ctx.server.guest,
    getRunStep: () => started.runner.runStep,
  });

  ctx.server.guest.addReplies({ failure: 'the guest dropped its socket' }, { text: 'Two.' });

  await conversation.sendForStep('How many sugars?');

  setSystemTime(new Date(Date.now() + 60_000));

  onTestFinished(() => {
    setSystemTime();
  });

  const retry = await conversation.retryForStep();

  expect(retry).toStrictEqual({
    turns: [
      {
        type: 'turn',
        profile: expect.any(Object),
        tools: expect.any(Object),
        systemPrompt: expect.toInclude('You are nixie.'),
        input: [
          {
            text: expect.toEndWith('How many sugars?\n</owner-message>'),
          },
        ],
      },
    ],
    error: null,
  });
});
