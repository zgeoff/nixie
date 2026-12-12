import { expect, onTestFinished, test } from 'bun:test';
import { runComputerGuest } from '@heynixie/wire/computer';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildStubSandboxAdapter } from '../test-utils/build-stub-sandbox-adapter';
import { actSettleMs, startComputer } from './start-computer';

function setupTest() {
  const clock = createFakeClock({ startMs: 1_000_000 });
  const closes: string[] = [];
  const startedWrite = Promise.withResolvers<void>();
  const startedWriteEntered = Promise.withResolvers<void>();

  const adapter = buildStubSandboxAdapter(async (stdin, stdout) => {
    await runComputerGuest(
      { input: stdin, write: (bytes) => stdout.write(bytes) },
      () =>
        Promise.resolve({
          kind: 'page' as const,
          ok: true as const,
          tab: 'g1',
          isDiskNew: false,
          hasChallenge: false,
          blocked: null,
          page: { url: 'https://site.test/', status: 200, title: 'A', text: 'a', links: [] },
        }),
      10_000_000,
    );

    return 0;
  });

  const computer = startComputer({
    adapter,
    image: 'computer-image',
    argv: ['guest'],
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
      idleMs: 60 * 60 * 1000,
      records: {
        writeStarted: () => {
          startedWriteEntered.resolve();

          return startedWrite.promise;
        },
        writeEnded: () => Promise.resolve(),
      },
    },
    handover: {
      expiryMs: 60 * 60 * 1000,
      records: {
        writeAsked: () => Promise.resolve(),
        writeClosed: (input) => {
          closes.push(input.by);

          return Promise.resolve();
        },
      },
    },
  });

  onTestFinished(async () => {
    await computer.stop();
  });

  const openCall = {
    request: {
      op: 'open' as const,
      url: 'https://site.test/',
      limits: { bodyBytes: 1000, timeoutMs: 1000, redirects: 1, textBytes: 1000, imageBytes: 1000 },
      deniedRanges: [],
    },
    timeoutMs: 10_000,
    scan: () => Promise.resolve({ kind: 'pass' as const }),
    scanText: () => Promise.resolve({ kind: 'pass' as const }),
    scanCookies: () => Promise.resolve({ kind: 'pass' as const }),
  };

  return {
    clock,
    closes,
    computer,
    runOpen: () => computer.call(openCall),
    runClick: () =>
      computer.call({
        ...openCall,
        request: {
          op: 'act' as const,
          tab: 'g1',
          expectURL: 'https://site.test/',
          acts: [{ kind: 'click' as const, element: 'E1' }],
          submit: false,
        },
      }),
    runDownload: () =>
      computer.call({
        ...openCall,
        request: { op: 'download' as const, tab: 'g1', element: 'E1' },
      }),
    waitForStartedWrite: () => startedWriteEntered.promise,
    finishStartedWrite: () => {
      startedWrite.resolve();
    },
  };
}

test('it writes no expiry for an ask that a take-over answers while its start record is still being written', async () => {
  const ctx = setupTest();

  await ctx.computer.handover.ask('a CAPTCHA');

  const started = ctx.computer.takeover.start('laptop');

  await ctx.waitForStartedWrite();

  ctx.clock.advance(60 * 60 * 1000 + 1000);

  await waitFor(() => ctx.clock.readNextDueMs() !== null);

  ctx.finishStartedWrite();

  await started;

  ctx.clock.advance(60 * 60 * 1000);

  const cancelled = await ctx.computer.handover.cancel();

  expect([ctx.closes, cancelled]).toStrictEqual([[], { kind: 'not_asked' }]);
});

test('it reports no act while only a page open has run', async () => {
  const ctx = setupTest();

  await ctx.runOpen();

  expect(ctx.computer.isActing()).toBe(false);
});

test('it reports an act from a click until the settle time has passed', async () => {
  const ctx = setupTest();

  await ctx.runClick();

  const during = ctx.computer.isActing();

  ctx.clock.advance(actSettleMs + 1);

  expect([during, ctx.computer.isActing()]).toStrictEqual([true, false]);
});

test('it reports an act from a download click until the settle time has passed', async () => {
  const ctx = setupTest();

  await ctx.runDownload();

  const during = ctx.computer.isActing();

  ctx.clock.advance(actSettleMs + 1);

  expect([during, ctx.computer.isActing()]).toStrictEqual([true, false]);
});
