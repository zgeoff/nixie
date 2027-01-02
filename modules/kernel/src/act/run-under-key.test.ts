import { expect, test } from 'bun:test';
import { startTestHost } from '../test-utils/start-test-host.ts';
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

test('it replays the first result despite a forget of the item', async () => {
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
    repeatResult: firstResult,
  });
});
