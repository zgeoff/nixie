import { expect, onTestFinished, test } from 'bun:test';
import { startActionRunners } from '@heynixie/actions';
import { createTestStep, queueTestAction } from '@heynixie/actions/test-utils';
import { buildTestClient, createDeviceSession } from '@heynixie/api/test-utils';
import type { TakeOverResult, TakeoverRecords } from '@heynixie/connectors/computer';
import {
  buildComputerTools,
  makeHandoverRecords,
  makeTakeoverRecords,
  makeWatchNotifier,
  readOpenHandover,
  startComputer,
} from '@heynixie/connectors/computer';
import type { ActionAttempt, ProviderResponse } from '@heynixie/connectors/connector';
import { buildStubSandboxAdapter } from '@heynixie/connectors/test-utils';
import { readRecords } from '@heynixie/log/records';
import { inboxKinds, isWakingRecord } from '@heynixie/tasks/inbox';
import { createConversationTask } from '@heynixie/tasks/task';
import { readTestTasks } from '@heynixie/tasks/test-utils';
import { stopWithoutGrace, waitForCondition } from '@heynixie/testing';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { runComputerGuest } from '@heynixie/wire/computer';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { startTestComputer } from '../test-utils/start-test-computer';

function setupTest() {
  return {
    startTakeover: async () => {
      const api = await startTestComputer();
      const laptop = await createDeviceSession(api.context, 'laptop');

      const clock = createFakeClock({ startMs: 0 });

      const records = makeTakeoverRecords({
        log: api.context.log,
        definitions: () => api.context.definitions(),
      });

      const watches = makeWatchNotifier({
        log: api.context.log,
        definitions: () => api.context.definitions(),
        logger: () => {},
      });

      const startDesktop = (desktopRecords: TakeoverRecords = records) => {
        const adapter = buildStubSandboxAdapter(async (stdin, stdout) => {
          await runComputerGuest(
            { input: stdin, write: (bytes) => stdout.write(bytes) },
            () => Promise.resolve({ kind: 'closed', ok: true }),
            1_000_000,
            { onReady: () => {}, onVNCFrame: () => {} },
          );

          return 0;
        });

        const computer = startComputer({
          adapter,
          image: 'computer-image',
          argv: ['guest'],
          homeEnv: { HOME: '/home/computer' },
          legacyHomeEnv: { HOME: '/home/bun' },
          scans: {
            scan: () => Promise.resolve({ kind: 'pass' as const }),
            scanText: () => Promise.resolve({ kind: 'pass' as const }),
            scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
          },
          deniedRanges: [],
          timeZone: 'Pacific/Auckland',
          logger: () => {},
          clock,
          turnWaitMs: 100,
          onWatchChange: watches.onWatchChange,
          takeover: { idleMs: 30 * 60 * 1000, records: desktopRecords },
        });

        onTestFinished(async () => {
          await computer.stop();
        });

        api.setTakeover(computer.takeover);

        return computer;
      };

      const calls: ActionAttempt[] = [];
      const claims = { reads: 0 };

      const queueRun = async () => {
        const step = await createTestStep(api.context);

        await queueTestAction(api.context, {
          step,
          tool: 'computer.run',
          actionHash: 'sha256:run-1',
          arguments: { command: 'ls' },
          decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
        });
      };

      return {
        api,
        laptop,
        records,
        watches,
        startDesktop,
        calls,
        claims,
        clock,
        queueRun,
        client: buildTestClient(api.url, laptop.token),
        startAdmittingRunner: (
          computer: ReturnType<typeof startDesktop>,
          run: (call: ActionAttempt) => Promise<ProviderResponse>,
        ) =>
          startActionRunners(api.context, {
            connectors: new Map([['computer.run', { reconcile: { kind: 'none' as const }, run }]]),
            readHeldToolPrefixes: () => (computer.takeover.isHeld() ? ['computer.'] : []),
            admitTool: () => computer.takeover.admit(),
            onError: () => {},
          }),
        startRunner: (isHeld: () => boolean) =>
          startActionRunners(api.context, {
            connectors: new Map([
              [
                'computer.run',
                {
                  reconcile: { kind: 'none' as const },
                  run: (call: ActionAttempt) => {
                    calls.push(call);

                    return Promise.resolve({ kind: 'success' as const, result: {} });
                  },
                },
              ],
            ]),
            readHeldToolPrefixes: () => {
              claims.reads += 1;

              return isHeld() ? ['computer.'] : [];
            },
            onError: () => {},
          }),
        readKinds: async () => {
          const entries = await readRecords(api.context.log, { afterSequence: 0, limit: 100 });

          return entries.map((entry) => entry.record.kind);
        },
      };
    },
    startHandover: async () => {
      const api = await startTestComputer();

      await createConversationTask(api.context);

      const clock = createFakeClock({ startMs: 1_000_000 });
      const definitions = () => api.context.definitions();

      const adapter = buildStubSandboxAdapter(async (stdin, stdout) => {
        await runComputerGuest(
          { input: stdin, write: (bytes) => stdout.write(bytes) },
          () => Promise.resolve({ kind: 'closed', ok: true }),
          1_000_000,
          { onReady: () => {}, onVNCFrame: () => {} },
        );

        return 0;
      });

      const computer = startComputer({
        adapter,
        image: 'computer-image',
        argv: ['guest'],
        homeEnv: { HOME: '/home/computer' },
        legacyHomeEnv: { HOME: '/home/bun' },
        scans: {
          scan: () => Promise.resolve({ kind: 'pass' as const }),
          scanText: () => Promise.resolve({ kind: 'pass' as const }),
          scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
        },
        deniedRanges: [],
        timeZone: 'UTC',
        logger: () => {},
        clock,
        takeover: {
          idleMs: 30 * 60 * 1000,
          records: makeTakeoverRecords({ log: api.context.log, definitions }),
        },
        handover: {
          expiryMs: 60 * 60 * 1000,
          records: makeHandoverRecords({ log: api.context.log, definitions }),
        },
      });

      onTestFinished(async () => {
        await computer.stop();
      });

      const built = buildComputerTools({
        computer,
        log: api.context.log,
        findSecret: () => null,
        findOwnSecret: () => null,
        isOwnerTyped: () => Promise.resolve(false),
        logger: () => {},
        deniedRanges: [],
        fetch: {
          limits: {
            bodyBytes: 100,
            timeoutMs: 1000,
            redirects: 2,
            textBytes: 20_000,
            imageBytes: 100,
          },
          linkPathChars: 24,
          pageStoreBytes: 20_971_520,
          imageLongEdge: 1568,
          secretTypedURLCovers: 'redirects',
        },
      });

      const toolContext = {
        callSequence: 1,
        run: {
          runID: 'run-1',
          thread: 'conversation',
          tools: [],
          model: { model: 'model-a', profile: 'chat-direct' },
          session: { key: 'session-a', invalidatedThrough: 0 },
        },
      };

      return {
        clock,
        computer,
        readInbox: async () => {
          const tasks = await readTestTasks(api.writer);

          return tasks.find((task) => task.id === 'conversation')?.lastInboxSequence ?? null;
        },
        readOpenAsk: () => readOpenHandover(api.context.log),
        call: (name: string, input: Record<string, string> = {}) => {
          const tool = built.tools.find(
            (candidate): candidate is ToolDefinition => candidate.name === name,
          );

          invariant(tool, `no tool ${name}`);

          return tool.run({ callID: 'call-1', tool: name, input, toolUseID: null }, toolContext);
        },
        readPayloads: async (kind: string) => {
          const entries = await readRecords(api.context.log, { afterSequence: 0, limit: 50 });

          return entries
            .filter((entry) => entry.record.kind === kind)
            .map((entry) => entry.record.payload);
        },
      };
    },
    startTakeoverWakes: async () => {
      const api = await startTestComputer();

      await createConversationTask(api.context);

      const records = makeTakeoverRecords({
        log: api.context.log,
        definitions: () => api.context.definitions(),
      });

      return {
        records,
        readInbox: async () => {
          const tasks = await readTestTasks(api.writer);

          return tasks.find((task) => task.id === 'conversation')?.lastInboxSequence ?? null;
        },
      };
    },
  };
}

test('it wakes the conversation when the live computer view opens and when it closes', async () => {
  const base = setupTest();

  const ctx = await base.startTakeover();

  await createConversationTask(ctx.api.context);

  const computer = ctx.startDesktop();
  const viewer = computer.watch({ send: () => {}, close: () => {} }, 'desk');

  await waitForCondition(computer.isWatched);

  await computer.takeover.start('desk');
  await computer.takeover.end('user', 'desk');

  await waitForCondition(() => !computer.isWatched());

  viewer.end();

  const reconnected = computer.watch({ send: () => {}, close: () => {} }, 'desk');

  await waitForCondition(computer.isWatched);

  reconnected.end();

  await ctx.watches.stop();

  const entries = await readRecords(ctx.api.context.log, {
    afterSequence: 0,
    thread: 'conversation',
    kinds: ['computer.watch_changed'],
  });

  const kind = inboxKinds.byKind('computer.watch_changed');

  invariant(kind);

  const context = { ownerName: 'River', at: 'Mon 4 May, 12:03, London', mint: () => 'abc' };

  expect(entries.map((entry) => isWakingRecord(entry.record))).toStrictEqual([true, true]);

  expect(entries.map((entry) => kind.render(entry.record, context))).toStrictEqual([
    expect.stringContaining('River opened the live view of your computer.'),
    expect.stringContaining('River closed the live view of your computer.'),
  ]);
});

test('it keeps a queued act pending through a hold with no attempt, and runs it after the hand-back', async () => {
  const base = setupTest();

  const ctx = await base.startTakeover();

  const computer = ctx.startDesktop();

  await ctx.client.computer.takeOver({ clientActionID: crypto.randomUUID() });

  const step = await createTestStep(ctx.api.context);

  await queueTestAction(ctx.api.context, {
    step,
    tool: 'computer.run',
    actionHash: 'sha256:run-1',
    arguments: { command: 'ls' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const runners = ctx.startRunner(() => computer.takeover.isHeld());

  onTestFinished(() => stopWithoutGrace(ctx.api.clock, runners));

  // the runner has read the hold at least once with the act queued
  await waitForCondition(() => ctx.claims.reads > 0);

  const kindsWhileHeld = await ctx.readKinds();

  await ctx.client.computer.handBack({ clientActionID: crypto.randomUUID() });

  await waitForCondition(() => ctx.calls.length === 1);

  const kindsAfter = await ctx.readKinds();

  expect([
    ctx.calls.length,
    kindsWhileHeld.filter((kind) => kind.startsWith('action.')),
    kindsAfter.filter((kind) => kind === 'action.attempt_started'),
  ]).toStrictEqual([1, ['action.queued'], ['action.attempt_started']]);
});

test('it runs a queued act at once after a hand-back whose end record fails to write', async () => {
  const base = setupTest();

  const ctx = await base.startTakeover();

  const computer = ctx.startDesktop(
    makeTakeoverRecords({ log: ctx.api.context.log, definitions: () => ({ snapshotHash: '' }) }),
  );

  await ctx.client.computer.takeOver({ clientActionID: crypto.randomUUID() });

  const step = await createTestStep(ctx.api.context);

  await queueTestAction(ctx.api.context, {
    step,
    tool: 'computer.run',
    actionHash: 'sha256:run-1',
    arguments: { command: 'ls' },
    decision: { outcome: 'allow', stage: 4, rule: { id: 'test-rule', revision: 1 } },
  });

  const runners = ctx.startRunner(() => computer.takeover.isHeld());

  onTestFinished(() => stopWithoutGrace(ctx.api.clock, runners));

  await waitForCondition(() => ctx.claims.reads > 0);

  await ctx.client.computer.handBack({ clientActionID: crypto.randomUUID() });

  await waitForCondition(() => ctx.calls.length === 1);

  expect([ctx.calls.length, computer.takeover.isHeld()]).toStrictEqual([1, false]);
});

test('it makes a take-over that starts during an admitted act wait for it, and give up past its limit', async () => {
  const base = setupTest();

  const ctx = await base.startTakeover();

  const computer = ctx.startDesktop();

  await ctx.queueRun();

  const outcome: { result: TakeOverResult | null } = { result: null };

  const runners = ctx.startAdmittingRunner(computer, async () => {
    const result = computer.takeover.start(ctx.laptop.caller.identityID);

    ctx.clock.advance(100);

    outcome.result = await result;

    return { kind: 'success', result: {} };
  });

  onTestFinished(() => stopWithoutGrace(ctx.api.clock, runners));

  await waitForCondition(() => outcome.result !== null);

  expect(outcome.result).toStrictEqual({ kind: 'busy_too_long' });
});

test('it starts a take-over called during an admitted act once the act has settled', async () => {
  const base = setupTest();

  const ctx = await base.startTakeover();

  const computer = ctx.startDesktop();

  await ctx.queueRun();

  const takeOver: { result: Promise<TakeOverResult> | null } = { result: null };

  const runners = ctx.startAdmittingRunner(computer, () => {
    takeOver.result = computer.takeover.start(ctx.laptop.caller.identityID);

    return Promise.resolve({ kind: 'success', result: {} });
  });

  onTestFinished(() => stopWithoutGrace(ctx.api.clock, runners));

  await waitForCondition(() => takeOver.result !== null);

  const result = await takeOver.result;
  const kinds = await ctx.readKinds();

  expect([
    result,
    kinds.filter((kind) => kind === 'action.attempt_started' || kind.startsWith('computer.')),
  ]).toStrictEqual([
    { kind: 'started', takenOverAt: 0 },
    ['action.attempt_started', 'computer.takeover_started'],
  ]);
});

test('it wakes the conversation when an ask expires, and not when it is asked', async () => {
  const base = setupTest();

  const ctx = await base.startHandover();
  const before = await ctx.readInbox();

  await ctx.computer.handover.ask('a CAPTCHA');

  const afterAsk = await ctx.readInbox();

  ctx.clock.advance(60 * 60 * 1000);

  await waitForCondition(async () => {
    const closed = await ctx.readPayloads('computer.handover_closed');

    return closed.length === 1;
  });

  const afterExpiry = await ctx.readInbox();
  const closed = await ctx.readPayloads('computer.handover_closed');

  expect([afterAsk === before, afterExpiry !== null && afterExpiry !== afterAsk]).toStrictEqual([
    true,
    true,
  ]);

  expect(closed).toMatchObject([{ by: 'expired' }]);
});

test('it wakes nothing when the assistant cancels its ask', async () => {
  const base = setupTest();

  const ctx = await base.startHandover();

  await ctx.computer.handover.ask('a CAPTCHA');

  const afterAsk = await ctx.readInbox();

  await ctx.computer.handover.cancel();

  const afterCancel = await ctx.readInbox();
  const closed = await ctx.readPayloads('computer.handover_closed');

  expect([afterCancel, closed]).toMatchObject([afterAsk, [{ by: 'assistant' }]]);
});

test('it clears the ask the client reads when the assistant cancels it with its tool', async () => {
  const base = setupTest();

  const ctx = await base.startHandover();

  await ctx.call('computer.handover', { reason: 'a CAPTCHA' });

  const whileOpen = await ctx.readOpenAsk();

  await ctx.call('computer.handover_cancel');

  const afterCancel = await ctx.readOpenAsk();
  const closed = await ctx.readPayloads('computer.handover_closed');

  expect([whileOpen?.reason, afterCancel, closed]).toMatchObject([
    'a CAPTCHA',
    null,
    [{ by: 'assistant' }],
  ]);
});

test('it clears the ask the client reads when the ask expires on the clock', async () => {
  const base = setupTest();

  const ctx = await base.startHandover();

  await ctx.call('computer.handover', { reason: 'a CAPTCHA' });

  ctx.clock.advance(60 * 60 * 1000);

  await waitForCondition(async () => (await ctx.readOpenAsk()) === null);

  const closed = await ctx.readPayloads('computer.handover_closed');

  expect(closed).toMatchObject([{ by: 'expired' }]);
});

test('it writes the end of a hold as the assistant when its take_back tool runs', async () => {
  const base = setupTest();

  const ctx = await base.startHandover();

  await ctx.computer.takeover.start('laptop');
  await ctx.call('computer.take_back');

  const ended = await ctx.readPayloads('computer.takeover_ended');

  expect(ended).toMatchObject([{ by: 'assistant' }]);
});

test('it reads no open ask once a take-over answers it', async () => {
  const base = setupTest();

  const ctx = await base.startHandover();

  await ctx.call('computer.handover', { reason: 'a CAPTCHA' });
  await ctx.computer.takeover.start('laptop');

  const open = await ctx.readOpenAsk();

  expect(open).toBeNull();
});

test('it wakes the conversation when a hold ends, and not when it starts', async () => {
  const base = setupTest();

  const ctx = await base.startTakeoverWakes();
  const before = await ctx.readInbox();

  await ctx.records.writeStarted({ device: 'laptop' });

  const afterStart = await ctx.readInbox();

  await ctx.records.writeEnded({ by: 'user', durationSeconds: 5, read: null });

  const afterEnd = await ctx.readInbox();

  expect([afterStart === before, afterEnd !== null && afterEnd !== afterStart]).toStrictEqual([
    true,
    true,
  ]);
});
