import { expect, test } from 'bun:test';
import { createScriptProcess } from '@heynixie/script-process';
import type { Script } from '@heynixie/script-replay';
import { systemClock } from '@zgeoff/std';
import { setupProcessSandboxes } from '../../test-utils/setup-process-sandboxes.ts';
import { readScriptGuest } from './read-script-guest.ts';

async function setupTest() {
  const guestScript = await readScriptGuest();

  const process = createScriptProcess({ image: 'guest:1', guestScript, clock: systemClock });
  const sandboxes = setupProcessSandboxes();
  const id = crypto.randomUUID();

  const guest = await sandboxes.create(
    id,
    { image: process.image, limits: process.limits, network: 'none' },
    process.answer,
  );

  await process.start({ ...guest, sandboxID: id });

  return {
    replay: (code: string) => {
      const script: Script = {
        code,
        functions: ['beds.read'],
        startedAtMs: 0,
        zone: 'UTC',
        seed: 'marrow',
      };

      return process.replay(script, [], new AbortController().signal);
    },
  };
}

test('it replays scripts side by side in the program of a sandbox', async () => {
  const ctx = await setupTest();

  const nexts = await Promise.all([
    ctx.replay('return 1 + 1'),
    ctx.replay('return nixie.beds.read({ bed: 2 })'),
    ctx.replay('throw new Error("dry")'),
  ]);

  expect(nexts).toStrictEqual([
    { kind: 'ended', end: { kind: 'returned', value: 2 } },
    {
      kind: 'wants',
      calls: [{ operation: 'beds.read', count: 1, input: { bed: 2 } }],
      end: null,
    },
    { kind: 'ended', end: { kind: 'threw', reason: 'Error: dry' } },
  ]);
});

test('it goes on after a script that never ends', async () => {
  const ctx = await setupTest();
  const late = await ctx.replay('while (true) {}');
  const next = await ctx.replay('return 1');

  expect({ late, next }).toStrictEqual({
    late: { kind: 'limit', limit: 'time' },
    next: { kind: 'ended', end: { kind: 'returned', value: 1 } },
  });
});
