import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNixieCommand } from './run-nixie-command.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const env = { NIXIE_DATA_PATH: join(folder, 'nixie.db'), NIXIE_ROOT_KEY_PATH: rootKeyPath };
  const lines: string[] = [];

  return {
    env,
    lines,
    run: (argv: readonly string[], stopRequested: Promise<void>) =>
      runNixieCommand({
        argv,
        env,
        print: (line) => {
          lines.push(line);
        },
        stopRequested,
      }),
  };
}

test('it refuses a command it does not know with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['serve'], Promise.resolve());

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: ['usage: nixie install | nixie start, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set'],
  });
});

test('it refuses a known command followed by another argument with the usage line and exit code 2', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install', '--help'], Promise.resolve());

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 2,
    lines: ['usage: nixie install | nixie start, with NIXIE_DATA_PATH and NIXIE_ROOT_KEY_PATH set'],
  });
});

test('it refuses to start with a model set, since this build has no sandbox for its guest', async () => {
  const ctx = setupTest();

  const code = await runNixieCommand({
    argv: ['start'],
    env: { ...ctx.env, NIXIE_MODEL_API: 'anthropic-messages' },
    print: (line) => {
      ctx.lines.push(line);
    },
    stopRequested: Promise.resolve(),
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      'refused model: this build has no sandbox to run the model guest in; unset NIXIE_MODEL_API to run without a model',
    ],
  });
});

test('it refuses a second install of the same store with exit code 1', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['install'], Promise.resolve());

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    last: expect.stringMatching(/^refused check: a file is already at /u),
  });
});
