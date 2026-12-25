import { expect, test } from 'bun:test';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';
import { buildTestShed } from './test-utils/build-test-shed.ts';
import type { ShedOutside } from './test-utils/build-test-shed.ts';

async function setupTest() {
  const outside: ShedOutside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {},
    inspected: () => {},
  };

  const shed = buildTestShed(outside);

  const testHost = await startTestHost({ features: [shed] });

  return {
    ...testHost,
    outside,
    you: testHost.capability(),
    noteJob: () =>
      testHost.write(shed, (tx) =>
        tx.append({
          kind: 'shed.job-noted',
          subject: tx.newSubject('shed.job'),
          references: [],
          copies: [],
          payload: { note: 'oil the hinges' },
        }),
      ),
    forgetJob: (jobID: string) =>
      testHost.write(shed, (tx) => tx.forget({ type: 'shed.job', id: jobID })),
  };
}

test('it answers a repeat of a key still running with what the first became, once it ends', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const dug = Promise.withResolvers<string>();

  ctx.outside.dig = () => {
    started.resolve(undefined);

    return dug.promise;
  };

  const first = ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  await started.promise;

  const repeat = ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  dug.resolve('dug');

  const [firstResult, repeatResult] = await Promise.all([first, repeat]);

  expect({ firstResult, repeatResult, digs: ctx.outside.digs }).toStrictEqual({
    firstResult: {
      kind: 'done',
      actionID: expect.any(String),
      value: 'dug',
      sources: [],
      changed: 'north',
    },
    repeatResult: firstResult,
    digs: 1,
  });
});

test('it answers failed at once to a call that repeats the key of the action it runs inside', async () => {
  const ctx = await setupTest();

  const inner = Promise.withResolvers<ActionResult>();

  ctx.outside.dig = async () => {
    const repeated = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

    inner.resolve(repeated);

    return 'dug';
  };

  const outer = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  expect({ outer, inner: await inner.promise, digs: ctx.outside.digs }).toStrictEqual({
    outer: {
      kind: 'done',
      actionID: expect.any(String),
      value: 'dug',
      sources: [],
      changed: 'north',
    },
    inner: {
      kind: 'failed',
      actionID: expect.any(String),
      reason:
        'this action repeats a key that is still running in the same call, and an action cannot wait on itself',
    },
    digs: 1,
  });
});

test('it answers stopped to a repeat whose caller gives up while it waits, and the first goes on', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const dug = Promise.withResolvers<string>();

  const caller = new AbortController();

  ctx.outside.dig = () => {
    started.resolve(undefined);

    return dug.promise;
  };

  const first = ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  await started.promise;

  const repeat = ctx.you.act(
    'shed.dig',
    { bed: 'north' },
    { once: 'thread-1/call-1', signal: caller.signal },
  );

  caller.abort();

  const repeatResult = await repeat;

  dug.resolve('dug');

  expect({ repeatResult, firstResult: await first, digs: ctx.outside.digs }).toStrictEqual({
    repeatResult: { kind: 'stopped', hasBegun: false },
    firstResult: {
      kind: 'done',
      actionID: expect.any(String),
      value: 'dug',
      sources: [],
      changed: 'north',
    },
    digs: 1,
  });
});

test('it answers failed to a repeat that waited while a forget erased the record of the first', async () => {
  const ctx = await setupTest();
  const noted = await ctx.noteJob();

  const started = Promise.withResolvers<undefined>();
  const read = Promise.withResolvers<string>();
  let forgetting: Promise<unknown> = Promise.resolve();

  ctx.outside.dig = () => {
    started.resolve(undefined);

    return read.promise;
  };

  // The forget joins the write queue as the first commits, ahead of the repeat's read.
  ctx.outside.inspected = () => {
    forgetting = ctx.forgetJob(noted.subject.id);
  };

  const first = ctx.you.act(
    'shed.inspect',
    { eventID: noted.eventID },
    { once: 'thread-1/call-1' },
  );

  await started.promise;

  const repeat = ctx.you.act(
    'shed.inspect',
    { eventID: noted.eventID },
    { once: 'thread-1/call-1' },
  );

  read.resolve('read');

  const [firstResult, repeatResult] = await Promise.all([first, repeat]);

  await forgetting;

  expect({ firstResult, repeatResult }).toStrictEqual({
    firstResult: {
      kind: 'done',
      actionID: expect.any(String),
      value: 'present',
      sources: [{ type: 'shed.job', id: noted.subject.id }],
    },
    repeatResult: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'the record of this action was forgotten',
    },
  });
});

test('it answers failed at once to a repeat of the key from inside an apply that has no prepare', async () => {
  const ctx = await setupTest();

  const inner = Promise.withResolvers<ActionResult>();

  ctx.outside.counting = () => {
    inner.resolve(ctx.you.act('shed.count', {}, { once: 'thread-1/call-1' }));
  };

  const outer = await ctx.you.act('shed.count', {}, { once: 'thread-1/call-1' });

  expect({ outer, inner: await inner.promise }).toStrictEqual({
    outer: { kind: 'done', actionID: expect.any(String), value: 0, sources: [] },
    inner: {
      kind: 'failed',
      actionID: expect.any(String),
      reason:
        'this action repeats a key that is still running in the same call, and an action cannot wait on itself',
    },
  });
});
