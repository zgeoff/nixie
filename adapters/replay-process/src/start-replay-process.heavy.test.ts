import { expect, onTestFinished, test } from 'bun:test';
import { startReplayProcess } from './start-replay-process.ts';

function setupTest(killedAfterMs?: number) {
  const started = startReplayProcess(killedAfterMs);

  onTestFinished(() => started.stop());

  const script = { operations: ['beds.read'], atMs: 1_766_000_000_000, zone: 'UTC' };

  return { run: (code: string) => started.replay({ ...script, code }, []) };
}

test('it replays several scripts that come at once', async () => {
  const ctx = setupTest();

  const all = await Promise.all([ctx.run('return 1'), ctx.run('return nixie.beds.read()')]);

  expect(all).toStrictEqual([
    { kind: 'wants', wants: [], end: { kind: 'returned', value: 1 } },
    { kind: 'wants', wants: [{ operation: 'beds.read', count: 1, input: '{}' }], end: null },
  ]);
});

test('it leaves nixie free while a script never yields, and runs the next one', async () => {
  const ctx = setupTest();
  const ticks = { count: 0 };

  const timer = setInterval(() => {
    ticks.count += 1;
  }, 10);

  onTestFinished(() => {
    clearInterval(timer);
  });

  const stuck = await ctx.run('while (true) {}');
  const after = await ctx.run('return 1');

  expect(stuck).toStrictEqual({ kind: 'limit', limit: 'time' });
  expect(ticks.count).toBeGreaterThan(20);
  expect(after).toMatchObject({ end: { value: 1 } });
});

test('it kills a process that is late, whatever it does, and starts another', async () => {
  // Sooner than the engine's own limit, as for a script that the engine can't stop.
  const ctx = setupTest(300);

  const late = await ctx.run('while (true) {}');
  const after = await ctx.run('return 1');

  expect(late).toStrictEqual({ kind: 'limit', limit: 'time' });
  expect(after).toMatchObject({ end: { value: 1 } });
});
