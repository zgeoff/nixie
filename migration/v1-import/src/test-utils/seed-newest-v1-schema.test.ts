import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openV1Database } from '../source/open-v1-database.ts';
import { buildV1Record } from './build-v1-record.ts';
import { createV1Database } from './create-v1-database.ts';
import { seedNewestV1Schema } from './seed-newest-v1-schema.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-schema-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return { folder, dataPath: join(folder, 'nixie.db') };
}

test('it brings an older v1 store to the newest schema, with no journal beside it', () => {
  const ctx = setupTest();

  createV1Database(ctx.folder, {
    records: [buildV1Record({ sequence: 1 })],
    attachments: [],
    keys: [],
    schemaVersion: 132,
    journalMode: 'wal',
  });

  seedNewestV1Schema(ctx.dataPath);

  const db = openV1Database(readFileSync(ctx.dataPath));

  onTestFinished(() => {
    db.close();
  });

  expect(db.all('select version from schema_version')).toStrictEqual([{ version: 133 }]);
  expect(readdirSync(ctx.folder).toSorted()).toStrictEqual(['keys.db', 'nixie.db']);
});

test('it refuses a store that holds a record the newest v1 migration purges', () => {
  const ctx = setupTest();

  createV1Database(ctx.folder, {
    records: [buildV1Record({ sequence: 1, kind: 'conversation.surroundings' })],
    attachments: [],
    keys: [],
    schemaVersion: 132,
  });

  expect(() => {
    seedNewestV1Schema(ctx.dataPath);
  }).toThrow();
});
