import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { startNixieProcess } from '../nixie/start-nixie-process';
import { probeProcessGone } from '../process/probe-process-gone';
import { stopProcesses } from '../wait/stop-processes';

function setupTest() {
  return { entry: join(import.meta.dir, 'run-stub-nixie.ts') };
}

test('it answers now with the time of its clock', async () => {
  const ctx = setupTest();
  const nixie = startNixieProcess({ entry: ctx.entry, env: {}, clockMs: 1_000_000 });

  onTestFinished(() => nixie.kill());

  await nixie.ready;

  await expect(nixie.request('now', null)).resolves.toBe(1_000_000);
});

test('it holds a hold at stub.point with the work it names, and answers once released', async () => {
  const ctx = setupTest();

  const nixie = startNixieProcess({
    entry: ctx.entry,
    env: {},
    clockMs: 0,
    faultPoints: [{ point: 'stub.point' }],
  });

  onTestFinished(() => nixie.kill());

  await nixie.ready;

  const held = nixie.request('hold', 'work-1');

  const arrival = await nixie.waitForArrival('stub.point');

  nixie.release(arrival);

  expect(arrival.work).toStrictEqual({ kind: 'stub', id: 'work-1' });

  await expect(held).resolves.toBe('released');
});

test('it starts a child that keeps running and answers with its PID', async () => {
  const ctx = setupTest();
  const nixie = startNixieProcess({ entry: ctx.entry, env: {}, clockMs: 0 });

  onTestFinished(() => nixie.kill());

  await nixie.ready;

  const started = await nixie.request('startChild', null);

  const childPID = Number(started);

  onTestFinished(() => {
    stopProcesses([childPID]);
  });

  expect(probeProcessGone(childPID)).toBe(false);
});

test('it starts a work that an advance wakes and that never ends', async () => {
  const ctx = setupTest();
  const nixie = startNixieProcess({ entry: ctx.entry, env: {}, clockMs: 0 });

  onTestFinished(() => nixie.kill());

  await nixie.ready;

  await nixie.request('startStuckWork', 1000);

  await expect(
    nixie.request('advance', { durationMs: 1000, settle: true, settleTimeoutMs: 200 }),
  ).resolves.toStrictEqual({ settled: false });
});

test('it starts a poll whose work ends each time an advance wakes it', async () => {
  const ctx = setupTest();
  const nixie = startNixieProcess({ entry: ctx.entry, env: {}, clockMs: 0 });

  onTestFinished(() => nixie.kill());

  await nixie.ready;

  await nixie.request('startPoll', 1000);

  await expect(
    nixie.request('advance', { durationMs: 1000, settle: true, settleTimeoutMs: 200 }),
  ).resolves.toStrictEqual({ settled: true });
});

test('it exits with code 3 before it is ready when told to refuse', async () => {
  const ctx = setupTest();

  const nixie = startNixieProcess({
    entry: ctx.entry,
    env: { STUB_NIXIE_REFUSE: '1' },
    clockMs: 0,
  });

  onTestFinished(() => nixie.kill());

  const exit = await nixie.exited;

  expect(exit).toStrictEqual({ code: 3, signal: null });

  await expect(nixie.ready).rejects.toThrow('the stub refused to start');
});

test('it leaves a child that writes to its stderr after it exits when told to write late', async () => {
  const ctx = setupTest();

  const nixie = startNixieProcess({
    entry: ctx.entry,
    env: { STUB_NIXIE_REFUSE: '1', STUB_NIXIE_LATE_STDERR: '1' },
    clockMs: 0,
  });

  onTestFinished(() => nixie.kill());

  await nixie.exited;

  expect(nixie.readStderr()).toBe('the stub refused to start\nthe last words\n');
});
