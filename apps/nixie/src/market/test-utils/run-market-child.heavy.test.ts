import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-market-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const spawn = (holdAt: string) => {
    const child = Bun.spawn(['bun', join(import.meta.dir, 'run-market-child.ts'), folder, holdAt], {
      stdout: 'pipe',
      stderr: 'inherit',
    });

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    readEffects: () =>
      readFileSync(join(folder, 'effects.txt'), 'utf8')
        .split('\n')
        .filter((line) => line !== ''),

    // Starts nixie, and kills it outright once it says it has reached the moment.
    killAt: async (moment: string) => {
      const child = spawn(moment);

      const read = await child.stdout.pipeThrough(new TextDecoderStream()).getReader().read();

      child.kill('SIGKILL');

      await child.exited;

      if (read.value?.trim() !== `at ${moment}`) {
        throw new Error(`nixie never reached ${moment}: ${read.value ?? 'it printed nothing'}`);
      }
    },

    // Starts nixie again and lets it finish, then returns what it kept.
    runToEnd: async () => {
      const printed = await new Response(spawn('').stdout).text();

      const kept: unknown = JSON.parse(printed.slice(printed.indexOf('{')));

      return kept;
    },
  };
}

test.each(['after-act', 'after-commit', 'ringing', 'staged'])(
  'it reads, pays, rings and paints once when nixie is killed at %s',
  async (moment) => {
    const ctx = setupTest();

    await ctx.killAt(moment);

    const kept = await ctx.runToEnd();

    expect({ kept, effects: ctx.readEffects() }).toStrictEqual({
      kept: {
        transcript: [
          'heard: go',
          'yard.fetch: {"kind":"done","value":"The page beans"}',
          'purse.pay: {"kind":"asked"}',
          'late pay: {"kind":"done","value":{"page":"Paid with [secret removed]"}}',
        ],
        cards: [],
        bells: 1,
        pictures: 1,
        storedFiles: 1,
      },
      effects: ['read', 'paid'],
    });
  },
);

test('it asks what became of a payment that a kill cut, and never pays again', async () => {
  const ctx = setupTest();

  await ctx.killAt('in-payment');

  const kept = await ctx.runToEnd();

  expect({ kept, effects: ctx.readEffects() }).toMatchObject({
    kept: { cards: ['purse.pay unknown-send'], bells: 1, pictures: 1, storedFiles: 1 },
    effects: ['read', 'paid'],
  });
});
