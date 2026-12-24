import { expect, test } from 'bun:test';
import { buildMockSnapshotMark } from './build-mock-snapshot-mark.ts';

test('it marks the first scheduled copy unless told otherwise', () => {
  expect(buildMockSnapshotMark({ publish: 4, why: 'forget' })).toStrictEqual({
    publish: 4,
    logSeq: 100,
    copyID: 'copy-1',
    lines: [{ lineID: 'first', fromSeq: 0 }],
    set: 1,
    why: 'forget',
    takenAtMs: 1000,
  });
});
