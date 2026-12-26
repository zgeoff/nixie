import { expect, test } from 'bun:test';
import { start } from '@zgeoff/testing/process';
import { waitForKill } from './wait-for-kill.ts';

test('it resolves once the process kills itself at the fault point', async () => {
  await using child = await start([
    'sh',
    '-c',
    'echo "killed at before-commit:garden.watered" >&2; kill -9 $$',
  ]);

  const [waited] = await Promise.allSettled([waitForKill(child, 'before-commit:garden.watered')]);

  expect(waited.status).toBe('fulfilled');
});

test.each([
  { ending: 'exits by itself', script: 'exit 3', code: 3 },
  { ending: 'exits 0 after it prints the kill', script: 'echo "killed at $0"', code: 0 },
  { ending: 'dies of a SIGKILL it did not send', script: 'kill -9 $$', code: 137 },
  {
    ending: 'kills itself at another fault point',
    script: 'echo "killed at $0.twice"; kill -9 $$',
    code: 137,
  },
])('it names the fault point when the process $ending', async (row) => {
  await using child = await start(['sh', '-c', row.script, 'before-commit:garden.watered']);

  const [waited] = await Promise.allSettled([waitForKill(child, 'before-commit:garden.watered')]);

  expect(waited).toMatchObject({
    status: 'rejected',
    reason: {
      message: expect.stringContaining(
        `nixie exited with ${String(row.code)}, and not by its kill at before-commit:garden.watered`,
      ),
    },
  });
});

test('it names the fault point when the process outlives it', async () => {
  await using child = await start(['sleep', '60']);

  const [waited] = await Promise.allSettled([
    waitForKill(child, 'before-commit:garden.watered', 100),
  ]);

  expect(waited).toMatchObject({
    status: 'rejected',
    reason: {
      message: expect.stringContaining('waiting for the kill at before-commit:garden.watered'),
    },
  });
});
