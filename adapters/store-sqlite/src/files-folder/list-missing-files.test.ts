import { expect, test } from 'bun:test';
import { listMissingFiles } from './list-missing-files.ts';

function setupTest() {
  const kept = { fileIDs: ['beans', 'rain', 'gate'] };

  return {
    kept,
    listKept: () =>
      Promise.resolve(
        kept.fileIDs.map((name) => ({
          name,
          sealedBytes: 10,
          mediaType: 'image/png',
          uploadedAtMs: 1000,
        })),
      ),
  };
}

test('it lists each kept file that is not there', async () => {
  const ctx = setupTest();

  const report = await listMissingFiles(ctx.listKept, () => Promise.resolve(['rain', 'other']));

  expect(report).toStrictEqual({
    kept: 3,
    missing: [
      { fileID: 'beans', mediaType: 'image/png', uploadedAtMs: 1000 },
      { fileID: 'gate', mediaType: 'image/png', uploadedAtMs: 1000 },
    ],
  });
});

test('it leaves out a file forgotten while the names were read', async () => {
  const ctx = setupTest();

  const report = await listMissingFiles(ctx.listKept, () => {
    ctx.kept.fileIDs = ['beans', 'rain'];

    return Promise.resolve(['rain', 'beans']);
  });

  expect(report).toStrictEqual({ kept: 3, missing: [] });
});

test('it leaves out a file saved after the names were read', async () => {
  const ctx = setupTest();

  const report = await listMissingFiles(ctx.listKept, () => {
    ctx.kept.fileIDs = [...ctx.kept.fileIDs, 'a fern saved since'];

    return Promise.resolve(['beans', 'rain', 'gate']);
  });

  expect(report).toStrictEqual({ kept: 3, missing: [] });
});
