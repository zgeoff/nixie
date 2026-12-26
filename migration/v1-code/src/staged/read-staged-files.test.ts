import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import { createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import type { V1SourceFiles } from '@heynixie/v1-import/test-utils';
import { readV1CodeSource } from '../read-v1-code-source.ts';
import type { StagedFile } from '../types.ts';
import { readStagedFiles } from './read-staged-files.ts';

// A temp folder for a v1 source the general import reads, sealed and fingerprinted as v1 left it,
// and an import whose one feature importer reads the staged files back through readStagedFiles.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-code-staged-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const targetDir = join(folder, 'v2');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(targetDir);
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    folder,
    readThroughImport: async (files: V1SourceFiles) => {
      const read: Map<string, StagedFile>[] = [];

      const probe: FeatureImporter = {
        name: 'code',
        tables: ['code_files', 'code_file_sends'],
        check: () => Promise.resolve([]),
        run: async (source, target) => {
          const staged = await target.read((tx, log) =>
            readStagedFiles(tx, log, readV1CodeSource(source).files, target.eventIDOf),
          );

          read.push(new Map(staged));

          return {
            counts: {},
            accounted: {
              code_files: { kind: 'derived', reason: 'the test only reads the staged files' },
              code_file_sends: { kind: 'derived', reason: 'the test only reads the staged files' },
            },
            excluded: [],
          };
        },
        verify: () => Promise.resolve([]),
      };

      const outcome = await runImport(
        {
          sourceDir: files.sourceDir,
          keyFile: files.keyFile,
          fingerprintFile: files.fingerprintFile,
          targetPath: join(targetDir, 'nixie.db'),
          targetKeyFile,
          filesDir: files.filesDir,
        },
        [probe],
        createTestTarget(),
      );

      return { kind: outcome.kind, read: read.at(0) };
    },
  };
}

test('#readStagedFiles reads the bytes and the path of a v1 file from the history the import wrote', async () => {
  const ctx = setupTest();

  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    keptContent: JSON.stringify({
      result: {
        stdout: { text: 'pea', bytes: 40_000, truncated: true, file: 'p4r6t8w2ya' },
        files: [{ file: 'k3x9m2p7qa', path: 'out/beds.csv', bytes: 16 }],
      },
    }),
    extraSQL: [
      'create table tasks (task_id text primary key)',
      'create table code_files (file_id text primary key, thread text not null, sequence integer not null, position integer not null, bytes integer not null, media_type text not null)',
      'create table code_file_sends (sequence integer primary key, file_id text not null, thread text not null)',
      "insert into code_files values ('k3x9m2p7qa', 'conversation', 2, 0, 16, 'text/csv')",
      "insert into code_files values ('m8q2w4z1xb', 'conversation', 3, 0, 4, 'text/plain')",
    ],
  });

  const result = await ctx.readThroughImport(files);

  expect(result).toStrictEqual({
    kind: 'imported',
    read: new Map<string, StagedFile>([
      [
        'k3x9m2p7qa',
        {
          kind: 'present',
          content: new TextEncoder().encode('SYNTH-attachment'),
          path: 'out/beds.csv',
          stream: null,
        },
      ],
      ['m8q2w4z1xb', { kind: 'forgotten' }],
    ]),
  });
});

test('#readStagedFiles reads a v1 file whose key is gone with no forget behind it as lost', async () => {
  const ctx = setupTest();

  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: false,
    extraSQL: [
      'create table tasks (task_id text primary key)',
      'create table code_files (file_id text primary key, thread text not null, sequence integer not null, position integer not null, bytes integer not null, media_type text not null)',
      'create table code_file_sends (sequence integer primary key, file_id text not null, thread text not null)',
      "insert into code_files values ('m8q2w4z1xb', 'conversation', 3, 0, 4, 'text/plain')",
    ],
  });

  const result = await ctx.readThroughImport(files);

  expect(result).toStrictEqual({
    kind: 'imported',
    read: new Map<string, StagedFile>([['m8q2w4z1xb', { kind: 'lost' }]]),
  });
});
