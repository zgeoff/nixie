import { expect, test } from 'bun:test';
import { countMissingFiles } from './count-missing-files.ts';

function setupTest() {
  const kept = { fileIDs: ['beans', 'rain', 'gate'] };

  return {
    kept,
    listKept: () => Promise.resolve(kept.fileIDs.map((name) => ({ name, sealedBytes: 10 }))),
  };
}

test('it counts each kept file that is not there', async () => {
  const ctx = setupTest();

  const counted = await countMissingFiles(ctx.listKept, () => Promise.resolve(['rain', 'other']));

  expect(counted).toStrictEqual({ missing: 2, kept: 3 });
});

test('it leaves out a file forgotten while the names were read', async () => {
  const ctx = setupTest();

  const counted = await countMissingFiles(ctx.listKept, () => {
    ctx.kept.fileIDs = ['beans', 'rain'];

    return Promise.resolve(['rain', 'beans']);
  });

  expect(counted).toStrictEqual({ missing: 0, kept: 3 });
});

test('it leaves out a file saved after the names were read', async () => {
  const ctx = setupTest();

  const counted = await countMissingFiles(ctx.listKept, () => {
    ctx.kept.fileIDs = [...ctx.kept.fileIDs, 'a fern saved since'];

    return Promise.resolve(['beans', 'rain', 'gate']);
  });

  expect(counted).toStrictEqual({ missing: 0, kept: 3 });
});
