import { expect, onTestFinished, test } from 'bun:test';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalKeyRing } from '@heynixie/events';
import { readInstallation } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import type { ConversionSession, StagedStore, V1Source } from '../extension/types.ts';
import { readFileSHA256 } from '../source/read-file-sha256.ts';
import { buildV1Record } from '../test-utils/build-v1-record.ts';
import { createKernelTestTarget } from '../test-utils/create-kernel-test-target.ts';
import { createNoFiles } from '../test-utils/create-no-files.ts';
import { createTestTarget } from '../test-utils/create-test-target.ts';
import { createV1Source } from '../test-utils/create-v1-source.ts';
import type { V1SourceOptions } from '../test-utils/create-v1-source.ts';
import { openTargetStore } from '../test-utils/open-target-store.ts';
import { waitForStopped } from '../test-utils/wait-for-stopped.ts';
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

  const options = {
    sourceDir: files.sourceDir,
    keyFile,
    fingerprintFile: files.fingerprintFile,
    targetPath: join(targetDir, 'nixie.db'),
    targetKeyFile,
    filesDir: files.filesDir,
  };

  // The temp folder of an import that runs in its own process.
  const childTmp = join(folder, 'tmp');

  mkdirSync(childTmp);

  // Runs the import in its own process until it stops itself at the point, and kills it there.
  const killAt = async (point: string) => {
    const child = Bun.spawn(
      ['bun', join(import.meta.dir, '../test-utils/run-import-child.ts'), JSON.stringify(options)],
      {
        env: { ...process.env, V1_IMPORT_STOP_AT: point, TMPDIR: childTmp },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    await waitForStopped(child.pid);

    child.kill('SIGKILL');

    await child.exited;
  };

  const openLeft = async () => {
    const opened = await openTargetStore(options.targetPath);

    if (opened.kind !== 'opened') {
      throw new Error(`the store the import left did not open: ${opened.detail}`);
    }

    onTestFinished(async () => {
      await opened.store.close();
    });

    return opened.store;
  };

  const keyRing = openLocalKeyRing(new Uint8Array(32).fill(3));

  // Opens what a killed import left as nixie start would, reads its installation, and starts it,
  // stopping a host that starts.
  const startLeft = async () => {
    const store = await openLeft();
    const installation = await readInstallation(store);

    const started = await createKernelTestTarget().startImported(
      { ...store, close: () => Promise.resolve() },
      keyRing,
    );

    if (started.kind === 'started') {
      await started.host.stop({ graceMs: 0 });
    }

    return { state: installation?.state ?? null, start: started.kind };
  };

  // Creates an installation over what a killed import left, as a fresh install would.
  const createLeft = async () => {
    const store = await openLeft();

    const created = await createKernelTestTarget().target.create({
      store: { ...store, close: () => Promise.resolve() },
      keyRing,
      actors: [],
      files: createNoFiles(),
      writeHistory: () => Promise.reject(new Error('an import ran on a store that was not empty')),
      writeDefinitions: () =>
        Promise.reject(new Error('an import ran on a store that was not empty')),
    });

    const installation = await readInstallation(store);

    return { state: installation?.state ?? null, create: created.kind };
  };

  return {
    folder,
    sourceDir: files.sourceDir,
    targetDir,
    options,
    childTmp,
    killAt,
    startLeft,
    createLeft,
  };
}

test('it imports readable, erased and attached v1 records into a new v2 file and leaves the source unchanged', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));
  const before = await readFileSHA256(join(ctx.sourceDir, 'nixie.db'));
  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      head: 5,
      counts: { 'history.events': 5, 'history.erased': 1 },
      excluded: [],
      accounts: [],
    },
  });

  expect(readdirSync(ctx.targetDir).toSorted()).toStrictEqual(['nixie.db', 'nixie.db-lock']);

  const after = await readFileSHA256(join(ctx.sourceDir, 'nixie.db'));

  expect(after).toBe(before);
});

test('it writes the files of an importer into the files folder', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const saving = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: async (_source: unknown, target: StagedStore) => {
      await target.files.write('peas', new Uint8Array([1]));

      return { counts: {}, excluded: [], accounted: {} };
    },
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [saving], createTestTarget());

  expect({ kind: outcome.kind, files: readdirSync(ctx.options.filesDir) }).toStrictEqual({
    kind: 'imported',
    files: ['peas'],
  });
});

test('it removes the files it wrote, and the folder it made for them, when it refuses', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const refusing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: async (_source: unknown, target: StagedStore) => {
      await target.files.write('peas', new Uint8Array([1]));

      return { counts: {}, excluded: [], accounted: {} };
    },
    verify: () => Promise.resolve([{ what: 'peas', detail: 'the bytes differ' }]),
  };

  const outcome = await runImport(ctx.options, [refusing], createTestTarget());

  expect({ outcome, hasFolder: existsSync(ctx.options.filesDir) }).toMatchObject({
    outcome: { kind: 'refused', code: 'verify-failed' },
    hasFolder: false,
  });
});

test('it refuses a second import into the same files folder before the first writes a file', async () => {
  const key = Buffer.from(new Uint8Array(32).fill(7)).toString('base64');

  const first = await setupTest(true, key);
  const second = await setupTest(true, key);

  const target = createTestTarget();
  const outcomes: string[] = [];

  const outcome = await runImport(first.options, [], {
    ...target,
    openStore: async (path) => {
      const options = { ...second.options, filesDir: first.options.filesDir };

      const other = await runImport(options, [], createTestTarget());

      const result = other.kind === 'refused' ? other.code : other.kind;

      outcomes.push(result);

      return target.openStore(path);
    },
  });

  expect({
    results: [outcome.kind, ...outcomes],
    hasFolder: existsSync(first.options.filesDir),
  }).toStrictEqual({
    results: ['imported', 'files-folder'],
    hasFolder: false,
  });
});

test('it refuses a files folder that holds a file, and leaves the file', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  mkdirSync(ctx.options.filesDir);
  writeFileSync(join(ctx.options.filesDir, 'other-job'), 'SYNTH-other');

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect({
    outcome,
    files: readdirSync(ctx.options.filesDir),
    target: readdirSync(ctx.targetDir),
  }).toMatchObject({
    outcome: { kind: 'refused', code: 'files-folder' },
    files: ['other-job'],
    target: [],
  });
});

test.each([
  [
    'a link that leads nowhere',
    (path: string) => {
      symlinkSync(join(path, 'gone'), path);
    },
  ],
  [
    'a file',
    (path: string) => {
      writeFileSync(path, 'SYNTH-other');
    },
  ],
])('it refuses a files folder that is %s', async (_, seed) => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  seed(ctx.options.filesDir);

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'files-folder' });
});

test('it refuses a files folder that the distribution refuses, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const target = {
    ...createTestTarget(),
    openFiles: () => ({ kind: 'refused' as const, detail: 'the folder holds the root key' }),
  };

  const outcome = await runImport(ctx.options, [], target);

  expect({ outcome, target: readdirSync(ctx.targetDir) }).toMatchObject({
    outcome: { kind: 'refused', code: 'files-folder', detail: 'the folder holds the root key' },
    target: [],
  });
});

test('it imports a record whose key is gone with no erasure behind it as erased, lists it apart from erasures, and keeps a record that cites it', async () => {
  const ctx = await setupTest(false, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraRecords: [buildV1Record({ sequence: 4, kind: 'model.reply', parent: 3 })],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      counts: { 'history.events': 4, 'history.erased': 0, 'history.key-missing': 1 },
      history: { missingKeys: [{ sequence: 3, kind: 'owner_message' }], unrecognisedKinds: [] },
    },
  });
});

test("it refuses a keys.db that holds none of the install's keys, and writes nothing", async () => {
  const ctx = await setupTest(false, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    dropKeptKey: true,
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'key-lost' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it imports a well-formed record kind no v1 release registers as unrecognised history, and lists it', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraRecords: [buildV1Record({ sequence: 6, kind: 'synthetic.later_kind' })],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      counts: { 'history.unrecognised': 1 },
      history: { unrecognisedKinds: [{ sequence: 6, kind: 'synthetic.later_kind' }] },
    },
  });
});

test("it imports a record that v1's newest schema emptied as a known kind of history, in its place", async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraRecords: [
      buildV1Record({ sequence: 6, kind: 'record.purged', thread: null, payload: '{}' }),
      buildV1Record({ sequence: 7, kind: 'model.reply', parent: 6 }),
    ],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  invariant(outcome.kind === 'imported', () => JSON.stringify(outcome));

  expect({ counts: outcome.manifest.counts, history: outcome.manifest.history }).toStrictEqual({
    counts: {
      'history.events': 7,
      'history.erased': 1,
      'history.key-missing': 0,
      'history.unrecognised': 0,
    },
    history: { missingKeys: [], unrecognisedKinds: [] },
  });
});

test('it refuses a record kind that is not a dotted lower-case name as damage, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraRecords: [buildV1Record({ sequence: 6, kind: 'Not A Kind' })],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'kind-unsupported' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it stores the copies reference a feature importer gives on the history event of that v1 record', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const stored: unknown[] = [];

  const citing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    historyReferences: () =>
      Promise.resolve(
        new Map([
          [2, [{ role: 'copies', target: { type: 'reminders.reminder', id: 'reminder-1' } }]],
        ]),
      ),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    verify: async (_source: unknown, target: StagedStore) => {
      const envelope = await target.read((tx, log) => log.readEnvelope(tx, target.eventIDOf(2)));

      stored.push(envelope?.references);

      return [];
    },
  };

  const outcome = await runImport(ctx.options, [citing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'imported' });

  expect(stored).toStrictEqual([
    [{ role: 'copies', target: { type: 'reminders.reminder', id: 'reminder-1' } }],
  ]);
});

test('it refuses a history reference for a sequence v1 never wrote', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const citing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    historyReferences: () =>
      Promise.resolve(
        new Map([[99, [{ role: 'copies', target: { type: 'synthetic.thing', id: 'thing-1' } }]]]),
      ),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [citing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'staging-failed' });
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

test('it refuses through verify when a feature importer erases a readable record', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const erasing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: async (_source: unknown, target: StagedStore) => {
      await target.write((tx, log) =>
        log.erase(
          tx,
          { eventID: target.eventIDOf(2) },
          { actorID: target.actors.systemID, atMs: 1_900_000_000_000 },
        ),
      );

      return { counts: {}, excluded: [], accounted: {} };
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
    schemaVersion: 132,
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
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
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
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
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

test('it lets only one of two imports from one source run, refusing the other source-running', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const outcomes = await Promise.all([
    runImport(ctx.options, [], createTestTarget()),
    runImport(
      { ...ctx.options, targetPath: `${ctx.options.targetPath}.second` },
      [],
      createTestTarget(),
    ),
  ]);

  expect(
    outcomes
      .map((outcome) => (outcome.kind === 'refused' ? outcome.code : outcome.kind))
      .toSorted(),
  ).toStrictEqual(['imported', 'source-running']);
});

test('it lets only one of two imports into one target finish, refusing the other target-exists', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const second = await createV1Source(mkdtempSync(join(ctx.folder, 'second-')), {
    deploymentKeyText: Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
    withErasure: true,
  });

  const outcomes = await Promise.all([
    runImport(ctx.options, [], createTestTarget()),
    runImport({ ...ctx.options, ...second }, [], createTestTarget()),
  ]);

  expect(
    outcomes
      .map((outcome) => (outcome.kind === 'refused' ? outcome.code : outcome.kind))
      .toSorted(),
  ).toStrictEqual(['imported', 'target-exists']);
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

test.each([
  {
    change: 'write-ahead log gains writes',
    file: 'nixie.db-wal',
    bytes: new Uint8Array(4096).fill(1),
  },
  {
    change: 'key database grows',
    file: 'keys.db',
    bytes: new TextEncoder().encode('SYNTHETIC-CHANGE'),
  },
])('it refuses before activation when the source $change during the import', async (row) => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const writing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    verify: () => {
      appendFileSync(join(ctx.sourceDir, row.file), row.bytes);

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

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: { counts: { 'history.erased': 2 } },
  });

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

test('it stages one owner and one assistant with random IDs, and lists the same actors in the manifest it activates', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const target = createTestTarget();

  const outcome = await runImport(ctx.options, [], target);

  expect(target.staged).toStrictEqual([
    {
      actors: [
        { role: 'owner', id: expect.stringMatching(/^[0-9a-f-]{36}$/u), label: 'Owner' },
        { role: 'assistant', id: expect.stringMatching(/^[0-9a-f-]{36}$/u), label: 'Assistant' },
      ],
      activated: {
        sourceFingerprint: expect.stringMatching(/^nixie\.db:[0-9a-f]{64},keys\.db:[0-9a-f]{64}$/u),
        manifest: expect.objectContaining({ actors: target.staged[0]?.actors }),
      },
    },
  ]);

  expect(outcome).toMatchObject({ manifest: { actors: target.staged[0]?.actors } });
});

test('it lists every table of the source in the manifest with its class and rows', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));
  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({
    manifest: {
      tables: expect.arrayContaining([
        { table: 'records', rows: 5, class: 'imported', importer: 'history' },
        { table: 'record_attachments', rows: 1, class: 'imported', importer: 'history' },
      ]),
    },
  });
});

test('it imports the attachments of an added sealed record with the record', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraSealedRecords: [
      {
        record: buildV1Record({ sequence: 6, kind: 'tool_result', thread: 'gardenrun1' }),
        keyID: '3c9d1e44-7b2a-4f60-9e15-a8d2c6f0b731',
        content: '{"result":"SYNTH-files"}',
        attachments: [
          new TextEncoder().encode('SYNTH-file-one'),
          new TextEncoder().encode('SYNTH-file-two'),
        ],
      },
    ],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      tables: expect.arrayContaining([
        { table: 'record_attachments', rows: 3, class: 'imported', importer: 'history' },
      ]),
    },
  });
});

test('it converts definitions after every importer ran and before verify, and lists applied, pending and unrepresentable items in the manifest', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const steps: string[] = [];

  const target = createTestTarget({
    answer: (act) =>
      act.role === 'owner'
        ? { kind: 'done', value: null }
        : { kind: 'asked', questionShortID: 'q1a2b' },
  });

  const converting = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => {
      steps.push('run');

      return Promise.resolve({ counts: {}, excluded: [], accounted: {} });
    },
    convert: async (_source: unknown, session: ConversionSession) => {
      steps.push('convert');

      const narrow = await session.act('owner', 'synthetic.change', { id: 'rule-1' });
      const wide = await session.act('assistant', 'synthetic.change', { id: 'rule-2' });

      return {
        applied: [{ what: 'v1 rule rule-1', detail: narrow.kind }],
        pending: [{ what: 'v1 rule rule-2', detail: wide.kind }],
        unrepresentable: [{ what: 'v1 rule rule-3', detail: 'v2 has no condition on a moment' }],
      };
    },
    verify: () => {
      steps.push('verify');

      return Promise.resolve([]);
    },
  };

  const outcome = await runImport(ctx.options, [converting], target);

  expect({ steps, acts: target.acts }).toStrictEqual({
    steps: ['run', 'convert', 'verify'],
    acts: [
      { role: 'owner', operation: 'synthetic.change', input: { id: 'rule-1' } },
      { role: 'assistant', operation: 'synthetic.change', input: { id: 'rule-2' } },
    ],
  });

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      conversions: {
        synthetic: {
          applied: [{ what: 'v1 rule rule-1', detail: 'done' }],
          pending: [{ what: 'v1 rule rule-2', detail: 'asked' }],
          unrepresentable: [{ what: 'v1 rule rule-3', detail: 'v2 has no condition on a moment' }],
        },
      },
    },
  });
});

test('it refuses a converter refusal and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const refusing = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    convert: () =>
      Promise.resolve({
        applied: [],
        pending: [],
        unrepresentable: [],
        refusals: [{ code: 'synthetic-unconverted', detail: 'a v1 deny could not be kept' }],
      }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [refusing], createTestTarget());

  expect(outcome).toMatchObject({ kind: 'refused', code: 'synthetic-unconverted' });
  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses when the conversion window cannot open, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const converting = {
    name: 'synthetic',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    convert: () => Promise.resolve({ applied: [], pending: [], unrepresentable: [] }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(
    ctx.options,
    [converting],
    createTestTarget({ refuseConversion: 'the conversion host did not start' }),
  );

  expect(outcome).toMatchObject({
    kind: 'refused',
    code: 'staging-failed',
    detail: expect.stringContaining('the conversion host did not start'),
  });

  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test('it refuses when activation is refused, and leaves no target', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const outcome = await runImport(
    ctx.options,
    [],
    createTestTarget({ refuseActivation: 'the store is no longer staged' }),
  );

  expect(outcome).toMatchObject({
    kind: 'refused',
    code: 'staging-failed',
    detail: expect.stringContaining('the store is no longer staged'),
  });

  expect(readdirSync(ctx.targetDir)).toStrictEqual([]);
});

test.each([
  [
    'a record key a finished v1 erasure removed as missing',
    true,
    '0b5e8c27-3d41-4f7a-8e2c-91a4d6b3f058',
    'missing',
  ],
  [
    'a record key gone with no erasure behind it as lost',
    false,
    '0b5e8c27-3d41-4f7a-8e2c-91a4d6b3f058',
    'lost',
  ],
  ['a gone key no record names as absent', true, 'c4d2e8a1-7b3f-4e9a-b1c6-5f0a2d8e3b74', 'absent'],
])('it opens a feature value under %s', async (_case, withErasure, keyID, expected) => {
  const ctx = await setupTest(
    withErasure,
    Buffer.from(new Uint8Array(32).fill(7)).toString('base64'),
  );

  const opened: unknown[] = [];

  const reading = {
    name: 'synthetic',
    tables: [],
    check: async (source: V1Source) => {
      const value = await source.openSealed(keyID, new Uint8Array([1, 2, 3]), 'synthetic');

      opened.push(value.kind);

      return [];
    },
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    verify: () => Promise.resolve([]),
  };

  await runImport(ctx.options, [reading], createTestTarget());

  expect(opened).toStrictEqual([expected]);
});

test.each([
  [
    'refuses rows-unaccounted when the importer omits one row',
    2,
    { kind: 'refused', code: 'rows-unaccounted' },
  ],
  ['imports when the importer accounts for every row', 3, { kind: 'imported' }],
])('it %s of a table it claims', async (_case, imported, expected) => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraSQL: [
      'CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY)',
      "INSERT INTO notebook_notes VALUES ('note-1'), ('note-2'), ('note-3')",
    ],
  });

  const notebook = {
    name: 'notebook',
    tables: ['notebook_notes'],
    check: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: {
          notebook_notes: {
            kind: 'rows' as const,
            imported,
            skipped: 0,
            pending: 0,
            unrepresentable: 0,
          },
        },
      }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [notebook], createTestTarget());

  expect(outcome).toMatchObject(expected);
});

test.each([
  [
    'refuses rows-unaccounted when the sharer calls the table derived over an omitted row',
    { kind: 'derived' as const, reason: 'a search index' },
    { kind: 'refused', code: 'rows-unaccounted' },
  ],
  [
    'refuses rows-unaccounted when the shares leave one row out',
    { kind: 'rows' as const, imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
    { kind: 'refused', code: 'rows-unaccounted' },
  ],
  [
    'imports when the shares account for every row',
    { kind: 'rows' as const, imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    { kind: 'imported' },
  ],
])('it %s of a table two importers share', async (_case, share, expected) => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraSQL: [
      'CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY)',
      "INSERT INTO notebook_notes VALUES ('note-1'), ('note-2'), ('note-3')",
    ],
  });

  const notebook = {
    name: 'notebook',
    tables: ['notebook_notes'],
    check: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: {
          notebook_notes: {
            kind: 'rows' as const,
            imported: 2,
            skipped: 0,
            pending: 0,
            unrepresentable: 0,
          },
        },
      }),
    verify: () => Promise.resolve([]),
  };

  const sharer = {
    name: 'sharer',
    tables: [],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: { notebook_notes: share } }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [notebook, sharer], createTestTarget());

  expect(outcome).toMatchObject(expected);
});

test('it shows the refusal an importer gives from verify, not rows-unaccounted, when the importer refused before it could account', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraSQL: [
      'CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY)',
      "INSERT INTO notebook_notes VALUES ('note-1'), ('note-2'), ('note-3')",
    ],
  });

  const notebook = {
    name: 'notebook',
    tables: ['notebook_notes'],
    check: () => Promise.resolve([]),
    run: () => Promise.resolve({ counts: {}, excluded: [], accounted: {} }),
    verify: () =>
      Promise.resolve([
        { what: 'note-version-lost', detail: 'restore the v1 key store, then import again' },
      ]),
  };

  const outcome = await runImport(ctx.options, [notebook], createTestTarget());

  expect(outcome).toStrictEqual({
    kind: 'refused',
    code: 'verify-failed',
    detail: 'note-version-lost: restore the v1 key store, then import again',
    refusals: [
      {
        code: 'verify-failed',
        detail: 'note-version-lost: restore the v1 key store, then import again',
      },
    ],
  });
});

test('it refuses with the refusals an importer gives from its run, before row accounts, and writes nothing', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraSQL: [
      'CREATE TABLE notebook_notes (note_id TEXT PRIMARY KEY)',
      "INSERT INTO notebook_notes VALUES ('note-1'), ('note-2'), ('note-3')",
    ],
  });

  const notebook = {
    name: 'notebook',
    tables: ['notebook_notes'],
    check: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: {},
        refusals: [
          {
            code: 'note-version-lost' as const,
            detail: 'note-1 has no readable newest version; edit or forget it in v1',
          },
        ],
      }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [notebook], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'refused',
    code: 'note-version-lost',
    refusals: [
      {
        code: 'note-version-lost',
        detail: 'note-1 has no readable newest version; edit or forget it in v1',
      },
    ],
  });
});

test('it lists in the manifest, by importer, what an importer kept in history that no read shows', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const conversation = {
    name: 'conversation',
    tables: [],
    check: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: {},
        unseen: [
          {
            what: 'v1 message 2',
            detail: 'it has no words, and its one image stays only in imported history',
          },
        ],
      }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [conversation], createTestTarget());

  expect(outcome).toMatchObject({
    kind: 'imported',
    manifest: {
      unseen: [
        {
          importer: 'conversation',
          what: 'v1 message 2',
          detail: 'it has no words, and its one image stays only in imported history',
        },
      ],
    },
  });
});

test('it lists in the manifest, by importer, what an importer leaves for you to do, in its order', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const shed = {
    name: 'shed',
    tables: [],
    check: () => Promise.resolve([]),
    run: () =>
      Promise.resolve({
        counts: {},
        excluded: [],
        accounted: {},
        byHand: ['Oil the lock.', 'Then hang the key.'],
      }),
    verify: () => Promise.resolve([]),
  };

  const outcome = await runImport(ctx.options, [shed], createTestTarget());

  invariant(outcome.kind === 'imported', 'the import finished');

  expect(
    outcome.manifest.followUps.filter((followUp) => followUp.kind === 'by-hand'),
  ).toStrictEqual([
    { kind: 'by-hand', importer: 'shed', detail: 'Oil the lock.' },
    { kind: 'by-hand', importer: 'shed', detail: 'Then hang the key.' },
  ]);
});

test('it ends the steps for you with the general ones, and names each sandbox that v1 left and nothing else of it', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'), {
    extraSQL: [
      'CREATE TABLE sandboxes (sandbox_id TEXT PRIMARY KEY, adapter TEXT, owner TEXT, kind TEXT, state TEXT, spec TEXT, created_sequence INTEGER)',
      `INSERT INTO sandboxes VALUES
        ('sbx-2', 'imp', 'computer-desktop', 'computer', 'sleeping', '{"image":"marked-image"}', 2),
        ('sbx-1', 'imp', 'marked-owner', 'fetch', 'awake', '{"image":"marked-image"}', 1)`,
    ],
  });

  const outcome = await runImport(ctx.options, [], createTestTarget());

  invariant(outcome.kind === 'imported', () => JSON.stringify(outcome));

  expect({
    steps: outcome.manifest.followUps
      .slice(3)
      .map((step) => ('names' in step ? [step.kind, step.names] : step.kind)),
    isMarked: JSON.stringify(outcome).includes('marked-'),
  }).toStrictEqual({
    steps: [
      ['set-bootstrap', expect.toSatisfyAll((name: string) => name.startsWith('NIXIE_MEMORY_'))],
      'general',
      'general',
      'general',
      'general',
      ['delete-sandboxes', ['sbx-1']],
      ['keep-sandboxes', ['sbx-2']],
      'general',
    ],
    isMarked: false,
  });
});

test.each([
  ['imported', undefined],
  ['refused at activation', 'the store is no longer staged'],
])('it closes the target once when the import is %s', async (_, refuseActivation) => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const options = refuseActivation === undefined ? {} : { refuseActivation };
  const target = createTestTarget(options);

  await runImport(ctx.options, [], target);

  expect(target.closes.count).toBe(1);
});

test.each([
  ['imported', undefined, 'imported'],
  ['refused at activation', 'the store is no longer staged', 'refused'],
])(
  'it keeps the outcome when the import is %s and closing what staging opened fails',
  async (_, refuseActivation, kind) => {
    const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

    const target = createTestTarget({
      failClose: 'the keyword index would not close',
      ...(refuseActivation === undefined ? {} : { refuseActivation }),
    });

    const outcome = await runImport(ctx.options, [], target);

    expect({ outcome, closes: target.closes.count }).toMatchObject({
      outcome: { kind },
      closes: 1,
    });
  },
);

test('it keeps an activated import and its file when closing the new store fails', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  const target = createTestTarget({ failStoreClose: 'the last checkpoint failed' });

  const outcome = await runImport(ctx.options, [], target);

  expect({ outcome, files: readdirSync(ctx.targetDir) }).toMatchObject({
    outcome: { kind: 'imported' },
    files: expect.arrayContaining(['nixie.db']),
  });
});

test('it leaves, when killed after creating the target, a file that a rerun refuses before any write', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  await ctx.killAt('created');

  const rerun = await runImport(ctx.options, [], createTestTarget());

  expect(existsSync(ctx.options.targetPath)).toBe(true);
  expect(readdirSync(ctx.childTmp)).toStrictEqual([]);
  expect(rerun).toMatchObject({ kind: 'refused', code: 'target-exists' });
  expect(statSync(ctx.options.targetPath).size).toBe(0);

  expect(rerun).toMatchObject({
    detail: expect.stringContaining('If the file is empty (0 bytes)'),
  });
});

test.each(['writing', 'converting', 'staged', 'activated'])(
  'it leaves, when killed at %s, a store that a rerun refuses and leaves alone',
  async (point) => {
    const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

    await ctx.killAt(point);

    const sizeBytes = statSync(ctx.options.targetPath).size;

    const rerun = await runImport(ctx.options, [], createTestTarget());

    expect(readdirSync(ctx.childTmp)).toStrictEqual([]);
    expect(rerun).toMatchObject({ kind: 'refused', code: 'target-exists' });
    expect(statSync(ctx.options.targetPath).size).toBe(sizeBytes);
  },
);

test.each([
  ['writing', 'staged', 'refused'],
  ['converting', 'staged', 'refused'],
  ['staged', 'staged', 'refused'],
  ['activated', 'active', 'started'],
])(
  'it leaves, when killed at %s, an installation %s that a start then %s',
  async (point, state, start) => {
    const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

    await ctx.killAt(point);

    const left: unknown = await ctx.startLeft();

    expect(left).toStrictEqual({ state, start });
  },
);

test('it leaves, when killed before activation, a store a fresh install refuses', async () => {
  const ctx = await setupTest(true, Buffer.from(new Uint8Array(32).fill(7)).toString('base64'));

  await ctx.killAt('staged');

  const left = await ctx.createLeft();

  expect(left).toStrictEqual({ state: 'staged', create: 'refused' });
});
