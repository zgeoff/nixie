import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNixieCommand } from './run-nixie-command.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-command-'));

  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const env = { NIXIE_DATA_PATH: join(folder, 'nixie.db'), NIXIE_ROOT_KEY_PATH: rootKeyPath };
  const lines: string[] = [];

  return {
    env,
    lines,
    run: (argv: readonly string[], stopRequested: Promise<void>) =>
      runNixieCommand({ argv, env, print: (line) => lines.push(line), stopRequested }),
    runMain: (argv: readonly string[]) =>
      Bun.spawn(['bun', join(import.meta.dir, 'main.ts'), ...argv], {
        env: { ...process.env, ...env },
        stdout: 'pipe',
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

test('it refuses a second install of the same store with exit code 1', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const code = await ctx.run(['install'], Promise.resolve());

  expect({ code, last: ctx.lines.at(-1) }).toStrictEqual({
    code: 1,
    last: expect.stringMatching(/^refused already-installed/u),
  });
});

test('it starts an installed store, stops on SIGTERM and exits 0', async () => {
  const ctx = setupTest();

  await ctx.run(['install'], Promise.resolve());

  const child = ctx.runMain(['start']);
  const reader = child.stdout.getReader();

  const first = await reader.read();

  child.kill('SIGTERM');

  const code = await child.exited;

  const rest = await new Response(
    new ReadableStream({
      pull: async (controller) => {
        const chunk = await reader.read();

        if (chunk.done) {
          controller.close();

          return;
        }

        controller.enqueue(chunk.value);
      },
    }),
  ).text();

  expect({ code, output: new TextDecoder().decode(first.value) + rest }).toStrictEqual({
    code: 0,
    output: expect.stringMatching(/^running [0-9a-f-]{36}\nstopped; closed .*store/u),
  });
});
