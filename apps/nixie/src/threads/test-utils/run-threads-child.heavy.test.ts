import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-threads-'));
  const dataPath = join(folder, 'nixie.db');
  const effectsPath = join(folder, 'effects.txt');

  writeFileSync(effectsPath, '');

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const spawn = (operation: string, holdAt: string) => {
    const child = Bun.spawn(
      [
        'bun',
        join(import.meta.dir, 'run-threads-child.ts'),
        dataPath,
        effectsPath,
        operation,
        holdAt,
      ],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    readEffects: () =>
      readFileSync(effectsPath, 'utf8')
        .split('\n')
        .filter((line) => line !== ''),

    // Starts nixie, and kills it outright once it says it has reached the moment.
    killAt: async (operation: string, moment: string) => {
      const child = spawn(operation, moment);
      const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader();

      const read = await reader.read();

      child.kill('SIGKILL');

      await child.exited;

      if (read.value?.trim() !== `at ${moment}`) {
        throw new Error(`nixie never reached ${moment}: ${read.value ?? 'it printed nothing'}`);
      }
    },

    // Starts nixie again and lets it finish, then returns what it kept.
    runToEnd: async (operation: string) => {
      const printed = await new Response(spawn(operation, '').stdout).text();

      const kept: unknown = JSON.parse(printed.slice(printed.indexOf('{')));

      return kept;
    },
  };
}

test.each([
  { operation: 'yard.dig', moment: 'before-act', effects: ['dig'], value: 'dug' },
  { operation: 'yard.dig', moment: 'after-act', effects: ['dig'], value: 'dug' },
  { operation: 'yard.dig', moment: 'after-commit', effects: ['dig'], value: 'dug' },
  { operation: 'yard.fetch', moment: 'after-act', effects: ['fetch'], value: 'a page' },
  { operation: 'yard.fetch', moment: 'after-commit', effects: ['fetch'], value: 'a page' },

  // A page is safe to fetch again, so the send goes out twice, and the thread hears one answer.
  { operation: 'yard.fetch', moment: 'in-attempt', effects: ['fetch', 'fetch'], value: 'a page' },
])('it keeps one result of $operation when nixie is killed $moment', async (row) => {
  const operation = row.operation;
  const moment = row.moment;
  const ctx = setupTest();

  await ctx.killAt(operation, moment);

  const kept = await ctx.runToEnd(operation);

  expect({ kept, effects: ctx.readEffects() }).toStrictEqual({
    kept: {
      transcript: ['heard: go', '', `${operation}: {"kind":"done","value":"${row.value}"}`, 'ok'],
      sessions: [],
      held: 0,
    },
    effects: [...row.effects],
  });
});

test('it never digs again when nixie is killed in the prepare, and says that part may have happened', async () => {
  const ctx = setupTest();

  await ctx.killAt('yard.dig', 'in-prepare');

  const kept = await ctx.runToEnd('yard.dig');

  expect({ kept, effects: ctx.readEffects() }).toStrictEqual({
    kept: {
      transcript: [
        'heard: go',
        '',
        'yard.dig: {"kind":"failed","reason":"This call was interrupted, and nixie does not know whether it ran. Check before you call."}',
        'ok',
      ],
      sessions: [],
      held: 0,
    },
    effects: ['dig'],
  });
});

test.each(['in-attempt', 'after-act', 'after-commit'])(
  'it starts one outside session when nixie is killed %s, with one commit a step',
  async (moment) => {
    const ctx = setupTest();

    await ctx.killAt('crew.spawn', moment);

    const kept = await ctx.runToEnd('crew.spawn');

    // The service tells a repeat by its key, so one key is one session.
    expect({ kept, keys: new Set(ctx.readEffects()).size }).toStrictEqual({
      kept: { transcript: [], sessions: ['session-1'], held: 0 },
      keys: 1,
    });
  },
);

test('it runs a step again that was killed after it heard a late result, before its first commit', async () => {
  const ctx = setupTest();

  await ctx.killAt('bench', 'asked');
  await ctx.killAt('bench', 'after-act');

  const kept = await ctx.runToEnd('bench');

  expect({ kept, effects: ctx.readEffects() }).toStrictEqual({
    kept: {
      transcript: [
        'yard.plant: {"kind":"asked"}',
        'yard.plant: {"kind":"done","value":"planted peas"}',
      ],
      sessions: [],
      held: 0,
    },
    effects: ['plant'],
  });
});

test('it runs a step again that was killed after it heard a late result, before it kept the result', async () => {
  const ctx = setupTest();

  await ctx.killAt('yard.plant', 'after-act');
  await ctx.killAt('yard.plant', 'after-heard');

  const kept = await ctx.runToEnd('yard.plant');

  expect({ kept, effects: ctx.readEffects() }).toStrictEqual({
    kept: {
      transcript: ['heard: go', '', 'yard.plant: {"kind":"done","value":"planted peas"}', 'ok'],
      sessions: [],
      held: 0,
    },
    effects: ['plant'],
  });
});
