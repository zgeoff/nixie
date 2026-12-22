import { expect, test } from 'bun:test';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildTestShed } from './test-utils/build-test-shed.ts';
import type { ShedOutside } from './test-utils/build-test-shed.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';

async function setupTest() {
  const outside: ShedOutside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {},
    inspected: () => {},
  };

  // What runs as the policy rules on a new action, before its prepare begins.
  const ruling = { onNew: () => {} };

  const testHost = await startTestHost({
    features: [buildTestShed(outside)],
    policy: (_wired, input) => {
      if (input.check.kind === 'new') {
        ruling.onNew();
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
    },
  });

  return {
    ...testHost,
    outside,
    ruling,
    you: testHost.capability(),
    job: testHost.capability(['shed.dig'], { cause: [{ type: 'shed.job', id: 'job-1' }] }),
    buildTestShed: () => buildTestShed(outside),
  };
}

test('it acts once under one key, and returns the first result to a repeat', async () => {
  const ctx = await setupTest();
  const first = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });
  const repeat = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ repeat, digs: ctx.outside.digs }).toStrictEqual({ repeat: first, digs: 1 });
});

test('it gives a repeated read its first answer after the data it read changed', async () => {
  const ctx = await setupTest();

  ctx.outside.tools = 3;

  const first = await ctx.you.act('shed.count', {}, { once: 'thread-1/call-1' });

  ctx.outside.tools = 5;

  const repeat = await ctx.you.act('shed.count', {}, { once: 'thread-1/call-1' });

  expect({ first, repeat }).toStrictEqual({
    first: { kind: 'done', actionID: expect.any(String), value: 3, sources: [] },
    repeat: first,
  });
});

test('it answers diverged, naming the operation and the key, when a repeat under a key brings other input', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  const result = await ctx.you.act('shed.dig', { bed: 'south' }, { once: 'thread-1/call-1' });

  expect({ result, digs: ctx.outside.digs }).toStrictEqual({
    result: { kind: 'diverged', operation: 'shed.dig', once: 'thread-1/call-1' },
    digs: 1,
  });
});

test('it never repeats a prepare that a restart cut off, and answers with the sentence that says it may have run', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();

  ctx.outside.dig = (signal) => {
    started.resolve(undefined);

    return waitForAbort(signal);
  };

  const cut = ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  await started.promise;

  const restarted = await ctx.restart([ctx.buildTestShed()]);

  const repeat = await restarted
    .capability()
    .act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  await cut;

  expect({ repeat, digs: ctx.outside.digs }).toStrictEqual({
    repeat: {
      kind: 'failed',
      actionID: expect.any(String),
      reason:
        'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
    },
    digs: 1,
  });
});

test('it never repeats a prepare that a crash cut off, and answers with the sentence that says it may have run', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();

  ctx.outside.dig = (signal) => {
    started.resolve(undefined);

    return waitForAbort(signal);
  };

  void ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  await started.promise;

  const restarted = await ctx.crash([ctx.buildTestShed()]);

  const repeat = await restarted
    .capability()
    .act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ repeat, digs: ctx.outside.digs }).toStrictEqual({
    repeat: {
      kind: 'failed',
      actionID: expect.any(String),
      reason:
        'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
    },
    digs: 1,
  });
});

test('it acts for the first time under a key when nixie crashed before the prepare began', async () => {
  const ctx = await setupTest();

  const next = Promise.withResolvers<Awaited<ReturnType<typeof ctx.crash>>>();

  ctx.ruling.onNew = () => {
    ctx.ruling.onNew = () => {};

    next.resolve(ctx.crash([ctx.buildTestShed()]));
  };

  void ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  const second = await next.promise;

  const digsBefore = ctx.outside.digs;

  const repeat = await second
    .capability()
    .act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ digsBefore, repeat, digs: ctx.outside.digs }).toStrictEqual({
    digsBefore: 0,
    repeat: { kind: 'done', actionID: expect.any(String), value: 'dug', sources: [] },
    digs: 1,
  });
});

test('it answers a repeat of a secret result as failed, since nixie keeps no copy', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.unlock', {}, { once: 'thread-1/call-1' });

  const repeat = await ctx.you.act('shed.unlock', {}, { once: 'thread-1/call-1' });

  expect(repeat).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'this ran, and nixie keeps no copy of its secret result',
  });
});

test.each([{ once: 'thread-1/call-1' }, {}])(
  'it ends a running prepare when its cause stops, and answers revoked: %p',
  async (options) => {
    const ctx = await setupTest();

    const started = Promise.withResolvers<undefined>();

    ctx.outside.dig = (signal) => {
      started.resolve(undefined);

      return waitForAbort(signal);
    };

    const digging = ctx.job.act('shed.dig', { bed: 'north' }, options);

    await started.promise;

    await ctx.you.act('shed.stop', { job: 'job-1' });

    const result = await digging;

    expect(result).toStrictEqual({
      kind: 'revoked',
      cause: { type: 'shed.job', id: 'job-1' },
    });
  },
);

test('it answers stopped to a caller that gave up while prepare ran, and records that part of it may have happened', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();

  const caller = new AbortController();

  ctx.outside.dig = (signal) => {
    started.resolve(undefined);

    return waitForAbort(signal);
  };

  const digging = ctx.you.act(
    'shed.dig',
    { bed: 'north' },
    { once: 'thread-1/call-1', signal: caller.signal },
  );

  await started.promise;

  caller.abort();

  const result = await digging;
  const repeat = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ result, repeat, digs: ctx.outside.digs }).toStrictEqual({
    result: { kind: 'stopped', hasBegun: true },
    repeat: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'this was called off while it ran, so part of it may have happened',
    },
    digs: 1,
  });
});
