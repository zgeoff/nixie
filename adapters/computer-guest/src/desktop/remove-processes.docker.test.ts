import { expect, onTestFinished, test } from 'bun:test';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { createFakeClock, runClockUntil } from '@zgeoff/testing/clock';
import { collectLeftoverPIDs } from './collect-leftover-pids.ts';
import { removeProcesses } from './remove-processes.ts';

function setupTest() {
  // each test's own argument keeps its processes apart from those of any other test
  const argv = [process.execPath, '-e', 'await Bun.stdin.text()', crypto.randomUUID()];

  return {
    clock: createFakeClock(),
    startGuest: () => {
      const child = Bun.spawn(argv, { stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' });

      onTestFinished(async () => {
        child.kill('SIGKILL');

        await child.exited;
      });

      return child;
    },
  };
}

test('it ends an earlier guest that is stopped, and leaves the new one running', async () => {
  const ctx = setupTest();
  const earlier = ctx.startGuest();
  const current = ctx.startGuest();

  earlier.kill('SIGSTOP');

  await removeProcesses(
    (processes) => collectLeftoverPIDs(processes, { pid: current.pid, desktopUIDs: [] }),
    systemClock,
  );

  await earlier.exited;

  expect({ earlier: earlier.signalCode, current: current.signalCode }).toStrictEqual({
    earlier: 'SIGKILL',
    current: null,
  });
});

test('it fails when a process does not end in time', async () => {
  const ctx = setupTest();

  // no process has this ID, so the kill meets nothing and the collected ID never goes away
  const settling = toSettledResult(removeProcesses(() => [2 ** 30], ctx.clock));

  await runClockUntil(ctx.clock, () => ctx.clock.now() >= 5000, { maxMs: 6000 });

  const settled = await settling;

  expect(settled).toStrictEqual({
    status: 'rejected',
    reason: new Error('these processes did not end: 1073741824'),
  });
});
