import { expect, mock, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { modelsConfigSchema } from '@heynixie/models';
import type { GuestCommand } from '@heynixie/sandbox';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { startTestSessionHost } from '../test-utils/start-test-session-host';
import { startCheckerTask } from './start-checker-task';

async function setupTest() {
  return { host: await startTestSessionHost() };
}

test('it runs each check in the check guest on the checker role profile', async () => {
  const ctx = await setupTest();

  const checker = await startCheckerTask({
    models: modelsConfigSchema.parse({
      profiles: {
        'chat-direct': {
          harness: 'agent-sdk',
          base_url: 'https://models.example.test',
          credential: 'deployment:anthropic',
          auth_header: 'x-api-key',
          model: 'claude-test-1',
          effort: 'low',
          prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
        },
        checker: {
          harness: 'agent-sdk',
          base_url: 'https://checker.example.test',
          credential: 'deployment:anthropic',
          auth_header: 'x-api-key',
          model: 'claude-test-checker',
          effort: 'low',
        },
      },
      roles: { conversation: 'chat-direct', checker: 'checker' },
    }),
    credentials: await createTestCredentials({
      model_credentials: { anthropic: 'not-a-real-key' },
    }),
    sandboxes: ctx.host.sandboxes,
    images: { conversation: 'nixie-conversation-0123456789ab' },
    timeoutMs: 60_000,
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  ctx.host.guest.addCheckAnswers({ verdict: 'asserted', reason: 'Stated.' });

  const answer = await checker.check({
    prompt: 'You check one candidate memory.',
    input: '<owner_message>\nI take my coffee black\n</owner_message>',
  });

  expect(answer).toStrictEqual({
    verdict: 'asserted',
    reason: 'Stated.',
    model: 'claude-test-checker',
    failure: null,
  });

  expect(ctx.host.guest.checks).toStrictEqual([
    {
      profile: {
        harness: 'agent-sdk',
        model: 'claude-test-checker',
        baseURL: expect.toStartWith('https://checker.example.test'),
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      systemPrompt: 'You check one candidate memory.',
      input: '<owner_message>\nI take my coffee black\n</owner_message>',
    },
  ]);
});

test('it logs where each check spent its time', async () => {
  const ctx = await setupTest();

  const log = mock<Parameters<typeof startCheckerTask>[0]['log']>();

  const checker = await startCheckerTask({
    models: modelsConfigSchema.parse({
      profiles: {
        'chat-direct': {
          harness: 'agent-sdk',
          base_url: 'https://models.example.test',
          credential: 'deployment:anthropic',
          auth_header: 'x-api-key',
          model: 'claude-test-1',
          effort: 'low',
          prices: { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 },
        },
        checker: {
          harness: 'agent-sdk',
          base_url: 'https://checker.example.test',
          credential: 'deployment:anthropic',
          auth_header: 'x-api-key',
          model: 'claude-test-checker',
          effort: 'low',
        },
      },
      roles: { conversation: 'chat-direct', checker: 'checker' },
    }),
    credentials: await createTestCredentials({
      model_credentials: { anthropic: 'not-a-real-key' },
    }),
    sandboxes: ctx.host.sandboxes,
    images: { conversation: 'nixie-conversation-0123456789ab' },
    timeoutMs: 60_000,
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log,
  });

  ctx.host.guest.addCheckAnswers({ verdict: 'asserted', reason: 'Stated.' });

  await checker.check({
    prompt: 'You check one candidate memory.',
    input: '<owner_message>\nI take my coffee black\n</owner_message>',
  });

  expect(log).toHaveBeenCalledExactlyOnceWith('checker.timed', {
    outcome: 'answer',
    spawnMs: expect.toBeNumber(),
    replyMs: expect.toBeNumber(),
    cliMs: expect.toBeNumber(),
    apiMs: expect.toBeNumber(),
    totalMs: expect.toBeNumber(),
  });
});

test('it runs each check on a loop checker profile in a guest of the loop image, started with the check entry', async () => {
  const ctx = await setupTest();

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}') },
  ]);

  const commands: GuestCommand[] = [];

  const checker = await startCheckerTask({
    models: modelsConfigSchema.parse({
      profiles: {
        'chat-direct': {
          harness: 'agent-sdk',
          base_url: 'https://models.example.test',
          credential: 'deployment:anthropic',
          auth_header: 'x-api-key',
          model: 'claude-test-1',
          effort: 'low',
        },
        'checker-loop': {
          harness: 'loop',
          api: 'anthropic-messages',
          base_url: 'https://checker.example.test',
          credential: 'deployment:anthropic',
          model: 'claude-test-checker',
          effort: 'low',
          context_window: 200_000,
        },
      },
      roles: { conversation: 'chat-direct', checker: 'checker-loop' },
    }),
    credentials: await createTestCredentials({
      model_credentials: { anthropic: 'not-a-real-key' },
    }),
    sandboxes: ctx.host.sandboxes,
    images: {
      conversation: 'nixie-conversation-0123456789ab',
      loop: 'nixie-loop-0123456789ab',
    },
    timeoutMs: 60_000,
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    startGuest: (_sandbox, command) => {
      commands.push(command);

      return scripted.startGuest();
    },
    log: () => {},
  });

  const answer = await checker.check({
    prompt: 'You check one candidate memory.',
    input: '<owner_message>\nI take my coffee black\n</owner_message>',
  });

  const sandboxes = await ctx.host.sandboxes.list('checker');

  expect({
    answer,
    images: sandboxes.map((sandbox) => sandbox.spec.image),
    entries: commands.map((command) => command.argv.at(-1)),
  }).toStrictEqual({
    answer: {
      verdict: 'asserted',
      reason: 'Stated.',
      model: 'claude-test-checker',
      failure: null,
    },
    images: ['nixie-loop-0123456789ab'],
    entries: [expect.stringMatching(/guests\/loop\/src\/main\.ts$|\/app\/loop\/main\.js$/u)],
  });
});
