import { expect, test } from 'bun:test';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { createPlanLoginsHolder, withSandboxCounts } from '@heynixie/models';
import { buildMockLoopProfile, buildStubModelMeter } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { startLoopGuest } from '@heynixie/sessions/runner';
import { buildScriptedLoopGuest } from '@heynixie/sessions/test-utils';
import { waitForCondition } from '@heynixie/testing';
import type { ModelAnswer } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { runActivityModel } from './run-activity-model';

async function setupTest() {
  const credentials = await createTestCredentials();

  const sandboxes = buildStubSandboxes();
  const gateway = buildStubModelMeter();
  const planLogins = createPlanLoginsHolder();
  const scripted = buildScriptedLoopGuest([]);

  const abort = new AbortController();

  const profile = buildMockLoopProfile({
    id: 'brief',
    model: 'petal',
    baseURL: 'https://models.example.test',
    cacheTTL: '1h',
  });

  const answer: ModelAnswer = {
    type: 'answer',
    stop: 'end',
    message: {
      role: 'assistant',
      source: { provider: 'garden', api: 'anthropic-messages', model: 'petal' },
      content: [
        { type: 'reasoning', text: 'A private thought' },
        { type: 'text', text: 'Checking the seed packets' },
      ],
    },
  };

  return {
    answer,
    abort,
    sandboxes,
    gateway,
    scripted,
    options: {
      credentials,
      sandboxes: withSandboxCounts(sandboxes.adapter, { gateway, log: () => {} }),
      images: { loop: 'loop-image' },
      startGuest: scripted.startGuest,
      spend: { planLogins, checkTurns: () => Promise.resolve('open' as const) },
      log: () => {},
    },
    input: {
      profile: { profile, credential: null },
      system: 'Write a phrase.',
      prompt: 'Reading seed packets.',
      signal: abort.signal,
    },
  };
}

test('it skips the model when the deployment reaches its turn limit during a turn', async () => {
  const ctx = await setupTest();

  ctx.scripted.addReplies([{ kind: 'answer', answer: ctx.answer }]);

  const spend = { ...ctx.options.spend, checkTurns: () => Promise.resolve('stopped' as const) };

  const text = await runActivityModel({ ...ctx.options, spend }, ctx.input);

  expect(text).toBeNull();
  expect(ctx.sandboxes.created).toStrictEqual([]);
});

test('it sends one tool-free request on a separate gateway count and returns only the text', async () => {
  const ctx = await setupTest();

  ctx.scripted.addReplies([{ kind: 'answer', answer: ctx.answer }]);

  const text = await runActivityModel(ctx.options, ctx.input);

  const [id] = ctx.sandboxes.destroyed;

  invariant(id !== undefined, 'the guest should leave no sandbox behind');

  expect({
    text,
    requests: ctx.scripted.sent,
    created: ctx.sandboxes.created,
    registered: ctx.gateway.putSandbox.mock.calls,
    removed: ctx.gateway.removeSandbox.mock.calls,
    guests: ctx.scripted.countGuests(),
  }).toStrictEqual({
    text: 'Checking the seed packets',
    requests: [
      {
        type: 'request',
        request: 0,
        profile: {
          api: 'anthropic-messages',
          baseURL: `https://models.example.test/${id}/brief`,
          model: 'petal',
          credential: { kind: 'api_key' },
          cacheLifetime: 'short',
          effort: 'medium',
          maxTokens: 256,
        },
        input: {
          cacheKey: expect.any(String),
          system: 'Write a phrase.',
          tools: [],
          messages: [{ role: 'user', content: [{ type: 'text', text: 'Reading seed packets.' }] }],
        },
      },
    ],
    created: [
      expect.objectContaining({
        kind: 'activity',
        egress: { kind: 'none' },
        toolRoute: false,
        grants: [expect.objectContaining({ route: 'brief', host: 'models.example.test' })],
      }),
    ],
    registered: [[id, null]],
    removed: [[id]],
    guests: 0,
  });
});

test.each(['calls', 'refusal', 'output_cap'] as const)(
  'it drops text from an answer that stopped with %s',
  async (stop) => {
    const ctx = await setupTest();

    ctx.scripted.addReplies([{ kind: 'answer', answer: { ...ctx.answer, stop } }]);

    const text = await runActivityModel(ctx.options, ctx.input);

    expect(text).toBeNull();
  },
);

test('it sends a request through the loop transport without a gateway', async () => {
  const ctx = await setupTest();

  ctx.sandboxes.setGuestScript(() => ({ reply: 'Sorting the seed packets' }));

  const text = await runActivityModel(
    {
      ...ctx.options,
      sandboxes: ctx.sandboxes.adapter,
      startGuest: startLoopGuest,
      spend: null,
    },
    ctx.input,
  );

  expect(text).toBe('Sorting the seed packets');
});

test('it drops a late answer and removes the sandbox when the viewer leaves', async () => {
  const ctx = await setupTest();

  ctx.scripted.addReplies([{ kind: 'answer', answer: ctx.answer, when: 'on_abort' }]);

  const pending = runActivityModel(ctx.options, ctx.input);

  await waitForCondition(() => ctx.scripted.sent.length === 1);

  ctx.abort.abort();

  const text = await pending;

  expect({
    text,
    frames: ctx.scripted.sent.map((frame) => frame.type),
    guests: ctx.scripted.countGuests(),
    removed: ctx.sandboxes.destroyed.length,
  }).toStrictEqual({ text: null, frames: ['request', 'abort'], guests: 0, removed: 1 });
});

test('it sends nothing when the gateway cannot register the sandbox', async () => {
  const ctx = await setupTest();

  ctx.gateway.putSandbox.mockResolvedValue({ kind: 'unreachable', reason: 'offline' });

  const text = await runActivityModel(ctx.options, ctx.input);

  expect({
    text,
    frames: ctx.scripted.sent,
    removed: ctx.sandboxes.destroyed.length,
  }).toStrictEqual({
    text: null,
    frames: [],
    removed: 1,
  });
});

test('it retires a sandbox that finishes registering after cancellation', async () => {
  const ctx = await setupTest();

  const registered = Promise.withResolvers<{ kind: 'ok' }>();

  ctx.gateway.putSandbox.mockReturnValue(registered.promise);

  const pending = runActivityModel(ctx.options, ctx.input);

  await waitForCondition(() => ctx.gateway.putSandbox.mock.calls.length === 1);

  ctx.abort.abort();

  const text = await pending;

  registered.resolve({ kind: 'ok' });

  await waitForCondition(() => ctx.sandboxes.destroyed.length === 1);

  expect({ text, frames: ctx.scripted.sent }).toStrictEqual({ text: null, frames: [] });
});
