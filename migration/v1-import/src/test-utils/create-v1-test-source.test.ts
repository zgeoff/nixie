import { expect, onTestFinished, test } from 'bun:test';
import { buildV1Record } from './build-v1-record.ts';
import { createV1TestSource } from './create-v1-test-source.ts';

test('#createV1TestSource reads back the rows of a feature table and the head of the last record', () => {
  const opened = createV1TestSource({
    records: [buildV1Record({ sequence: 1 }), buildV1Record({ sequence: 2 })],
    extraSQL: [
      'CREATE TABLE synthetic_plants (plant_id TEXT PRIMARY KEY, name TEXT)',
      "INSERT INTO synthetic_plants VALUES ('plant-1', 'SYNTH-fern')",
    ],
  });

  onTestFinished(() => {
    opened.close();
  });

  expect({
    head: opened.source.head,
    rows: opened.source.all('select plant_id, name from synthetic_plants'),
  }).toStrictEqual({
    head: { recordedAtMs: 2000 },
    rows: [{ plant_id: 'plant-1', name: 'SYNTH-fern' }],
  });
});

test('#createV1TestSource takes a head time later than the last record', () => {
  const opened = createV1TestSource({
    records: [buildV1Record({ sequence: 1 })],
    extraSQL: [],
    headAtMs: 9000,
  });

  onTestFinished(() => {
    opened.close();
  });

  expect(opened.source.head).toStrictEqual({ recordedAtMs: 9000 });
});

test('#createV1TestSource reads every sealed value as missing', async () => {
  const opened = createV1TestSource({ records: [], extraSQL: [] });

  onTestFinished(() => {
    opened.close();
  });

  await expect(
    opened.source.openSealed('key-1', new Uint8Array([1]), 'synthetic'),
  ).resolves.toStrictEqual({ kind: 'missing' });
});
