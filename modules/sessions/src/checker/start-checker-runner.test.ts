import { expect, mock, test } from 'bun:test';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { createPlanLoginsHolder } from '@heynixie/models';
import {
  buildMockLoopProfile,
  buildMockModelProfile,
  buildStubModelMeter,
} from '@heynixie/models/test-utils';
import {
  buildStubGuestSandboxes,
  buildStubSandboxes,
  setupTestRecorder,
} from '@heynixie/sandbox/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { StartLoopGuest } from '../loop/types';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import type { ScriptedLoopGuest, ScriptedReply } from '../test-utils/build-scripted-loop-guest';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import type { CheckerRunnerOptions } from './start-checker-runner';
import { startCheckerRunner } from './start-checker-runner';

interface RunnerOverrides {
  readonly profile?: Parameters<typeof buildMockLoopProfile>[0];

  // the guest start the runner uses, around the scripted guest's
  readonly startGuest?: (scripted: ScriptedLoopGuest) => StartLoopGuest;

  readonly planLogins?: CheckerRunnerOptions['planLogins'];
}

async function setupTest() {
  const sandboxes = buildStubSandboxes();
  const log = mock<CheckerRunnerOptions['log']>();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  return {
    sandboxes,
    log,
    startRunner: async (replies: readonly ScriptedReply[], overrides: RunnerOverrides = {}) => {
      const scripted = buildScriptedLoopGuest(replies);

      const profile = buildMockLoopProfile({
        id: 'checker-loop',
        model: 'claude-test-checker',
        baseURL: 'https://models.example.test',
        effort: 'low',
        ...overrides.profile,
      });

      const check = await startCheckerRunner({
        profile: { profile, credential: buildMockCredentialRef() },
        store: credentials.store,
        sandboxes: sandboxes.adapter,
        image: 'nixie-loop-0123456789ab',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: { argv: ['bun', '--no-install', '/app/loop/main.js'], env: {} },
        clock: createFakeClock({ startMs: 1_700_000_000_000 }),
        startGuest: overrides.startGuest?.(scripted) ?? (() => scripted.startGuest()),
        ...(overrides.planLogins === undefined ? {} : { planLogins: overrides.planLogins }),
        log,
      });

      return { check, scripted };
    },
  };
}

test('it starts the checker in a checker sandbox with a model grant, no egress and no tool route', async () => {
  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  await startCheckerRunner({
    profile: { profile: buildMockModelProfile(), credential: buildMockCredentialRef() },
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  expect(sandboxes.created).toMatchObject([
    {
      kind: 'checker',
      image: 'nixie-conversation-0123456789ab',
      owner: 'checker',
      egress: { kind: 'none' },
      grants: [{ env: { ANTHROPIC_API_KEY: 'nixie-broker-placeholder' } }],
      toolRoute: false,
    },
  ]);
});

test('it keeps the checker sandbox when its spec still matches', async () => {
  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const profile = { profile: buildMockModelProfile(), credential: buildMockCredentialRef() };

  await startCheckerRunner({
    profile,
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  await startCheckerRunner({
    profile,
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  expect(sandboxes.created).toHaveLength(1);
  expect(sandboxes.destroyed).toStrictEqual([]);
});

test('it replaces the checker sandbox when the image changed', async () => {
  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const profile = { profile: buildMockModelProfile(), credential: buildMockCredentialRef() };

  await startCheckerRunner({
    profile,
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  await startCheckerRunner({
    profile,
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-ba9876543210',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  expect(sandboxes.created.map((spec) => spec.image)).toStrictEqual([
    'nixie-conversation-0123456789ab',
    'nixie-conversation-ba9876543210',
  ]);

  expect(sandboxes.destroyed).toHaveLength(1);
});

test('it logs a failed destroy of the old checker sandbox and still starts the checker', async () => {
  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const profile = { profile: buildMockModelProfile(), credential: buildMockCredentialRef() };
  const events: string[] = [];

  await startCheckerRunner({
    profile,
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  sandboxes.setDestroyError(new Error('the host is gone'));

  await startCheckerRunner({
    profile,
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    image: 'nixie-conversation-ba9876543210',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: (event) => {
      events.push(event);
    },
  });

  expect(events).toStrictEqual(['sandbox.remove_failed']);

  expect(sandboxes.created.map((spec) => spec.image)).toStrictEqual([
    'nixie-conversation-0123456789ab',
    'nixie-conversation-ba9876543210',
  ]);
});

test('it sends a check to the base URL with the checker sandbox name and the profile ID when the gateway counts', async () => {
  const recorder = await setupTestRecorder();

  const guests = buildStubGuestSandboxes({
    recorder: recorder.recorder,
    countTokens: (text) => Math.ceil(text.length / 4),
  });

  guests.addCheckAnswers({ verdict: 'asserted', reason: 'Stated.' });

  const profile = buildMockModelProfile({
    id: 'checker-profile',
    baseURL: 'https://models.example.test',
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const check = await startCheckerRunner({
    profile: { profile, credential: buildMockCredentialRef() },
    store: credentials.store,
    sandboxes: guests.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    gateway: buildStubModelMeter(),
    log: () => {},
  });

  await check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  const [sandbox] = await guests.adapter.list('checker');

  expect(guests.checks.map((request) => request.profile.baseURL)).toStrictEqual([
    `https://models.example.test/${sandbox?.id ?? ''}/checker-profile`,
  ]);
});

test('it sends a check to the base URL of the profile when no gateway counts', async () => {
  const recorder = await setupTestRecorder();

  const guests = buildStubGuestSandboxes({
    recorder: recorder.recorder,
    countTokens: (text) => Math.ceil(text.length / 4),
  });

  guests.addCheckAnswers({ verdict: 'asserted', reason: 'Stated.' });

  const profile = buildMockModelProfile({
    id: 'checker-profile',
    baseURL: 'https://models.example.test',
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const check = await startCheckerRunner({
    profile: { profile, credential: buildMockCredentialRef() },
    store: credentials.store,
    sandboxes: guests.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  await check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(guests.checks.map((request) => request.profile.baseURL)).toStrictEqual([
    'https://models.example.test',
  ]);
});

test('it starts with a stored key that no one has added yet, and makes the sandbox for the first check', async () => {
  const recorder = await setupTestRecorder();

  const guests = buildStubGuestSandboxes({
    recorder: recorder.recorder,
    countTokens: (text) => Math.ceil(text.length / 4),
  });

  guests.addCheckAnswers({ verdict: 'asserted', reason: 'Stated.' });

  const credentials = await createTestCredentials({});

  const check = await startCheckerRunner({
    profile: {
      profile: buildMockModelProfile(),
      credential: { backend: 'stored', name: 'work-key' },
    },
    store: credentials.store,
    sandboxes: guests.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  const before = await guests.adapter.list('checker');

  await credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  await check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  const after = await guests.adapter.list('checker');

  expect([before.length, after.length]).toStrictEqual([0, 1]);
});

test('it checks on a new checker sandbox once the stored key is replaced', async () => {
  const recorder = await setupTestRecorder();

  const guests = buildStubGuestSandboxes({
    recorder: recorder.recorder,
    countTokens: (text) => Math.ceil(text.length / 4),
  });

  guests.addCheckAnswers(
    { verdict: 'asserted', reason: 'Stated.' },
    { verdict: 'asserted', reason: 'Stated.' },
  );

  const credentials = await createTestCredentials({});

  await credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  const check = await startCheckerRunner({
    profile: {
      profile: buildMockModelProfile(),
      credential: { backend: 'stored', name: 'work-key' },
    },
    store: credentials.store,
    sandboxes: guests.adapter,
    image: 'nixie-conversation-0123456789ab',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '--no-install', '/app/conversation/check.js'], env: {} },
    clock: createFakeClock({ startMs: 1_700_000_000_000 }),
    log: () => {},
  });

  const [first] = await guests.adapter.list('checker');

  await credentials.store.writeStored('work-key', 'not-a-stored-key-2');

  await check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  const after = await guests.adapter.list('checker');

  expect(after.map((sandbox) => sandbox.id === first?.id)).toStrictEqual([false]);
});

test('it sends one request frame on a loop profile with the check and its output schema, and gives the verdict the answer holds', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner([
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
    },
  ]);

  const answer = await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(answer).toStrictEqual({
    verdict: 'asserted',
    reason: 'Stated.',
    model: 'claude-test-checker',
    failure: null,
  });

  expect(runner.scripted.sent).toStrictEqual([
    {
      type: 'request',
      request: 1,
      profile: {
        harness: 'loop',
        api: 'anthropic-messages',
        model: 'claude-test-checker',
        baseURL: 'https://models.example.test',
        effort: 'low',
        cacheLifetime: 'short',
        credential: { kind: 'api_key' },
      },
      input: {
        cacheKey: 'checker',
        system: 'Check it.',
        tools: [],
        messages: [{ role: 'user', content: [{ type: 'text', text: 'I swim on Fridays' }] }],
      },
      output: {
        type: 'object',
        properties: {
          reason: { type: 'string' },
          verdict: { type: 'string', enum: ['asserted', 'not_asserted', 'unsure'] },
        },
        required: ['reason', 'verdict'],
        additionalProperties: false,
      },
    },
  ]);
});

test('it stops the guest of a check once it answers', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner([
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
    },
  ]);

  await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(runner.scripted.countGuests()).toBe(0);
});

test.each([
  {
    title: 'text that is not JSON',
    reply: { kind: 'answer', answer: buildMockLoopAnswer('Asserted, it is stated.') },
    failure: 'unreadable',
  },
  {
    title: 'JSON off the schema',
    reply: { kind: 'answer', answer: buildMockLoopAnswer('{"verdict":"maybe","reason":"Hm."}') },
    failure: 'unreadable',
  },
  {
    title: 'a passing answer cut off at the output limit',
    reply: {
      kind: 'answer',
      answer: {
        ...buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
        stop: 'output_cap',
      },
    },
    failure: 'error',
  },
  {
    title: 'a passing answer that stopped as a refusal',
    reply: {
      kind: 'answer',
      answer: {
        ...buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
        stop: 'refusal',
      },
    },
    failure: 'error',
  },
  {
    title: 'a failed frame',
    reply: {
      kind: 'answer',
      answer: { type: 'failed', error: 'server_error', detail: 'the API answered 500' },
    },
    failure: 'error',
  },
  {
    title: 'a guest that dies before it answers',
    reply: { kind: 'close' },
    failure: 'error',
  },
] satisfies readonly {
  title: string;
  reply: ScriptedReply;
  failure: string;
}[])('it gives unsure for $title', async (row) => {
  const ctx = await setupTest();
  const runner = await ctx.startRunner([row.reply]);
  const answer = await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(answer).toMatchObject({ verdict: 'unsure', failure: row.failure });
});

test('it starts a guest for each of 2 checks at once, and stops both', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner([
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
      when: 'on_release',
    },
    {
      kind: 'answer',
      answer: buildMockLoopAnswer('{"verdict":"not_asserted","reason":"Unsaid."}'),
      when: 'on_release',
    },
  ]);

  const first = runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });
  const second = runner.check({ prompt: 'Check it.', input: 'I row on Sundays' });

  await waitForCondition(() => runner.scripted.sent.length === 2);

  const live = runner.scripted.countGuests();

  runner.scripted.releaseAnswer();
  runner.scripted.releaseAnswer();

  const answers = await Promise.all([first, second]);

  expect({
    live,
    after: runner.scripted.countGuests(),
    requests: runner.scripted.sent.map((frame) => frame.request),
    verdicts: answers.map((answer) => answer.verdict),
  }).toStrictEqual({
    live: 2,
    after: 0,
    requests: [1, 2],
    verdicts: ['asserted', 'not_asserted'],
  });
});

test('it removes the sandbox of a guest whose stop fails, and makes a new one for the next check', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner(
    [
      { kind: 'close' },
      {
        kind: 'answer',
        answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
      },
    ],
    {
      // the first guest's stop fails, and every later guest stops
      startGuest: (scripted) => async () => {
        const guest = await scripted.startGuest();

        return scripted.sent.length > 0
          ? guest
          : { ...guest, stop: () => Promise.reject(new Error('the sandbox host is gone')) };
      },
    },
  );

  const [first] = await ctx.sandboxes.adapter.list('checker');
  const killed = await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  await waitForCondition(() => ctx.sandboxes.destroyed.length === 1);

  await runner.check({ prompt: 'Check it.', input: 'I row on Sundays' });

  expect({
    killed: killed.verdict,
    destroyed: ctx.sandboxes.destroyed,
    created: ctx.sandboxes.created.length,
  }).toStrictEqual({ killed: 'unsure', destroyed: [first?.id ?? 'no first sandbox'], created: 2 });
});

test('it logs the dollars of the usage the answer reports, at the profile prices', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner(
    [
      {
        kind: 'answer',
        answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
      },
    ],
    {
      profile: {
        prices: { input: 3, cacheWrite: 3.75, cacheWrite1h: 6, cachedInput: 0.3, output: 15 },
      },
    },
  );

  await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  // 300 input tokens at $3 and 20 output tokens at $15, each per million tokens
  expect(ctx.log).toHaveBeenCalledWith('checker.timed', {
    request: 1,
    outcome: 'answer',
    spawnMs: expect.toBeNumber(),
    replyMs: expect.toBeNumber(),
    totalMs: expect.toBeNumber(),
    costUSD: (300 * 3 + 20 * 15) / 1_000_000,
  });
});

test('it counts nothing for an answer that reports no usage', async () => {
  const ctx = await setupTest();

  const { usage: _, ...unreported } = buildMockLoopAnswer('{"verdict":"asserted","reason":"x"}');

  const runner = await ctx.startRunner([{ kind: 'answer', answer: unreported }], {
    profile: {
      prices: { input: 3, cacheWrite: 3.75, cacheWrite1h: 6, cachedInput: 0.3, output: 15 },
    },
  });

  await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(ctx.log).toHaveBeenCalledWith(
    'checker.timed',
    expect.objectContaining({ outcome: 'answer', costUSD: 0 }),
  );
});

test("it sends a check on a ChatGPT plan with the account and plan of the gateway's login", async () => {
  const ctx = await setupTest();

  const planLogins = createPlanLoginsHolder();

  planLogins.write({
    state: 'read',
    routes: { 'checker-loop': { status: 'active', accountID: 'acct-test-1', planType: 'plus' } },
  });

  const runner = await ctx.startRunner(
    [
      {
        kind: 'answer',
        answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}'),
      },
    ],
    {
      profile: {
        api: 'openai-responses',
        baseURL: 'https://chatgpt.com/backend-api/codex',
        planLogin: true,
      },
      planLogins,
    },
  );

  await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(
    runner.scripted.sent.map((frame) => frame.type === 'request' && frame.profile.credential),
  ).toStrictEqual([{ kind: 'chatgpt_plan', accountID: 'acct-test-1', planType: 'plus' }]);
});

test('it gives unsure for a check on a ChatGPT plan with no plan logins, and sends nothing', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner([], {
    profile: {
      api: 'openai-responses',
      baseURL: 'https://chatgpt.com/backend-api/codex',
      planLogin: true,
    },
  });

  const answer = await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect({ answer, sent: runner.scripted.sent }).toStrictEqual({
    answer: {
      verdict: 'unsure',
      reason: 'the checker failed',
      model: 'claude-test-checker',
      failure: 'error',
    },
    sent: [],
  });
});

test('it logs the problem of a ChatGPT plan login the check cannot use', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner([], {
    profile: {
      api: 'openai-responses',
      baseURL: 'https://chatgpt.com/backend-api/codex',
      planLogin: true,
    },
  });

  await runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' });

  expect(ctx.log).toHaveBeenCalledWith(
    'checker.plan_login_failed',
    { request: 1, profile: 'checker-loop', problem: 'the server has no spendStop section' },
    'warn',
  );
});

test('it logs the timing of each of 2 checks at once with its request number', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner([
    { kind: 'answer', answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}') },
    { kind: 'answer', answer: buildMockLoopAnswer('{"verdict":"asserted","reason":"Stated."}') },
  ]);

  await Promise.all([
    runner.check({ prompt: 'Check it.', input: 'I swim on Fridays' }),
    runner.check({ prompt: 'Check it.', input: 'I row on Sundays' }),
  ]);

  expect(
    ctx.log.mock.calls.filter(([event]) => event === 'checker.timed').map(([, fields]) => fields),
  ).toIncludeSameMembers([
    expect.objectContaining({ request: 1 }),
    expect.objectContaining({ request: 2 }),
  ]);
});
