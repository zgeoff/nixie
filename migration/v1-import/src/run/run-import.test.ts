import { expect, onTestFinished, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StagedStore } from '../extension/types.ts';
import { readFileSHA256 } from '../source/read-file-sha256.ts';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { createTestTarget } from '../test-utils/create-test-target.ts';
import { createV1Source } from '../test-utils/create-v1-source.ts';
import type { V1SourceOptions } from '../test-utils/create-v1-source.ts';
import { runImport } from './run-import.ts';

async function setupTest(
  withErasure: boolean,
  importKeyText: string,
  sourceOverrides: Partial<V1SourceOptions> = {},
) {
  const folder = mkdtempSync(join(tmpdir(), 'v1-import-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = await createV1Source(folder, {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure,
    ...sourceOverrides,
  });

  const targetDir = join(folder, 'v2');
  const keyFile = join(folder, 'import.key');
  const targetKeyFile = join(folder, 'root.key');

  mkdirSync(targetDir);
  writeFileSync(keyFile, importKeyText, { mode: 0o600 });
  writeFileSync(targetKeyFile, new Uint8Array(32).fill(3), { mode: 0o600 });

  return {
    folder,
    sourceDir: files.sourceDir,
    targetDir,
    options: {
      sourceDir: files.sourceDir,
      keyFile,
      fingerprintFile: files.fingerprintFile,
      targetPath: join(targetDir, 'nixie.db'),
      targetKeyFile,
    },
  };
}

test('it imports readable, erased and attached v1 records into a new v2 file and leaves the source unchanged', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));
  const before = await readFileSHA256(join(ctx.sourceDir, 'nixie.db'));
  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'imported',
    head: 5,
    counts: { 'history.events': 5, 'history.erased': 1 },
    excluded: [],
  });

  expect(readdirSync(ctx.targetDir).toSorted()).toStrictEqual(['nixie.db', 'nixie.db-lock']);

  const after = await readFileSHA256(join(ctx.sourceDir, 'nixie.db'));

  expect(after).toBe(before);
});

test('it refuses a removed key that no finished erasure explains, and writes nothing', async () => {
  const ctx = await setupTest(false, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));
  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'key-lost' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses a deployment key that opens no record, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(8)).toString('base64'));
  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'key-wrong' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses a source that changed after the fingerprint was taken, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  writeFileSync(
    ctx.options.fingerprintFile,
    `${'0'.repeat(64)}  nixie.db\n${'0'.repeat(64)}  keys.db\n`,
  );

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'fingerprint-mismatch' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses a feature importer check and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const refusing = {
    name: 'synthetic',
    tables: [],
    check: () =>
      Promise.resolve([{ code: 'synthetic-refusal', detail: 'the synthetic importer refuses' }]),
    run: () => Promise.reject(new Error('run must not be called after a refusal')),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [refusing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'synthetic-refusal' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it imports when a feature importer erases a readable record and reports it', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const erasing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source: unknown, target: StagedStore) => {
      target.transaction((sql, log) =>
        log.erase(
          sql,
          { eventID: target.eventIDOf(2) },
          { actorID: target.actors.systemID, atMs: 1_900_000_000_000 },
        ),
      );

      return Promise.resolve({ counts: {}, excluded: [], erasedHistory: [2] });
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [erasing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'imported', head: 5 });
});

test('it refuses through verify when a feature importer erases a readable record it does not report', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const erasing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source: unknown, target: StagedStore) => {
      target.transaction((sql, log) =>
        log.erase(
          sql,
          { eventID: target.eventIDOf(2) },
          { actorID: target.actors.systemID, atMs: 1_900_000_000_000 },
        ),
      );

      return Promise.resolve({ counts: {}, excluded: [] });
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [erasing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'verify-failed' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it imports a source that v1 left in write-ahead-log mode after a clean stop', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    journalMode: 'wal',
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'imported' });
});

test('it refuses content that opens with its key but is not v1 content as damage, not a wrong key', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    keptContent: 'SYNTH-not-json',
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'source-damaged' });
  expect(JSON.stringify(outcome)).not.toContain('SYNTH-not-json');
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses an unsupported schema version before it finds the other database unreadable', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    schemaVersion: 131,
    keysBytes: new TextEncoder().encode('SYNTH-not-a-database'),
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'schema-unsupported' });
});

test('it refuses a source journal that is a dangling link', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  symlinkSync(join(ctx.folder, 'missing'), join(ctx.sourceDir, 'nixie.db-journal'));

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'source-incomplete' });
});

test('it refuses to write when a link replaces the target folder after the checks', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const elsewhere = join(ctx.folder, 'elsewhere');

  const swapping = {
    name: 'synthetic',
    tables: [],
    check: () => {
      mkdirSync(elsewhere);
      renameSync(ctx.targetDir, join(ctx.folder, 'v2-moved'));
      symlinkSync(elsewhere, ctx.targetDir);

      return Promise.resolve([]);
    },
    run: () => Promise.resolve({ counts: {}, excluded: [] }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [swapping], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'staging-failed' });
  expect(readdirSync(elsewhere)).toStrictEqual([]);
});

test('it refuses a target file that appears after the checks, and leaves that file as it was', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const racing = {
    name: 'synthetic',
    tables: [],
    check: () => {
      writeFileSync(ctx.options.targetPath, 'SYNTH-other-file');

      return Promise.resolve([]);
    },
    run: () => Promise.resolve({ counts: {}, excluded: [] }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [racing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'target-exists' });

  expect(outcome).toMatchObject({
    detail: expect.stringContaining('Check it before anything else'),
  });

  expect(readFileSync(ctx.options.targetPath, 'utf8')).toBe('SYNTH-other-file');
  expect(readdirSync(ctx.targetDir)).toStrictEqual(['nixie.db']);
});

test('it refuses a keys.db that still holds the key of a record v1 forgot, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    keepForgottenKey: true,
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'key-contradicted' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses an empty keys.db as damage', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    keysBytes: new Uint8Array(),
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'source-damaged' });
});

test('it leaves a folder that another process put beside the target after the checks', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const foreign = `${ctx.options.targetPath}-lock`;
  const target = createTestTarget();

  const racing = {
    ...target,
    openKeyRing: (path: string) => {
      mkdirSync(foreign);
      writeFileSync(join(foreign, 'other-job'), 'SYNTH-other');

      return target.openKeyRing(path);
    },
  };

  const outcome = await runImport(ctx.options, [], racing);

  expect(outcome).toMatchObject({ kind: 'refused' });
  expect(readFileSync(join(foreign, 'other-job'), 'utf8')).toBe('SYNTH-other');
  expect(readdirSync(ctx.targetDir)).toStrictEqual(['nixie.db-lock']);
});

test('it refuses before activation when the source write-ahead log gains writes during the import', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const writing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [] }),
    verify: () => {
      writeFileSync(join(ctx.sourceDir, 'nixie.db-wal'), new Uint8Array(4096).fill(1));

      return Promise.resolve([]);
    },
  };

  const outcome = await runImport(ctx.options, [writing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'fingerprint-mismatch' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it imports a record with no key that v1 forgot as erased, and keeps its text out of every file', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraRecords: [
      buildV1Record({ sequence: 6, kind: 'owner_message', payload: '{"text":"SYNTH-gamma"}' }),
      buildV1Record({ sequence: 7, kind: 'record.forgotten', payload: '{"recordSequence":6}' }),
    ],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'imported', counts: { 'history.erased': 2 } });

  for (const name of readdirSync(ctx.targetDir)) {
    expect(readFileSync(join(ctx.targetDir, name)).includes('SYNTH-gamma')).toBe(false);
  }
});

test('it refuses a v1 payload with a number too large for JSON before it creates the target', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraRecords: [buildV1Record({ sequence: 6, payload: '{"n":1e400}' })],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'source-damaged' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});
