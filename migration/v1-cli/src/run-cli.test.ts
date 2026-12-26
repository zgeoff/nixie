import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ImportSettings } from '@heynixie/v1-import';
import { createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import { runCLI } from './run-cli.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-cli-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
  });

  const targetDir = join(folder, 'v2');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(targetDir);
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  const settings: ImportSettings[] = [];
  const stdout: string[] = [];
  const stderr: string[] = [];

  return {
    targetDir,
    filesDir: files.filesDir,
    settings,
    stdout,
    stderr,
    args: [
      '--source',
      files.sourceDir,
      '--key-file',
      files.keyFile,
      '--fingerprint',
      files.fingerprintFile,
      '--target',
      join(targetDir, 'nixie.db'),
      '--target-key-file',
      targetKeyFile,
    ],
    run: (args: readonly string[], env: Readonly<Record<string, string>>) =>
      runCLI(
        args,
        env,
        {
          target: createTestTarget(),
          buildImporters: (given) => {
            settings.push(given);

            return [];
          },
        },
        {
          stdout: (text) => {
            stdout.push(text);
          },
          stderr: (text) => {
            stderr.push(text);
          },
        },
      ),
  };
}

test('it imports, prints the manifest as JSON and exits 0', async () => {
  const ctx = await setupTest();
  const exitCode = await ctx.run(ctx.args, { NIXIE_FILES_DIR: ctx.filesDir });

  const outcome: unknown = JSON.parse(ctx.stdout.join(''));

  expect({ exitCode, outcome }).toMatchObject({
    exitCode: 0,
    outcome: { kind: 'imported', manifest: { head: 5 } },
  });
});

test('it builds the importers for the source folder, and the owner zone and definitions folder the environment names', async () => {
  const ctx = await setupTest();

  await ctx.run(ctx.args, {
    NIXIE_FILES_DIR: ctx.filesDir,
    NIXIE_OWNER_ZONE: 'Pacific/Auckland',
    NIXIE_DEFINITIONS_DIR: '/synthetic/definitions',
  });

  expect(ctx.settings).toStrictEqual([
    {
      sourceDir: expect.stringContaining('v1-cli-'),
      ownerZone: 'Pacific/Auckland',
      definitionsDir: '/synthetic/definitions',
      v1ConfigFile: null,
    },
  ]);
});

test('it prints every refusal as JSON, exits 2 and writes nothing', async () => {
  const ctx = await setupTest();

  const args = ctx.args.with(3, join(ctx.targetDir, '..', 'missing-key'));

  const exitCode = await ctx.run(args, { NIXIE_FILES_DIR: ctx.filesDir });

  const outcome: unknown = JSON.parse(ctx.stdout.join(''));

  expect({ exitCode, outcome }).toMatchObject({
    exitCode: 2,
    outcome: { kind: 'refused' },
  });

  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it exits 64 without NIXIE_FILES_DIR, and imports nothing', async () => {
  const ctx = await setupTest();
  const exitCode = await ctx.run(ctx.args, {});

  expect({ exitCode, stdout: ctx.stdout, stderr: ctx.stderr.join('') }).toStrictEqual({
    exitCode: 64,
    stdout: [],
    stderr: expect.stringContaining('NIXIE_FILES_DIR must name the folder'),
  });

  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it exits 64 with the usage on stderr for a missing option, and imports nothing', async () => {
  const ctx = await setupTest();
  const exitCode = await ctx.run(ctx.args.slice(2), { NIXIE_FILES_DIR: ctx.filesDir });

  expect({ exitCode, stdout: ctx.stdout, stderr: ctx.stderr.join('') }).toStrictEqual({
    exitCode: 64,
    stdout: [],
    stderr: expect.stringContaining('usage: nixie-v1-import'),
  });
});
