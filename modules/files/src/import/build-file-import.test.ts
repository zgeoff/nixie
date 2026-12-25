import { expect, test } from 'bun:test';
import { parseSavedClear } from '../state/parse-saved-clear.ts';
import { buildFileImport } from './build-file-import.ts';

test.each([
  [{}, { isShared: false, isListed: true }],
  [{ isShared: true, isListed: false } as const, { isShared: true, isListed: false }],
])('it saves a file with the marks of %j as a running files service reads them', (marks, read) => {
  const built = buildFileImport(
    {
      fileID: 'file-1',
      shortID: 'fle_bed1',
      name: 'bed.png',
      mediaType: 'image/png',
      content: new Uint8Array([1]),
      feature: 'garden',
      threadIDs: [],
      atMs: 1000,
      actorID: 'assistant',
      references: [],
      ...marks,
    },
    () => 'event-1',
  );

  const saved = parseSavedClear(built.records.at(-1)?.clear ?? {});

  expect(saved).toMatchObject(read);
});
