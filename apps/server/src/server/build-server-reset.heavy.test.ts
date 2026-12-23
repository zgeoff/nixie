import { expect, mock, test } from 'bun:test';
import { createClientRegistry, createPasskeyState, defaultAPISettings } from '@heynixie/api';
import { runTestSeed } from '../test-utils/run-test-seed';
import { startTestConversationReset } from '../test-utils/start-test-conversation-reset';
import { startTestServer } from '../test-utils/start-test-server';
import { buildCleanup } from './build-cleanup';
import { buildServerReset } from './build-server-reset';

async function setupTest() {
  const server = await startTestServer();

  return {
    ...server,
    context: {
      ...server.context,
      settings: defaultAPISettings,
      readZone: () => Promise.resolve('UTC'),
      features: [],
      passkeys: createPasskeyState(),
      clients: createClientRegistry({ clock: server.context.clock }),
    },
    work: buildCleanup(),
  };
}

test('it ends the start and stops its work before it resets', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const stopRunners = mock(() => Promise.resolve());

  await ctx.work.defer(stopRunners);

  const answer = await buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  }).run();

  expect(ctx.work.signal.aborted).toBeTrue();
  expect(stopRunners).toHaveBeenCalledOnce();

  expect(answer).toStrictEqual({
    resetAt: expect.toBeValidDate(),
    lastSequence: 1,
    keptSessions: 0,
  });
});

test('it logs the reset and resolves done once the reset finishes', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const log = mock<Parameters<typeof buildServerReset>[0]['log']>();

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log,
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  await reset.run();

  expect(Bun.peek.status(reset.done)).toBe('fulfilled');

  expect(log.mock.calls).toStrictEqual([
    ['reset.started', { mode: 'full' }],
    ['reset.finished', { mode: 'full', lastSequence: 1, keptSessions: 0 }],
  ]);
});

test('it logs a reset of the conversations and resolves done once it finishes', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const log = mock<Parameters<typeof buildServerReset>[0]['log']>();

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log,
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  await reset.runConversations();

  expect(Bun.peek.status(reset.done)).toBe('fulfilled');

  expect(log.mock.calls).toStrictEqual([
    ['reset.started', { mode: 'conversations' }],
    ['reset.finished', { mode: 'conversations', lastSequence: 2, removedKeys: 0 }],
  ]);
});

test('it refuses a full reset while a reset of the conversations runs', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  const conversations = reset.runConversations();
  const full = reset.run();

  await Promise.allSettled([conversations, full]);

  await expect(full).rejects.toThrowWithMessage(Error, 'a reset of the conversations runs already');
  await expect(conversations).resolves.toMatchObject({ removedKeys: 0 });
});

test('it refuses a reset of the conversations while a full reset runs', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  const full = reset.run();
  const conversations = reset.runConversations();

  await Promise.allSettled([full, conversations]);

  await expect(conversations).rejects.toThrowWithMessage(Error, 'a full reset runs already');
  await expect(full).resolves.toMatchObject({ keptSessions: 0 });
});

test('it answers a request that arrives while a reset runs with that reset', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  const first = reset.run();
  const second = reset.run();

  await Promise.allSettled([first, second]);

  expect(second).toBe(first);
});

test('it reports a failed reset as the server failing, and never resolves done', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const onFailure = mock<Parameters<typeof buildServerReset>[0]['onFailure']>();

  await ctx.work.defer(() => Promise.reject(new Error('the runners failed to stop')));

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure,
  });

  const run = reset.run();

  await expect(run).rejects.toThrowWithMessage(AggregateError, 'a part failed to stop');

  expect(onFailure).toHaveBeenCalledExactlyOnceWith(expect.any(AggregateError));
  expect(Bun.peek.status(reset.done)).toBe('pending');
});

test('it logs a failed reset with the error', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const log = mock<Parameters<typeof buildServerReset>[0]['log']>();

  await ctx.work.defer(() => Promise.reject(new Error('the runners failed to stop')));

  const run = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log,
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  }).run();

  await Promise.allSettled([run]);

  expect(log.mock.calls).toStrictEqual([
    ['reset.started', { mode: 'full' }],
    ['reset.failed', { mode: 'full', error: 'AggregateError', message: 'a part failed to stop' }],
  ]);
});

test('it waits for a reset in flight to settle, and never rejects with its failure', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  await ctx.work.defer(() => Promise.reject(new Error('the runners failed to stop')));

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  const run = reset.run();

  await reset.waitForSettled();

  expect(Bun.peek.status(run)).toBe('rejected');
});

test('it closes the API before it stops the work', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const closeAPI = mock(() => Promise.resolve());
  const stopRunners = mock(() => Promise.resolve());

  await ctx.work.defer(stopRunners);

  await buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset: () => Promise.resolve(),
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI,
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  }).run();

  expect(closeAPI).toHaveBeenCalledBefore(stopRunners);
});

test('it removes the turn-input bodies after the log reset, and only for a full reset', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const runTurnInputsReset = mock(() => Promise.resolve());

  await buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: () => Promise.resolve(),
    runTurnInputsReset,
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  }).run();

  expect(runTurnInputsReset).toHaveBeenCalledOnce();
});

test('it waits for the computer move to end before it finishes the reset', async () => {
  const ctx = await setupTest();

  await runTestSeed(ctx.context.log, ctx.dataDir);

  const reached = Promise.withResolvers<void>();
  const moved = Promise.withResolvers<void>();
  const order: string[] = [];

  const reset = buildServerReset({
    context: ctx.context,
    adapter: ctx.sandboxes,
    work: ctx.work,
    endComputerMove: async () => {
      reached.resolve();

      await moved.promise;

      order.push('move ended');
    },
    runTurnInputsReset: () => {
      order.push('records wiped');

      return Promise.resolve();
    },
    readConversationForget: () =>
      startTestConversationReset(ctx.context, { adapter: ctx.sandboxes, log: () => {} })
        .forgetConversation,
    closeAPI: () => Promise.resolve(),
    readStart: () => Promise.resolve(),
    log: mock<Parameters<typeof buildServerReset>[0]['log']>(),
    onFailure: mock<Parameters<typeof buildServerReset>[0]['onFailure']>(),
  });

  const run = reset.run();

  await reached.promise;

  moved.resolve();

  await run;

  expect(order).toStrictEqual(['move ended', 'records wiped']);
});
