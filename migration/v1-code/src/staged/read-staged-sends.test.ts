import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import type { FeatureImporter } from '@heynixie/v1-import/extension';
import { createTestTarget, createV1Source } from '@heynixie/v1-import/test-utils';
import type { V1SourceFiles } from '@heynixie/v1-import/test-utils';
import { readV1CodeSource } from '../read-v1-code-source.ts';
import type { StagedRecord } from '../types.ts';
import { readStagedSends } from './read-staged-sends.ts';

// A temp folder for a v1 source the general import reads, sealed and fingerprinted as v1 left it,
// and an import whose one feature importer reads the staged send records back through readStagedSends.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-code-sends-'));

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
      const read: Map<number, StagedRecord>[] = [];

      const probe: FeatureImporter = {
        name: 'code',
        tables: ['code_files', 'code_file_sends'],
        check: () => Promise.resolve([]),
        run: async (source, target) => {
          const staged = await target.read((tx, log) =>
            readStagedSends(tx, log, readV1CodeSource(source).sends, target.eventIDOf),
          );

          read.push(new Map(staged));

          return {
            counts: {},
            accounted: {
              code_files: { kind: 'derived', reason: 'the test only reads the staged sends' },
              code_file_sends: { kind: 'derived', reason: 'the test only reads the staged sends' },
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

test('#readStagedSends reads a kept send record as present and a forgotten one as forgotten, from the history the import wrote', async () => {
  const ctx = setupTest();

  const files = await createV1Source(ctx.folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
    extraSQL: [
      'create table tasks (task_id text primary key)',
      'create table code_files (file_id text primary key, thread text not null, sequence integer not null, position integer not null, bytes integer not null, media_type text not null)',
      'create table code_file_sends (sequence integer primary key, file_id text not null, thread text not null)',
      "insert into code_file_sends values (2, 'k3x9m2p7qa', 'conversation')",
      "insert into code_file_sends values (3, 'm8q2w4z1xb', 'conversation')",
    ],
  });

  const result = await ctx.readThroughImport(files);

  expect(result).toStrictEqual({
    kind: 'imported',
    read: new Map<number, StagedRecord>([
      [2, 'present'],
      [3, 'forgotten'],
    ]),
  });
});
