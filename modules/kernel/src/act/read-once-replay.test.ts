import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { createKernelPorts } from '../feature-kit/create-kernel-ports.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { buildTestShed } from './test-utils/build-test-shed.ts';
import type { ShedOutside } from './test-utils/build-test-shed.ts';
import { waitForAbort } from './test-utils/wait-for-abort.ts';

async function setupTest(ports?: ReturnType<typeof createKernelPorts>) {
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
    ...(ports === undefined ? {} : { ports }),
    features: [buildTestShed(outside)],
    actors: [
      { id: 'owner', label: 'Owner' },
      { id: 'east', label: 'East member' },
      { id: 'west', label: 'West member' },
    ],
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
    forMember: (requesterID: string) =>
      testHost.capability(['shed.dig'], {
        work: { caller: 'shed', requesterID, audience: [requesterID] },
      }),
    job: testHost.capability(['shed.dig'], { cause: [{ type: 'shed.job', id: 'job-1' }] }),
    buildTestShed: () => buildTestShed(outside),
  };
}

test('it gives a shared worker no other member’s result and never repeats the effect', async () => {
  const ctx = await setupTest();

  const first = ctx.forMember('east');
  const second = ctx.forMember('west');

  await first.act('shed.dig', { bed: 'south' }, { once: 'plot' });

  const found = await second.findAction('shed.dig', 'plot');
  const replay = await second.act('shed.dig', { bed: 'south' }, { once: 'plot' });

  expect({ found, replay, digs: ctx.outside.digs }).toStrictEqual({
    found: null,
    replay: { kind: 'unreachable', operation: 'shed.dig' },
    digs: 1,
  });
});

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

test('it answers a repeat under a key that brings another secret as the first try', async () => {
  const ctx = await setupTest();

  const key = { once: 'thread-1/call-1' };

  const first = await ctx.you.act('shed.relock', { door: 'north', code: '4417' }, key);
  const repeat = await ctx.you.act('shed.relock', { door: 'north', code: '9083' }, key);

  expect(repeat).toStrictEqual(first);
});

test('it answers diverged when a repeat brings the same secret and another open field', async () => {
  const ctx = await setupTest();

  const key = { once: 'thread-1/call-1' };

  await ctx.you.act('shed.relock', { door: 'north', code: '4417' }, key);

  const repeat = await ctx.you.act('shed.relock', { door: 'south', code: '4417' }, key);

  expect(repeat).toStrictEqual({
    kind: 'diverged',
    operation: 'shed.relock',
    once: 'thread-1/call-1',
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
        "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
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
        "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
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
    repeat: {
      kind: 'done',
      actionID: expect.any(String),
      value: 'dug',
      sources: [],
      changed: 'north',
    },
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

test('it still names what the user changed when it repeats a secret result', async () => {
  const kit = defineFeature<object>()({
    name: 'gate',
    subjects: { code: { shortIDPrefix: 'cod', forget: 'plain' } },
    migrations: [],
  });

  const open = kit.operation({
    description: 'Opens a gate.',
    input: z.object({ gate: z.string() }),
    output: z.object({ code: z.string() }),
    secret: { output: ['code'] },
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({
      sentence: 'Open a gate',
      fields: [{ label: 'Gate', value: input.gate, edit: { path: ['gate'], kind: 'text' } }],
    }),
    apply: () => done({ code: 'larkspur' }),
  });

  const testHost = await startTestHost({
    features: [kit.feature({ operations: { 'gate.open': open } })],
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'gate.open' && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      }),
  });

  const you = testHost.capability();

  await you.act('gate.open', { gate: 'north' }, { once: 'thread-1/call-1' });

  const listed = await you.act('kernel.questions', { state: 'open' });

  invariant(listed.kind === 'done', listed.kind);

  const [question] = listed.value;

  invariant(question?.description.kind === 'drawn', 'one card waits, drawn');

  await you.act('kernel.answer', {
    questionID: question.id,
    seenDescriptionVersion: question.description.version,
    choice: 'approve',
    edits: [{ path: ['gate'], value: 'south' }],
  });

  const repeat = await you.act('gate.open', { gate: 'north' }, { once: 'thread-1/call-1' });

  expect(repeat).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'this ran, and nixie keeps no copy of its secret result',
    edits: [{ path: ['gate'], label: 'Gate', value: 'south' }],
  });
});

test('it requires the original assignment to repeat an action even when the actor can read its result', async () => {
  const ctx = await setupTest();

  const scoped = ctx.capability(['shed.dig'], {
    work: { caller: 'shed', requesterID: 'east', audience: ['owner'] },
  });

  await scoped.act('shed.dig', { bed: 'east' }, { once: 'seed' });

  const repeated = await ctx.you.act('shed.dig', { bed: 'west' }, { once: 'seed' });

  expect(repeated).toStrictEqual({ kind: 'unreachable', operation: 'shed.dig' });
});

test('it revokes the running preparation when the worker retires', async () => {
  const ports = createKernelPorts();

  const ctx = await setupTest(ports);

  const started = Promise.withResolvers<void>();

  ctx.outside.dig = (signal) => {
    started.resolve();

    return waitForAbort(signal);
  };

  const digging = ctx.you.act('shed.dig', { bed: 'east' }, { once: 'job' });

  await started.promise;

  await ctx.host.writePorts((wired) => ports.retireActor(wired, ctx.you.actor.id));

  const result = await digging;

  expect(result).toMatchObject({
    kind: 'revoked',
    cause: { type: 'kernel.actor', id: ctx.you.actor.id },
  });
});
