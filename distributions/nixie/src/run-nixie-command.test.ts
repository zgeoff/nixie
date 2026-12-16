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
    run: (
      argv: readonly string[],
      stopRequested: Promise<void>,
      extraEnv: Readonly<Record<string, string>> = {},
    ) =>
      runNixieCommand({
        argv,
        env: { ...env, ...extraEnv },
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

  const code = await ctx.run(['start'], Promise.resolve(), {
    NIXIE_MODEL_API: 'anthropic-messages',
  });

  expect({ code, lines: ctx.lines }).toStrictEqual({
    code: 1,
    lines: [
      "refused model: this build can't run a model, because it has no sandbox for the model's guest; unset NIXIE_MODEL_API to start nixie without a model",
    ],
  });
});

test('it installs with a model set, since install runs no model', async () => {
  const ctx = setupTest();

  const code = await ctx.run(['install'], Promise.resolve(), {
    NIXIE_MODEL_API: 'anthropic-messages',
  });

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 0,
    last: expect.stringMatching(/^installed /u),
  });
});

test('it starts with an empty NIXIE_ENCODER_DIR as if it were unset', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['start'], Promise.resolve(), { NIXIE_ENCODER_DIR: '' });

  expect({ code, lines: ctx.lines.slice(1) }).toStrictEqual({
    code: 0,
    lines: [expect.stringMatching(/^running /u), expect.stringMatching(/^stopped; closed /u)],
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
