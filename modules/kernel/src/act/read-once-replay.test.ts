import { expect, test } from 'bun:test';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildTestShed } from './test-utils/build-test-shed.ts';
import type { ShedOutside } from './test-utils/build-test-shed.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';

async function setupTest() {
  const outside: ShedOutside = { digs: 0, dig: () => Promise.resolve('dug') };

  const ctx = await startTestHost({ features: [buildTestShed(outside)] });

  return {
    ...ctx,
    outside,
    you: ctx.capability(),
    job: ctx.capability(['shed.dig'], { cause: [{ type: 'shed.job', id: 'job-1' }] }),
    buildTestShed: () => buildTestShed(outside),
  };
}

test('it acts once under one key, and returns the first result to a repeat', async () => {
  const ctx = await setupTest();
  const first = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });
  const repeat = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ repeat, digs: ctx.outside.digs }).toStrictEqual({ repeat: first, digs: 1 });
});

test('it refuses other input under a key that has acted', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  const result = await ctx.you.act('shed.dig', { bed: 'south' }, { once: 'thread-1/call-1' });

  expect(result.kind).toBe('diverged');
});

test('it never repeats a prepare that a restart cut off, and says that part may have happened', async () => {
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

  expect({ kind: repeat.kind, digs: ctx.outside.digs }).toStrictEqual({ kind: 'failed', digs: 1 });
});

test('it finds what an action became without acting', async () => {
  const ctx = await setupTest();
  const before = await ctx.you.findAction('shed.dig', 'thread-1/call-1');
  const acted = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });
  const after = await ctx.you.findAction('shed.dig', 'thread-1/call-1');

  expect({ before, after, digs: ctx.outside.digs }).toStrictEqual({
    before: null,
    after: acted,
    digs: 1,
  });
});

test('it gives a repeat no digest in place of a secret result', async () => {
  const ctx = await setupTest();
  const first = await ctx.you.act('shed.unlock', {}, { once: 'thread-1/call-1' });
  const repeat = await ctx.you.act('shed.unlock', {}, { once: 'thread-1/call-1' });

  expect({ first, repeat }).toMatchObject({
    first: { kind: 'done', value: { code: '4821' } },
    repeat: { kind: 'failed', reason: 'this ran, and nixie keeps no copy of its secret result' },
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

    expect(result).toStrictEqual({ kind: 'revoked', cause: { type: 'shed.job', id: 'job-1' } });
  },
);

test('it records an action its caller gave up on as called off, so no repeat runs it', async () => {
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

  await digging;

  const repeat = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ kind: repeat.kind, digs: ctx.outside.digs }).toStrictEqual({ kind: 'failed', digs: 1 });
});
