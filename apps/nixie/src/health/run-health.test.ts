import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requestHealth, serveStarting } from '@heynixie/local-server';
import type { HostCommands } from '@heynixie/local-server';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { runHealth } from './run-health.ts';

function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const folder = mkdtempSync(join(tmpdir(), 'nixie-health-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const socketPath = join(folder, 'host.sock');
  const lines: string[] = [];

  return {
    socketPath,
    lines,

    // Opens the host socket of a nixie that starts, and gives what attaches its host.
    serve: async () => {
      const served = await serveStarting({
        listen: null,
        webDir: null,
        socketPath,
        clock: systemClock,
        log: () => {},
      });

      invariant(served.kind === 'serving', 'the socket opened');

      stack.defer(() => served.listening.stop());

      return {
        attach: (readHealth: HostCommands['readHealth']) => {
          served.listening.attach({
            web: null,
            health: { readStatus: () => 'ready' },
            commands: {
              readHealth,
              issueCode: () => Promise.reject(new Error('no code is asked for')),
            },
          });
        },
      };
    },
    run: (isLiveOnly: boolean) =>
      runHealth({
        requestHealth: (path) => requestHealth(path, fetch),
        socketPath,
        isLiveOnly,
        print: (line) => {
          lines.push(line);
        },
      }),
  };
}

test('it prints the report as one JSON line and exits 0 when nixie is ready', async () => {
  const ctx = setupTest();

  const served = await ctx.serve();

  served.attach(() => ({ status: 'ready', parts: [{ part: 'pump', isReady: true }] }));

  const code = await ctx.run(false);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 0,
    lines: ['{"status":"ready","parts":[{"part":"pump","isReady":true}]}'],
  });
});

test('it exits 1 with the reason of each part when nixie is degraded', async () => {
  const ctx = setupTest();

  const served = await ctx.serve();

  served.attach(() => ({
    status: 'degraded',
    parts: [{ part: 'pump', isReady: false, reason: 'the pump is dry' }],
  }));

  const code = await ctx.run(false);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      '{"status":"degraded","parts":[{"part":"pump","isReady":false,"reason":"the pump is dry"}]}',
    ],
  });
});

test('it prints the liveness report and exits 0 from health --live when the server is live', async () => {
  const ctx = setupTest();

  // No host is attached yet, as while the store upgrades.
  await ctx.serve();

  const live = await ctx.run(true);
  const whole = await ctx.run(false);

  expect({ live, whole, lines: ctx.lines }).toStrictEqual({
    live: 0,
    whole: 1,
    lines: ['{"status":"unready","parts":[]}', '{"status":"unready","parts":[]}'],
  });
});

test('it exits 1 from health --live when no nixie answers', async () => {
  const ctx = setupTest();

  const code = await ctx.run(true);

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [`refused not-running: no nixie answers at ${ctx.socketPath}; run nixie start first`],
  });
});

test('it exits 1 when nixie answers with an error, and 0 from health --live', async () => {
  const ctx = setupTest();

  const served = await ctx.serve();

  served.attach(() => {
    throw new Error('the report broke');
  });

  const whole = await ctx.run(false);
  const live = await ctx.run(true);

  expect({ whole, live, lines: ctx.lines }).toStrictEqual({
    whole: 1,
    live: 0,
    lines: [
      expect.stringMatching(/^refused failed: nixie answered /u),
      expect.stringMatching(/^refused failed: nixie answered /u),
    ],
  });
});
