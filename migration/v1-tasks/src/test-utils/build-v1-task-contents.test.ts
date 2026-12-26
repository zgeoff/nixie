import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1TaskSource } from '../read-v1-task-source';
import { buildMockV1TaskSource } from './build-mock-v1-task-source';
import { buildMockV1TaskTriggerRow } from './build-mock-v1-task-trigger-row';
import { buildV1TaskContents } from './build-v1-task-contents';

test("it fills a source that another importer's contents already gave the shared trigger tables", () => {
  const contents = buildV1TaskContents(
    buildMockV1TaskSource({
      triggers: [buildMockV1TaskTriggerRow()],
      keyDefinitionIDs: ['digest'],
    }),
  );

  const seeded = createV1TestSource({
    records: [],
    extraSQL: [
      `CREATE TABLE IF NOT EXISTS trigger_definitions (definition_id TEXT PRIMARY KEY, source_id TEXT,
        definition_hash TEXT, target TEXT, trigger TEXT, after INTEGER, hold_slot INTEGER,
        hold_until INTEGER)`,
      'CREATE TABLE IF NOT EXISTS trigger_keys (source_key TEXT PRIMARY KEY, sequence INTEGER)',
      `INSERT INTO trigger_definitions (definition_id, target, trigger, after)
        VALUES ('reminder:kettle', 'conversation', '{"at":"2026-03-02T09:00:00Z"}', 0)`,
      ...contents.extraSQL,
    ],
    headAtMs: 5000,
  });

  onTestFinished(() => {
    seeded.close();
  });

  const read = readV1TaskSource(seeded.source);

  const sources = seeded.source.all(
    "SELECT source_id FROM trigger_definitions WHERE target = 'task'",
  );

  const sequences = seeded.source.all('SELECT sequence FROM trigger_keys');

  expect({
    triggers: read.triggers,
    keys: read.keyDefinitionIDs,
    sources,
    sequences,
  }).toStrictEqual({
    triggers: [buildMockV1TaskTriggerRow()],
    keys: ['digest'],
    sources: [{ source_id: 'schedule' }],
    sequences: [{ sequence: 1 }],
  });
});
