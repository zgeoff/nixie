import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { importEvents } from '@heynixie/events/import';
import { memory } from '@heynixie/memory';
import type { RecallOutput } from '@heynixie/memory';
import { openNixieKeyRing } from '@heynixie/nixie';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { runImport } from '@heynixie/v1-import';
import type { StagedStore } from '@heynixie/v1-import/extension';
import invariant from 'tiny-invariant';
import { createV1KeyStore } from './test-utils/create-v1-key-store.ts';
import { seedV1MemorySource } from './test-utils/seed-v1-memory-source.ts';
import { v1Memory } from './v1-memory.ts';

function setupTest() {
  const walkerID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
  const lapsedID = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
  const forgottenID = '3c4d5e6f-7a8b-4c9d-8e1f-2a3b4c5d6e7f';
  const folder = mkdtempSync(join(tmpdir(), 'v1-memory-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const keys = createV1KeyStore();
  const v1Opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(v1Opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    v1Opened.store.close();
  });

  const version = (itemID: string, number: number, sequence: number, text: string) => ({
    item_id: itemID,
    version: number,
    change: number === 1 ? 'created' : 'edited',
    state: 'active',
    sealed: keys.seal(
      itemID,
      { text, evidenceQuote: null, intentQuote: null },
      `${itemID}/${String(number)}`,
    ),
    evidence: null,
    intent_evidence: null,
    origin: 'conversation',
    source: 'owner',
    sequence,
    recorded_at: sequence * 1000,
    until: null,
    sources: null,
  });

  const source = seedV1MemorySource(v1Opened.store, keys.openSealed, {
    items: [
      {
        item_id: walkerID,
        short_id: 'kwalker001',
        state: 'active',
        version: 2,
        is_pinned: 1,
        subject: 'self',
        until: null,
      },
      {
        item_id: lapsedID,
        short_id: null,
        state: 'retired',
        version: 2,
        is_pinned: 0,
        subject: null,
        until: 20_000,
      },
      {
        item_id: forgottenID,
        short_id: 'kforgot001',
        state: 'forgotten',
        version: 1,
        is_pinned: 0,
        subject: null,
        until: null,
      },
    ],
    versions: [
      {
        ...version(walkerID, 1, 2, 'Walks the dog at seven'),
        sealed: keys.seal(
          walkerID,
          {
            text: 'Walks the dog at seven',
            evidenceQuote: 'I walk the dog at 7',
            intentQuote: null,
          },
          `${walkerID}/1`,
        ),
        evidence: JSON.stringify({ recordSequence: 1, start: 0, end: 19 }),
        sources: JSON.stringify([{ eventID: 1, kind: 'owner_message', tool: null, task: null }]),
      },
      { ...version(walkerID, 2, 6, 'Walks the dog at eight'), source: 'untrusted' },
      { ...version(lapsedID, 1, 3, 'The car is in the garage until Friday'), until: 20_000 },
      {
        ...version(lapsedID, 2, 8, 'The car is in the garage until Friday'),
        change: 'retired',
        state: 'retired',
        origin: 'lapse',
        until: 20_000,
      },
      version(forgottenID, 1, 4, 'gone'),
    ],
    labels: [
      {
        item_id: walkerID,
        revision: 1,
        version: 1,
        sealed: keys.seal(
          walkerID,
          { gist: 'dog walks', topic: 'home/pets', triggers: ['dog'] },
          `labels/${walkerID}/1`,
        ),
        sequence: 3,
        recorded_at: 3000,
      },
    ],
    records: [
      {
        sequence: 4,
        recorded_at: 4000,
        kind: 'memory.self_noted',
        payload: JSON.stringify({ itemID: walkerID }),
      },
      {
        sequence: 5,
        recorded_at: 5000,
        kind: 'memory.pinned',
        payload: JSON.stringify({ itemID: walkerID, isPinned: true }),
      },
      {
        sequence: 7,
        recorded_at: 7000,
        kind: 'memory.pinned',
        payload: JSON.stringify({ itemID: lapsedID, isPinned: true }),
      },
    ],
    keys: [],
  });

  keys.remove(forgottenID);

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const actors = {
    ownerID: crypto.randomUUID(),
    assistantID: crypto.randomUUID(),
    systemID: 'system/history',
  };

  const fixtureDir = join(import.meta.dir, 'fixtures', 'v1-generated');

  const fixture = {
    sourceDir: join(folder, 'v1-generated'),
    fingerprintFile: join(folder, 'v1-generated.sha256'),
    targetPath: join(folder, 'v2', 'nixie.db'),
  };

  mkdirSync(fixture.sourceDir);
  mkdirSync(join(folder, 'v2'));

  for (const name of ['nixie.db', 'keys.db']) {
    const packed = readFileSync(join(fixtureDir, `${name}.gz`));

    writeFileSync(join(fixture.sourceDir, name), Bun.gunzipSync(packed));
  }

  const digest = (name: string) => {
    const bytes = readFileSync(join(fixture.sourceDir, name));

    return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
  };

  const historyPrefix = '00000000-0000-4000-8000-';
  const eventIDOf = (sequence: number) => `${historyPrefix}${String(sequence).padStart(12, '0')}`;

  const recallFrom = async (
    dataPath: string,
    itemIDs: readonly string[],
  ): Promise<RecallOutput | null> => {
    const running = await start(async (scope) => {
      const store = await scope.open('store', () => {
        const opened = openSqliteStore(dataPath);

        invariant(opened.kind === 'opened', 'the imported store opens');

        return opened.store;
      });

      const keyRing = openNixieKeyRing(config.rootKeyPath);

      invariant(keyRing.kind === 'opened', 'the root key opens');

      return {
        store,
        keyRing: keyRing.keyRing,
        features: [memory({ keywordIndex: openKeywordIndex() })],
        policy: { 'memory.recall': () => ({ kind: 'allow' }) as const },
      };
    });

    invariant(running.kind === 'running', 'nixie starts');
    onTestFinished(() => running.stop());

    const owner = running.actors().find((actor) => actor.role === 'owner');

    invariant(owner !== undefined, 'the imported owner exists');

    const recalled = await running.client(owner, ['memory.recall']).call('memory.recall', {
      items: itemIDs,
      includeRetired: true,
      includeHistory: false,
      limit: 10,
    });

    return recalled.kind === 'done' ? recalled.value : null;
  };

  return {
    walkerID,
    lapsedID,
    forgottenID,
    importMemory: async () => {
      const keyRing = openNixieKeyRing(config.rootKeyPath);
      const opened = openSqliteStore(config.dataPath);

      invariant(keyRing.kind === 'opened' && opened.kind === 'opened', 'the target opens');

      const staged = stageImport({
        store: opened.store,
        keyRing: keyRing.keyRing,
        features: [memory({ keywordIndex: openKeywordIndex() })],
      });

      invariant(staged.kind === 'staged', 'the target stages');

      // one placeholder history event per v1 record, erased where v1 forgot the record
      const history = staged.transaction((sql, log) => {
        staged.actor(sql, { actorID: actors.ownerID, role: 'owner' });
        staged.actor(sql, { actorID: actors.assistantID, role: 'assistant' });

        return importEvents(
          sql,
          log,
          Array.from({ length: 8 }, (_unused, index) => ({
            eventID: eventIDOf(index + 1),
            seq: index + 1,
            atMs: (index + 1) * 1000,
            actorID: actors.systemID,
            kind: 'history.record',
            subject: { type: 'history', id: String(index + 1) },
            content:
              index + 1 === 4
                ? { kind: 'erased' as const, erasedAtMs: 9000 }
                : { kind: 'present' as const, payload: {} },
          })),
        );
      });

      invariant(history.kind === 'imported', 'the placeholder history imports');

      const target: StagedStore = {
        transaction: (work) => staged.transaction(work),
        eventIDOf,
        actors,
      };

      const importer = v1Memory();

      const refusals = await importer.check(source);
      const report = await importer.run(source, target);
      const mismatches = await importer.verify(source, target);

      if (mismatches.length === 0) {
        staged.activate({ sourceFingerprint: 'synthetic', counts: report.counts });
      }

      opened.store.close();

      return { refusals, report, mismatches };
    },

    recallImported: () => recallFrom(config.dataPath, [walkerID, lapsedID, forgottenID]),

    // A stopped v1 data folder that v1's own memory store wrote at the reference commit, under a
    // synthetic deployment key that opens nothing else.
    damageFixtureText: (itemID: string, versionNumber: number) => {
      const opened = openSqliteStore(join(fixture.sourceDir, 'nixie.db'));

      invariant(opened.kind === 'opened', 'the v1-generated copy opens');

      opened.store.transaction((sql) => {
        const row = sql.get(
          'SELECT sealed FROM memory_versions WHERE item_id = ? AND version = ?',
          itemID,
          versionNumber,
        );

        invariant(typeof row?.['sealed'] === 'string', 'the version is sealed text');

        const bytes = Uint8Array.fromBase64(row['sealed']);

        bytes[20] = (bytes[20] ?? 0) ^ 0xff;

        sql.run(
          'UPDATE memory_versions SET sealed = ? WHERE item_id = ? AND version = ?',
          bytes.toBase64(),
          itemID,
          versionNumber,
        );
      });

      opened.store.close();
    },

    importFixture: () => {
      writeFileSync(
        fixture.fingerprintFile,
        `${digest('nixie.db')}  nixie.db\n${digest('keys.db')}  keys.db\n`,
      );

      return runImport(
        {
          sourceDir: fixture.sourceDir,
          keyFile: join(fixtureDir, 'deployment.key'),
          fingerprintFile: fixture.fingerprintFile,
          targetPath: fixture.targetPath,
          targetKeyFile: config.rootKeyPath,
        },
        [v1Memory()],
        { features: [memory({ keywordIndex: openKeywordIndex() })], openKeyRing: openNixieKeyRing },
      );
    },

    recallFixture: (itemIDs: readonly string[]) => recallFrom(fixture.targetPath, itemIDs),

    readFixtureTarget: () =>
      readdirSync(join(folder, 'v2')).map((name) => readFileSync(join(folder, 'v2', name))),
  };
}

test('it imports v1 memory items with their IDs, versions, labels, pins, retirement and sources', async () => {
  const ctx = setupTest();

  const imported = await ctx.importMemory();
  const recalled = await ctx.recallImported();

  expect(imported).toMatchObject({
    refusals: [],
    mismatches: [],
    report: {
      counts: {
        'memory.items': 2,
        'memory.forgotten': 1,
        'memory.versions': 5,
        'memory.quotes': 1,
      },
    },
  });

  expect(recalled).toMatchObject({
    kind: 'recalled',
    missing: [ctx.forgottenID],
    items: [
      {
        itemID: ctx.walkerID,
        shortID: 'kwalker001',
        version: 2,
        state: 'active',
        subject: 'self',
        provenance: 'untrusted',
        text: 'Walks the dog at eight',
        gist: 'dog walks',
        isPinned: true,
      },
      { itemID: ctx.lapsedID, version: 2, state: 'retired', isPinned: false, untilMs: 20_000 },
    ],
  });
});

test('it imports a store v1 wrote, with its versions, labels, pin, retirement and forgotten item, and keeps the text off disk', async () => {
  const ctx = setupTest();

  const outcome = await ctx.importFixture();

  const recalled = await ctx.recallFixture([
    '12e795b6-25d0-475e-b55e-3b32af941ca0',
    '2c2047cc-2b39-4e3c-8d59-62f8a6a30943',
    '6717c289-f6c0-4f97-8acb-b39165c56cf2',
    'e148dc4b-d65b-466b-b65c-adbec9d49c7c',
  ]);

  expect(outcome).toMatchObject({
    kind: 'imported',
    counts: {
      'history.events': 22,
      'memory.items': 3,
      'memory.forgotten': 1,
      'memory.versions': 6,
    },
  });

  expect(recalled).toMatchObject({
    kind: 'recalled',
    missing: ['e148dc4b-d65b-466b-b65c-adbec9d49c7c'],
    items: expect.arrayContaining([
      expect.objectContaining({
        itemID: '12e795b6-25d0-475e-b55e-3b32af941ca0',
        version: 2,
        state: 'active',
        isPinned: true,
        text: 'The shed padlock code is 9902 since the spring',
        gist: 'Shed padlock code, changed in spring',
        topic: 'home',
        triggers: ['shed'],
      }),
      expect.objectContaining({
        itemID: '2c2047cc-2b39-4e3c-8d59-62f8a6a30943',
        version: 2,
        state: 'retired',
        subject: 'shared',
      }),
      expect.objectContaining({
        itemID: '6717c289-f6c0-4f97-8acb-b39165c56cf2',
        version: 1,
        subject: 'self',
        text: 'The fern on the landing gets water every Thursday',
      }),
    ]),
  });

  const words = ['padlock', 'kettle', 'fern', 'Thursday'];

  const leaked = ctx
    .readFixtureTarget()
    .flatMap((bytes) => words.filter((word) => bytes.includes(Buffer.from(word))));

  expect(leaked).toStrictEqual([]);
});

test('it refuses a v1-written store whose sealed memory text was damaged, and writes nothing', async () => {
  const ctx = setupTest();

  ctx.damageFixtureText('6717c289-f6c0-4f97-8acb-b39165c56cf2', 1);

  const outcome = await ctx.importFixture();

  expect(outcome).toMatchObject({
    kind: 'refused',
    refusals: [
      expect.objectContaining({
        code: 'memory-item-unreadable',
        detail: expect.stringContaining('6717c289-f6c0-4f97-8acb-b39165c56cf2'),
      }),
    ],
  });

  expect(ctx.readFixtureTarget()).toStrictEqual([]);
});
